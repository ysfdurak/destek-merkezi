// 1 Ocak 2027: bir yıllık kayıtta Dönem özeti 11 sn sürüyordu; bağlantı kopunca çıkış iletisi İngilizceydi; API olmayan
// saati ve günü kabul ediyor, boş kullanıcı tanımında 500 dönüyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, applyAction, attendanceIndex, issues, seed } from '../lib/domain.mjs';
import { dashboard } from '../lib/dashboard.mjs';
import { agKoru } from '../lib/ag.mjs';
import { createApplication } from '../server/main.mjs';

const ilk = '2026-03-02', an = new Date('2026-12-01T10:00:00Z');
/** n kayıt: iki kişilik destekler, aynı gün birden çok bölüme, her dört kayıttan biri reddedilmiş; puantaj 9 saat. */
function yil(n) {
  const s = seed('o', 'o@f.test', an), sablon = s.people[0];
  s.people = Array.from({ length: 30 }, (_, i) => ({ ...sablon, id: 'k' + i, code: String(9000 + i), name: 'Kişi ' + i }));
  s.supports = []; s.attendance = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(ilk, Math.floor(i / 30)), a = 'k' + i % 30, b = 'k' + (i * 7 + 3) % 30, kisiler = a === b ? [a] : [a, b];
    s.supports.push({ id: 's' + i, code: 'DST-' + i, fromDept: 'TOP', toDept: i % 2 ? 'SEV' : 'IAD', personIds: kisiler, start: d + 'T07:30', end: d + 'T16:30', shiftId: 'A', realized: true,
      hours: Object.fromEntries(kisiler.map(k => [k, 2.1 + (i % 5)])), status: i % 4 === 3 ? 'rejected' : 'approved', createdAt: d + 'T18:00:00Z', submittedAt: d + 'T18:00:00Z' });
    s.attendance.push({ id: a + ':' + d, personId: a, date: d, status: 'present', hours: 9, shiftId: 'A', start: null, end: null });
  }
  return s;
}

test('günlük toplam dizinle ve dizinsiz aynı; süzülmüş liste ve sonradan değişen durum da doğru', () => {
  const s = yil(600), index = attendanceIndex(s);
  const esit = d => { const hepsi = d.supports.map(r => issues(d, r, index, an)); assert.deepEqual(hepsi, d.supports.map(r => issues(d, r, null, an))); return hepsi.flat().filter(x => x.code === 'exceeds').length; };
  const toplam = esit(s);
  assert.ok(toplam > 50, `örnek veri aşan kayıt içermeli: ${toplam}`);
  const suzulmus = esit({ ...s, supports: s.supports.filter(r => r.toDept === 'SEV') });
  assert.ok(suzulmus < toplam);
  for (const r of s.supports) if (r.status === 'approved' && r.id.endsWith('1')) r.status = 'rejected';   // dizin kurulduktan sonra (runRules)
  assert.ok(esit(s) < toplam);
});

test('pano kayıt iki katına çıkınca karesiyle büyümez', () => {
  const okuma = n => {
    const s = yil(n); let k = 0;
    for (const r of s.supports) { const d = r.start; Object.defineProperty(r, 'start', { get: () => (k++, d), enumerable: true }); }
    dashboard(s, { from: ilk, to: addDays(ilk, 300), deptIds: s.departments.map(d => d.id) });
    return k;
  };
  const a = okuma(1500), b = okuma(3000);
  assert.ok(b < a * 2.6, `1500 kayıtta ${a}, 3000 kayıtta ${b} okuma`);
});

test('vardiyada olmayan saat, dönemde olmayan gün kabul edilmez; doğrusu edilir', () => {
  const s = seed('o', 'o@f.test', an), admin = s.users[0], yap = (i, p) => applyAction(s, admin, i, p, an);
  const vardiya = (start, end) => yap('definition', { kind: 'shifts', value: { code: 'X1', name: 'Deneme', start, end } });
  for (const [a, b] of [['25:99', '99:00'], ['08:00', '24:00'], ['8:00', '17:00'], [undefined, '17:00']]) assert.throws(() => vardiya(a, b), /SS:DD/);
  vardiya('23:30', '07:59');
  const donem = (dateFrom, dateTo) => yap('window', { scope: 'all', dateFrom, dateTo, validFrom: '2026-12-01T00:00', validUntil: '2026-12-02T00:00', reason: 'düzeltme' });
  for (const [a, b] of [['2026-02-31', '2026-13-99'], ['2026-02-01', '2026-02-30'], ['', '2026-02-01'], [5, 6], ['2026-03-01', '2026-02-01']]) assert.throws(() => donem(a, b), /Tarih aralığı geçersiz/);
  donem('2028-02-29', '2028-02-29');
  assert.equal(s.windows[0].dateFrom, '2028-02-29');
});

test('ağ hatası ve HTML yanıt anlaşılır iletiyle durur; JSON yanıt ve hata yanıtı olduğu gibi geçer', async () => {
  const yanit = (status, tur) => agKoru(async () => new Response('x', { status, headers: { 'content-type': tur } }))('/api/logout');
  await assert.rejects(agKoru(async () => { throw new TypeError('Failed to fetch'); })('/api/logout'), /^Error: Sunucuya ulaşılamadı/);
  await assert.rejects(yanit(200, 'text/html; charset=utf-8'), /beklenmeyen bir yanıt/);
  assert.equal((await yanit(200, 'application/json')).status, 200);
  assert.equal((await yanit(502, 'text/html')).status, 502);
});

test('kullanıcı tanımı boş gelince 400', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-ocak-')), bos = createServer().listen(0, '127.0.0.1');
  await once(bos, 'listening');
  const { port } = bos.address();
  await new Promise(r => bos.close(r));
  const app = createApplication({ port, database: join(dir, 'app.sqlite'), yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const kok = app.baseUrl.origin;
  const post = (yol, govde, cookie) => fetch(kok + yol, { method: 'POST', headers: { origin: kok, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(govde) });
  const kurulum = await post('/api/setup', { name: 'Yönetici', email: 'admin@example.com', password: 'Ilk-Parola-123456', demo: false });
  const cerez = kurulum.headers.getSetCookie()[0].split(';')[0];
  const { revision } = await (await fetch(kok + '/api/state', { headers: { cookie: cerez } })).json();
  for (const value of [undefined, null, 5]) {
    const r = await post('/api/state', { action: 'definition', payload: { kind: 'users', value }, revision }, cerez);
    assert.deepEqual([r.status, (await r.json()).error], [400, 'Kullanıcı bilgisi eksik.']);
  }
});
