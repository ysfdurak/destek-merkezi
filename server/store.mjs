import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { addDays, today } from '../lib/domain.mjs';

const tables = ['locations','departments','people','users','supports','attendance','volumes','windows','events','notifications','imports','shifts','orgUnits','settings'];
const relations = {
  departments: { location_id: 'locationId' },
  people: { dept_id: 'deptId' },
  supports: { from_dept: 'fromDept', to_dept: 'toDept' },
  attendance: { person_id: 'personId' },
  volumes: { dept_id: 'deptId' }
};

// Puantaj penceresi (23 Aralık 2026): 300 kişide üç yılda 328 bin puantaj satırı birikiyor. Her istekte hepsini okuyup tarayıcıya
// göndermek 72 MB ve saniyeler demekti. Varsayılan okuma son PUANTAJ_GUN günü ve destek kaydı olan kişi-günleri (dinlenme
// kontrolü için bir gün öncesi ve sonrasıyla) getirir; destek kontrolleri ve raporlar bunlarla tam sonuç verir.
export const PUANTAJ_GUN = 92;
export const puantajBaslangici = (now = new Date()) => addDays(today(now), -PUANTAJ_GUN);

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
    .replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ');
  db.exec(schema);
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (user_id TEXT PRIMARY KEY REFERENCES users(id), password TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    -- Her yeni oturumda süresi geçmiş oturumlar silinir: dizinsiz her girişte tablo baştan sona taranıyordu
    -- (Kalkan gece yük testi, 19-20 Aralık 2026; tests/oturum.test.mjs). Eski veritabanında da açılışta kurulur.
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires);
    -- Kimlik kişi:tarih biçimindedir; pencere okuması bütün puantajı taramasın
    CREATE INDEX IF NOT EXISTS attendance_day ON attendance (substr(id,-10));
    CREATE TABLE IF NOT EXISTS local_config (id TEXT PRIMARY KEY, demo INTEGER NOT NULL);
  `);
  const reader = Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT id, data FROM ${table} ORDER BY rowid`)]));
  const writers = Object.fromEntries(tables.map(table => {
    const keys = Object.keys(relations[table] ?? {});
    const columns = ['id', ...keys, 'data'];
    const assignment = columns.slice(1).map(key => `${key}=excluded.${key}`).join(',');
    return [table, db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${assignment} WHERE ${table}.data<>excluded.data`)];
  }));
  function transaction(fn, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const recentAttendance = db.prepare('SELECT id, data FROM attendance WHERE substr(id,-10) >= ? ORDER BY rowid');
  const oneAttendance = db.prepare('SELECT id, data FROM attendance WHERE id = ?');
  const attendanceTotal = db.prepare('SELECT COUNT(*) AS n FROM attendance');
  function windowed(supports) {
    const since = puantajBaslangici(), rows = recentAttendance.all(since), seen = new Set();
    for (const r of supports) {
      const date = r.start?.slice(0,10);
      if (!date || date > addDays(since,1)) continue;
      for (const id of r.personIds ?? []) for (const day of [addDays(date,-1), date, addDays(date,1)]) {
        const key = id + ':' + day;
        if (day >= since || seen.has(key)) continue;
        seen.add(key);
        const row = oneAttendance.get(key);
        if (row) rows.push(row);
      }
    }
    return { rows, since };
  }
  // full: bütün puantaj (kullanıcı "Tümünü getir" dediğinde ya da eski tarihe kayıt yazılırken). original: yüklenen satırların
  // ham hâli; kaydederken değişmeyen satır yeniden yazılmaz. Kayıt silinmediği için pencere dışındaki satır güvendedir.
  function load(full = false) {
    const meta = db.prepare("SELECT * FROM meta WHERE id='main'").get();
    if (!meta) return null;
    const state = {};
    const original = new Map();
    let puantaj = null;
    for (const table of tables) {
      let rows;
      if (table === 'attendance' && !full) {
        const w = windowed(state.supports);
        rows = w.rows;
        puantaj = { since: w.since, total: attendanceTotal.get().n };
        if (rows.length === puantaj.total) puantaj = null; // pencere dışında satır yok
      } else rows = reader[table].all();
      state[table] = rows.map(row => { original.set(table + ':' + row.id, row.data); return JSON.parse(row.data); });
    }
    state.settings = state.settings[0];
    state.imports.sort((a,b) => b.time.localeCompare(a.time));
    state.isDemo = db.prepare("SELECT demo FROM local_config WHERE id='main'").get()?.demo === 1;
    state.notifications.sort((a,b) => b.time.localeCompare(a.time));
    state.events.sort((a,b) => b.time.localeCompare(a.time));
    state.supports.sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.code.localeCompare(a.code));
    return { state, meta, puantaj, original };
  }
  function save(state, original = new Map()) {
    for (const table of tables) {
      const rows = table === 'settings' ? [{ ...state.settings, id: 'config' }] : (state[table] ?? []);
      for (const row of rows) {
        const text = JSON.stringify(row);
        if (original.get(table + ':' + row.id) === text) continue;
        const values = Object.values(relations[table] ?? {}).map(field => row[field]);
        writers[table].run(row.id, ...values, text);
      }
    }
    db.prepare("UPDATE meta SET revision=revision+1 WHERE id='main'").run();
  }
  return {
    db,
    read: (full = false) => transaction(() => load(full), false),
    /** Birden çok yazma tek işlemde (tek diske eşitleme): hepsi ya yazılır ya hiçbiri. */
    transaction,
    initialize(owner, state, password) {
      return transaction(() => {
        if (load()) throw new Error('Çalışma alanı zaten kuruldu.');
        db.prepare("INSERT INTO meta (id,owner,revision) VALUES ('main',?,0)").run(owner);
        db.prepare("INSERT INTO local_config (id,demo) VALUES ('main',?)").run(state.isDemo ? 1 : 0);
        save(state);
        db.prepare('INSERT INTO accounts VALUES (?,?)').run(owner, password);
      });
    },
    update(fn, afterSave, full = false) {
      return transaction(() => {
        const data = load(full);
        if (!data) return null;
        if (fn(data) === false) return data;
        save(data.state, data.original);
        afterSave?.();
        data.meta.revision++;
        return data;
      });
    },
    // Çalışırken tutarlı bir kopya alır (SQLite VACUUM INTO).
    backup(path) {
      db.exec(`VACUUM INTO '${String(path).replaceAll("'", "''")}'`);
    },
    setPassword(userId, password) {
      db.prepare('INSERT INTO accounts VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET password=excluded.password').run(userId,password);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
    }
  };
}
