// Yıllar birikmiş puantaj (23 Aralık 2026): her istekte bütün puantaj gidiyordu (300 kişi, bir yıl: 24 MB; üç yıl: 72 MB).
// Varsayılan okuma son 92 günü ve destek kaydı olan kişi-günleri getirir; hesaplar tam puantajla aynı kalmalı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { once as once2 } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as D from '../lib/domain.mjs';
import { analytics, dashboard } from '../lib/dashboard.mjs';
import { buildAll } from '../lib/reports.mjs';
import { openStore, PUANTAJ_GUN, puantajBaslangici } from '../server/store.mjs';
import { createApplication, eskiTarihVar, passwordHash } from '../server/main.mjs';
import { createServer } from 'node:http';
async function bosPort() { const sonda = createServer().listen(0, '127.0.0.1'); await once2(sonda, 'listening'); const { port } = sonda.address(); await new Promise(r => sonda.close(r)); return port; }   // rastgele seçilen port dolu çıkabiliyordu

const KISI = 60, GUN = 500, bugun = D.today(), once = n => D.addDays(bugun, -n);
function durum() {
  let t = 11; const rnd = () => (t = (t * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const s = D.seed('u1', 'a@b.c'), ilk = [...s.people];
  for (let i = ilk.length; i < KISI; i++) s.people.push({ ...ilk[i % ilk.length], id: 'k' + i, code: String(90000 + i), name: 'Kişi ' + i });
  s.attendance = [];
  for (let g = GUN; g >= 1; g--) for (const p of s.people) {
    if (rnd() < 0.03) continue; // eksik puantaj
    const yok = rnd() < 0.08, gece = rnd() < 0.1, d = once(g);
    s.attendance.push({ id: p.id + ':' + d, personId: p.id, date: d, status: yok ? 'absent' : 'present', label: yok ? 'Raporlu' : 'Geldi', start: yok ? null : d + (gece ? 'T15:30' : 'T07:30'),
      end: yok ? null : d + (gece ? 'T23:59' : 'T16:30'), hours: yok ? null : 7.5 + (rnd() < 0.1 ? 4 : 0), importedAt: '2026-01-01T00:00:00Z', shiftId: rnd() < 0.2 ? 'B' : 'A' });
  }
  const ornek = s.supports.find(r => r.status === 'approved') ?? s.supports[0];
  for (let i = 0; i < 700; i++) {
    const p = s.people[Math.floor(rnd() * s.people.length)], d = once(1 + Math.floor(rnd() * GUN)), saatli = rnd() < 0.4;
    s.supports.push({ ...ornek, id: 'z' + i, code: 'DST-' + (5000 + i), fromDept: p.deptId, personIds: [p.id], start: d + 'T07:30', end: d + 'T16:30', shiftId: 'A', breakMinutes: 60, realized: true,
      status: ['approved', 'approved', 'pending', 'rejected'][i % 4], hours: saatli ? undefined : { [p.id]: 7.5 }, createdAt: d + 'T18:00:00.000Z', submittedAt: d + 'T18:00:00.000Z', issueResolved: false });
  }
  return s;
}
const yol = () => join(mkdtempSync(join(tmpdir(), 'puantaj-')), 'a.sqlite');
const kur = () => { const f = yol(), store = openStore(f); store.initialize('u1', durum(), 'x'); return store; };

test('pencereli okuma: pano, analiz, bütün raporlar, uyarılar ve kontrol listesi tam puantajla aynı', () => {
  const store = kur(), tam = store.read(true), son = store.read();
  assert.equal(tam.puantaj, null);
  assert.equal(son.puantaj.total, tam.state.attendance.length);
  assert.ok(son.state.attendance.length < tam.state.attendance.length / 3, `${son.state.attendance.length} / ${tam.state.attendance.length}`);
  assert.equal(son.state.attendance.filter(a => a.date >= son.puantaj.since).length, tam.state.attendance.filter(a => a.date >= son.puantaj.since).length);
  const simdi = new Date(), filtre = { from: once(GUN), to: bugun, deptIds: tam.state.departments.map(d => d.id) };
  let eski = 0;
  for (const kisi of ['admin', 'manager', 'auditor'].map(r => tam.state.users.find(u => u.role === r))) {
    const a = D.scoped(tam.state, kisi), b = D.scoped(son.state, kisi), ia = D.attendanceIndex(a), ib = D.attendanceIndex(b);
    assert.deepEqual(dashboard(b, filtre), dashboard(a, filtre), kisi.role + ' pano');
    assert.deepEqual(analytics(b, filtre), analytics(a, filtre), kisi.role + ' analiz');
    assert.deepEqual(JSON.parse(JSON.stringify(buildAll(b, filtre))), JSON.parse(JSON.stringify(buildAll(a, filtre))), kisi.role + ' raporlar');
    assert.deepEqual(D.attendanceChecks(b, ib, simdi), D.attendanceChecks(a, ia, simdi), kisi.role + ' kontroller');
    for (const [i, r] of a.supports.entries()) {
      const w = D.warnings(a, r, ia);
      assert.deepEqual(D.warnings(b, b.supports[i], ib), w, r.code);
      if (w.length && r.start < son.puantaj.since) eski++;
    }
  }
  assert.ok(eski > 20, 'pencereden eski kayıtta da uyarı sınandı');
});

test('pencereli yazma pencere dışındaki puantajı silmez, yalnız değişen satırı yazar', () => {
  const store = kur(), once_ = store.read(true).state.attendance;
  const deg = store.db.prepare('SELECT total_changes() AS n'), n0 = deg.get().n;
  store.update(({ state }) => { state.supports[0].note = 'yeni not'; });
  assert.ok(deg.get().n - n0 <= 3, 'bir kayıt değişince bütün tablo yazılmaz');
  const sonra = store.read(true).state;
  assert.deepEqual(sonra.attendance, once_);
  assert.ok(sonra.supports.some(r => r.note === 'yeni not'));
});

test('eski güne puantaj aktarımı ve eski tarihli destek tam puantajla denetlenir', () => {
  const since = puantajBaslangici();
  assert.equal(since, once(PUANTAJ_GUN));
  assert.equal(eskiTarihVar({ items: [{ start: once(300) + 'T07:30' }] }, since), true);
  assert.equal(eskiTarihVar({ rows: [{ date: since }] }, since), true, 'bir gün öncesi de gerekir (dinlenme kontrolü)');
  assert.equal(eskiTarihVar({ start: once(5) + 'T07:30', note: 'sicil 20001' }, since), false);
  const store = kur(), kisi = store.read().state.people[0], gun = once(300);
  const satir = { code: kisi.code, date: gun, status: 'absent', label: 'İzinli', _row: 2 };
  store.update(({ state }) => D.applyAction(state, state.users.find(u => u.role === 'admin'), 'import', { kind: 'attendance', rows: [satir], fileName: 'a.xlsx' }), undefined, true);
  const kayit = store.read(true).state.attendance.filter(a => a.id === kisi.id + ':' + gun);
  assert.equal(kayit.length, 1);
  assert.equal(kayit[0].label, 'İzinli');
});

test('10.000 satırlık puantaj dosyası büyük puantajda saniyeler içinde aktarılır', () => {
  const s = durum(), admin = s.users.find(u => u.role === 'admin'), rows = [];
  for (let g = 1; rows.length < 10000; g++) for (const p of s.people) if (rows.length < 10000) rows.push({ code: p.code, date: once(g), status: 'present', _row: rows.length + 2 });
  const once_ = s.attendance.length, t = performance.now();
  D.applyAction(s, admin, 'import', { kind: 'attendance', rows, fileName: 'a.xlsx' });
  assert.ok(performance.now() - t < 5000, `${Math.round(performance.now() - t)} ms`);
  assert.equal(new Set(s.attendance.map(a => a.id)).size, s.attendance.length);
  assert.ok(s.attendance.length >= once_);
});

test('büyük yanıt sıkıştırılır, küçük yanıt ve sıkıştırma istemeyen istemci düz alır', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-gzip-')), port = await bosPort();
  const app = createApplication({ port, database: join(dir, 'a.sqlite'), yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.store.initialize('u1', D.sampleHistory(D.seed('u1', 'admin@example.com'), new Date(), 28), passwordHash('Ilk-Parola-123456'));
  app.server.listen(port, '127.0.0.1');
  await once2(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const kok = app.baseUrl.origin;
  const giris = await fetch(kok + '/api/login', { method: 'POST', headers: { origin: kok, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.com', password: 'Ilk-Parola-123456' }) });
  const cookie = giris.headers.get('set-cookie').split(';')[0];
  const al = enc => fetch(kok + '/api/state', { headers: { cookie, 'accept-encoding': enc } });
  const sikisik = await al('gzip'), duz = await al('identity');
  assert.equal(sikisik.headers.get('content-encoding'), 'gzip');
  assert.equal(duz.headers.get('content-encoding'), null);
  const a = await sikisik.json(), b = await duz.json();
  assert.ok(a.state.attendance.length > 0);
  assert.deepEqual(a, b);
  assert.equal(giris.headers.get('content-encoding'), null);
});
