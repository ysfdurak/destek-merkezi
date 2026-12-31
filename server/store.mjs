import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { addDays, today } from '../lib/domain.mjs';

const tables = ['locations','departments','people','users','supports','attendance','volumes','windows','events','notifications','imports','shifts','orgUnits','requests','settings'];
// Başa eklenen (unshift) kayıtlar: aynı milisaniyede yazılan ikisinin sırası da korunsun diye en eskisi önce yazılır, tersten okunur.
// Önceden ekranda "yeni üstte" duran iki işlem sunucu yeniden başlayınca yer değiştiriyordu (24 Aralık 2026).
const bastan = new Set(['imports','notifications','events']);
// Satırı yerinde değiştirilmeyen tablolar: puantaj aktarımı satırı yenisiyle değiştirir, işlem kaydı hiç değişmez. Veritabanındaki hâliyle
// aynı olduğu bilinen nesne kaydederken yeniden metne çevrilmez; bir yıllık veride her kayıt 42 bin satırı boşuna çeviriyordu (DST-06).
const yerindeDegismez = new Set(['attendance','events']);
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

/**
 * onbellek: okunan durum, sürümü değişmedikçe bellekte tutulur. Her okuma ve kayıt bütün satırları yeniden ayrıştırıyordu
 * (bir yılda 12 bin destek, 30 bin puantaj, 24 bin işlem: istek başına ~0,4 sn, sunucu tek iş parçacıklı olduğu için herkese;
 * DST-02, 24 Aralık 2026). Demo alanları küçük ve çoktur, onlarda kapalıdır (yüzlerce alan bellekte durmasın).
 */
export function openStore(path, { onbellek = true } = {}) {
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
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, data TEXT NOT NULL); -- sayıyla destek talebi (1.10)
    CREATE TABLE IF NOT EXISTS local_config (id TEXT PRIMARY KEY, demo INTEGER NOT NULL);
  `);
  const reader = Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT id, data FROM ${table} ORDER BY rowid${bastan.has(table) ? ' DESC' : ''}`)]));
  const writers = Object.fromEntries(tables.map(table => {
    const keys = Object.keys(relations[table] ?? {});
    const columns = ['id', ...keys, 'data'];
    const assignment = columns.slice(1).map(key => `${key}=excluded.${key}`).join(',');
    return [table, db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${assignment} WHERE ${table}.data<>excluded.data`)];
  }));
  function transaction(fn, write = true, committed = null) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      committed?.();
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const recentAttendance = db.prepare('SELECT id, data FROM attendance WHERE substr(id,-10) >= ? ORDER BY rowid');
  const someAttendance = db.prepare('SELECT id, data FROM attendance WHERE id IN (SELECT value FROM json_each(?))');
  const attendanceTotal = db.prepare('SELECT COUNT(*) AS n FROM attendance');
  const dataVersion = db.prepare('PRAGMA data_version'), metaRow = db.prepare("SELECT * FROM meta WHERE id='main'");
  let cache = null;
  const temiz = new WeakSet();
  /** Başka bağlantının (yedekten dönme, bakım komutu) yazması data_version'ı, kendi kaydımız revision'ı değiştirir. */
  const cacheKey = meta => meta && [meta.revision, dataVersion.get().data_version, puantajBaslangici()].join('|');
  // Pencereden eski destek kayıtlarının kişi-günleri tek sorguda (sorgu bütçesi, 25 Aralık 2026): eskiden kişi-gün başına bir
  // sorgu atılıyordu (60 kişi, 500 gün, 700 destek: okuma başına 1625 sorgu; demo alanında her istek, kurumda her kayıttan sonra).
  // Satırlar eskisi gibi ilk görülme sırasıyla eklenir.
  function windowed(supports) {
    const since = puantajBaslangici(), rows = recentAttendance.all(since), seen = new Set(), keys = [];
    for (const r of supports) {
      const date = r.start?.slice(0,10);
      if (!date || date > addDays(since,1)) continue;
      for (const id of r.personIds ?? []) for (const day of [addDays(date,-1), date, addDays(date,1)]) {
        const key = id + ':' + day;
        if (day >= since || seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
    }
    if (keys.length) {
      const found = new Map(someAttendance.all(JSON.stringify(keys)).map(row => [row.id, row]));
      for (const key of keys) { const row = found.get(key); if (row) rows.push(row); }
    }
    return { rows, since };
  }
  // full: bütün puantaj (kullanıcı "Tümünü getir" dediğinde ya da eski tarihe kayıt yazılırken). original: yüklenen satırların
  // ham hâli; kaydederken değişmeyen satır yeniden yazılmaz. Kayıt silinmediği için pencere dışındaki satır güvendedir.
  function load(full = false) {
    const meta = metaRow.get();
    if (!meta) return null;
    if (!full && cache && cache.key === cacheKey(meta)) return { ...cache.data, meta };
    const data = parse(full, meta);
    if (!full && onbellek) cache = { key: cacheKey(meta), data };
    return data;
  }
  function parse(full, meta) {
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
      state[table] = rows.map(row => { original.set(table + ':' + row.id, row.data); const v = JSON.parse(row.data); if (yerindeDegismez.has(table)) temiz.add(v); return v; });
    }
    state.settings = state.settings[0];
    state.isDemo = db.prepare("SELECT demo FROM local_config WHERE id='main'").get()?.demo === 1;
    sort(state);
    return { state, meta, puantaj, original };
  }
  function sort(state) {
    for (const table of bastan) state[table].sort((a,b) => b.time.localeCompare(a.time));
    state.supports.sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.code.localeCompare(a.code));
  }
  const removeUnit = db.prepare('DELETE FROM orgUnits WHERE id=?');
  /** Değişen satırları yazar; dönen küme değişen tabloların adıdır. */
  function save(state, original = new Map()) {
    const changed = new Set();
    // Silinen tek tür hiyerarşi birimidir. Satırı veritabanında kalıyordu: "silindi" denen birim ekran yenilenince geri geliyordu.
    const units = new Set((state.orgUnits ?? []).map(unit => 'orgUnits:' + unit.id));
    for (const key of [...original.keys()]) if (key.startsWith('orgUnits:') && !units.has(key)) { removeUnit.run(key.slice(9)); original.delete(key); }
    for (const table of tables) {
      const rows = table === 'settings' ? [{ ...state.settings, id: 'config' }] : bastan.has(table) ? [...(state[table] ?? [])].reverse() : (state[table] ?? []);
      for (const row of rows) {
        if (temiz.has(row)) continue;
        const key = table + ':' + row.id, before = original.get(key);
        let text = JSON.stringify(row);
        if (before === text) continue;
        // rev: satırın kendi sürümü. İki kişi ayrı kayıtlara yazarken birbirini engellemez; aynı kaydı eski hâliyle
        // düzenleyen yakalanır (DST-01). Baştan kurulan nesne (tanım, destek düzenleme) eski sürümünü burada geri alır.
        const rev = before ? JSON.parse(before).rev : undefined;
        if (before && rev !== undefined && row.rev === undefined) {
          row.rev = rev;
          if (JSON.stringify(row) === before) continue;
        }
        if (table === 'settings') state.settings.rev = row.rev = (rev ?? 0) + 1; else row.rev = (rev ?? 0) + 1;
        text = JSON.stringify(row);
        original.set(key, text);
        const values = Object.values(relations[table] ?? {}).map(field => row[field]);
        writers[table].run(row.id, ...values, text);
        if (yerindeDegismez.has(table)) temiz.add(row);
        changed.add(table);
      }
    }
    db.prepare("UPDATE meta SET revision=revision+1 WHERE id='main'").run();
    return changed;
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
      let kept = null;
      return transaction(() => {
        const data = load(full);
        if (!data) return null;
        // fn durumu yerinde değiştirir: yarıda kalırsa (hata, geri alma, "yazma") bellekteki kopya güvenilmez, atılır.
        const onceki = cache;
        cache = null;
        if (fn(data) === false) { cache = onceki; return data; } // false: hiçbir şey değişmedi
        const changed = save(data.state, data.original);
        afterSave?.();
        data.meta.revision++;
        // Puantaj yüklendiyse pencere ve toplam değişti: sonraki okuma yeniden kurar.
        if (!changed.has('attendance')) kept = data;
        return data;
      }, true, () => {
        // Tam puantajla yapılan kayıt bellekte tutulmaz: sonraki okuma yine son günlerle başlar.
        if (!kept || full || !onbellek) return;
        sort(kept.state);
        cache = { key: cacheKey(kept.meta), data: kept };
      });
    },
    /** Oturumun kullanıcısı ve veri sürümü: durumu okumadan "değişen bir şey var mı" sorusuna yeter. */
    surum(userId) {
      const meta = metaRow.get(), row = meta && db.prepare('SELECT data FROM users WHERE id=?').get(userId);
      return row && { revision: meta.revision, active: JSON.parse(row.data).active !== false, since: puantajBaslangici() };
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
