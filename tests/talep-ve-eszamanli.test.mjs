// 24 Aralık 2026 portföy denetimi, G paketi: DST-01 (ayrı kayda yazan kişiler birbirini engellemesin), DST-02 (değişmeyen
// durum yeniden gitmesin, bellekteki kopya doğru kalsın) ve sayıyla destek talebi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server/main.mjs';
import { openStore } from '../server/store.mjs';
import { addDays, applyAction, record, scoped, seed, today } from '../lib/domain.mjs';
import { gonderilen, kalan, talepDurumu } from '../lib/talep.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';
async function bosPort() { const sonda = createServer().listen(0, '127.0.0.1'); await once(sonda, 'listening'); const { port } = sonda.address(); await new Promise(r => sonda.close(r)); return port; }   // rastgele seçilen port dolu çıkabiliyordu

const PAROLA = 'cok-gizli-parola-1';
async function kurum(t) {
  const klasor = mkdtempSync(join(tmpdir(), 'destek-g-')), port = await bosPort();
  const app = createApplication({ profil: 'kucuk', host: '127.0.0.1', port, baseUrl: `http://127.0.0.1:${port}`, database: join(klasor, 'd.sqlite'), yedek: { acik: false }, mail: { mode: 'off' } });
  await new Promise(r => app.server.listen(port, '127.0.0.1', r));
  t.after(() => app.server.close());
  const kok = `http://127.0.0.1:${port}`;
  const oturum = async (yol, govde) => {
    const r = await fetch(kok + yol, { method: 'POST', headers: { origin: kok, 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    assert.ok(r.ok, `${yol} ${r.status}`);
    const cookie = r.headers.getSetCookie()[0].split(';')[0];
    return {
      cookie,
      oku: async (h = {}) => (await fetch(kok + '/api/state', { headers: { cookie, ...h } })).json(),
      yaz: async (action, payload, kayitlar = {}, ek = {}) => { const x = await fetch(kok + '/api/state', { method: 'POST', headers: { origin: kok, cookie, 'content-type': 'application/json' }, body: JSON.stringify({ action, payload, kayitlar, ...ek }) }); return { s: x.status, v: await x.json() }; }
    };
  };
  const admin = await oturum('/api/setup', { name: 'Yönetici', email: 'y@f.test', password: PAROLA, demo: false });
  const tanim = async (kind, value) => { const r = await admin.yaz('definition', { kind, value }); assert.equal(r.s, 200, r.v.error); return r.v.state; };
  await tanim('locations', { name: 'Gebze', code: 'GEB' });
  for (const k of ['WP', 'TOP', 'SEV']) await tanim('departments', { name: k, code: k, locationId: 'GEB' });
  for (let i = 0; i < 12; i++) for (const d of ['TOP', 'SEV']) await tanim('people', { name: `${d} Kişi ${i}`, code: `${d}${i}`, deptId: d });
  for (const d of ['WP', 'TOP', 'SEV']) await tanim('users', { name: `${d} Yetkilisi`, email: `${d.toLowerCase()}@f.test`, role: 'manager', deptIds: [d], localPassword: PAROLA });
  const giris = d => oturum('/api/login', { email: `${d.toLowerCase()}@f.test`, password: PAROLA });
  const kisiler = (await admin.oku()).state.people;
  return { app, admin, giris, kisi: kod => kisiler.find(p => p.code === kod).id };
}
const destek = (fromDept, toDept, personIds, ek = {}) => ({ fromDept, toDept, personIds, date: addDays(today(), 1), shiftId: 'A', hours: Object.fromEntries(personIds.map(id => [id, 3])), breakMinutes: 0, realized: false, note: 'Yoğunluk', ...ek });
const vardiya = async a => { const s = (await a.oku()).state; if (!s.shifts.some(x => x.id === 'A')) await a.yaz('definition', { kind: 'shifts', value: { name: 'A', code: 'A', start: '07:00', end: '15:30', mealMinutes: 30, teaMinutes: 30 } }); };

test('aynı anda ayrı kayıt giren 10 kişinin hepsi kaydeder; aynı kaydı eski hâliyle düzenleyen uyarılır', async t => {
  const k = await kurum(t);
  await vardiya(k.admin);
  const yarin = addDays(today(), 1);
  const sonuc = await Promise.all(Array.from({ length: 10 }, (_, i) => k.admin.yaz('support', destek('TOP', 'WP', [k.kisi('TOP' + i)], { date: yarin }))));
  assert.deepEqual(sonuc.map(r => r.s), Array(10).fill(200), sonuc.map(r => r.v.error).join());
  const d = (await k.admin.oku()).state;
  assert.equal(new Set(d.supports.map(r => r.code)).size, 10, 'her kaydın kodu ayrı');

  const r = d.supports[0], surum = { ['supports:' + r.id]: r.rev };
  const degistir = note => ({ ...r, date: yarin, note });
  assert.equal((await k.admin.yaz('support', degistir('Birinci düzeltme'), surum)).s, 200);
  const ikinci = await k.admin.yaz('support', degistir('İkinci düzeltme'), surum);
  assert.equal(ikinci.s, 409);
  assert.match(ikinci.v.error, /başka biri değiştirdi/);
  assert.equal((await k.admin.oku()).state.supports.find(x => x.id === r.id).note, 'Birinci düzeltme', 'ilk yazan ezilmez');
  assert.equal((await k.admin.yaz('support', degistir('Sürümsüz'), {})).s, 409, 'düzenlemede sürüm göndermeyen denetimi atlayamaz');
  // Eski istemci (kayitlar göndermez) eski kurala bağlı
  const c = await fetch(k.app.baseUrl.origin + '/api/state', { method: 'POST', headers: { origin: k.app.baseUrl.origin, cookie: k.admin.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'rules', payload: {}, revision: 1 }) });
  assert.equal(c.status, 409);
  // Başkasının onayladığı kayda ikinci karar
  const wp = await k.giris('WP'), bekleyen = (await wp.oku()).state.supports[3];
  const karar = () => wp.yaz('decision', { id: bekleyen.id, status: 'approved' }, { ['supports:' + bekleyen.id]: bekleyen.rev });
  assert.deepEqual((await Promise.all([karar(), karar()])).map(x => x.s).sort(), [200, 409]);
});

test('değişmeyen durum yeniden gitmez; bellekteki kopya veritabanıyla aynı kalır, başarısız kayıt iz bırakmaz', async t => {
  const k = await kurum(t);
  await vardiya(k.admin);
  const ilk = await k.admin.oku();
  assert.deepEqual(await k.admin.oku({ 'x-bilinen': ilk.bilinen }), { ayni: true, revision: ilk.revision });
  const top = await k.giris('TOP');
  assert.ok((await top.oku({ 'x-bilinen': ilk.bilinen })).state, 'başkasının işaretiyle kısa yanıt alınmaz');
  await k.admin.yaz('support', destek('TOP', 'WP', [k.kisi('TOP1')]));
  assert.ok((await k.admin.oku({ 'x-bilinen': ilk.bilinen })).state, 'değişince bütünü gelir');
  assert.equal((await k.admin.yaz('supportBatch', { items: [destek('TOP', 'WP', [k.kisi('TOP2')]), destek('TOP', 'TOP', [k.kisi('TOP3')])] })).s, 400);
  const u = (await k.admin.oku()).state.users.find(x => x.email === 'top@f.test');
  await k.admin.yaz('definition', { kind: 'users', value: { ...u, active: false } }, { ['users:' + u.id]: u.rev });
  assert.equal((await fetch(k.app.baseUrl.origin + '/api/state', { headers: { cookie: top.cookie, 'x-bilinen': 'x' } })).status, 401, 'pasif hesap kısa yanıt da alamaz');
  const bellek = k.app.store.read().state, taze = openStore(k.app.store.db.prepare('PRAGMA database_list').get().file, { onbellek: false }).read().state;
  for (const alan of ['supports', 'users', 'people', 'events', 'settings', 'requests']) assert.deepEqual(JSON.parse(JSON.stringify(bellek[alan])), taze[alan], alan);
});

test('aynı milisaniyede yazılan iki işlemin sırası yeniden açılışta değişmez', () => {
  const dosya = join(mkdtempSync(join(tmpdir(), 'destek-sira-')), 'd.sqlite'), depo = openStore(dosya), s = seed('o', 'o@f.test'), an = new Date();
  depo.initialize('o', s, 'x');
  depo.read();
  for (const ad of ['birinci', 'ikinci']) depo.update(d => { record(d.state, d.state.users[0], ad, ad, an); });
  const ilk = x => x.read().state.events.slice(0, 2).map(e => e.action);
  assert.deepEqual(ilk(depo), ['ikinci', 'birinci']);
  assert.deepEqual(ilk(openStore(dosya)), ['ikinci', 'birinci']);
});

test('silinen hiyerarşi birimi yenilemeden sonra geri gelmez', async t => {
  const { admin } = await kurum(t);
  await admin.yaz('orgLevels', { levels: ['Bölüm', 'Müdürlük'] }, { 'settings:config': (await admin.oku()).state.settings.rev ?? 0 });
  const r = await admin.yaz('definition', { kind: 'orgUnits', value: { name: 'Çıkış Müdürlüğü', code: 'CIK', level: 2 } });
  assert.equal(r.s, 200, r.v.error);
  const birim = r.v.state.orgUnits[0];
  assert.equal((await admin.yaz('definition', { kind: 'users', value: { name: 'Müdür', email: 'mudur@f.test', role: 'manager', deptIds: [], orgUnitIds: [birim.id], localPassword: PAROLA } })).s, 200);
  assert.equal((await admin.yaz('deleteOrgUnit', { id: birim.id }, { ['orgUnits:' + birim.id]: birim.rev })).s, 200);
  const mudur = (await admin.oku({ 'x-puantaj': 'tumu' })).state.users.find(x => x.email === 'mudur@f.test');
  assert.deepEqual(mudur.orgUnitIds, [], 'kullanıcının yetkisinden de çıktı');
  assert.equal((await admin.yaz('definition', { kind: 'users', value: { ...mudur, active: false } }, { ['users:' + mudur.id]: mudur.rev })).s, 200, 'pasife alınabiliyor');
  assert.deepEqual((await admin.oku()).state.orgUnits, []);
  assert.deepEqual((await admin.oku({ 'x-puantaj': 'tumu' })).state.orgUnits, [], 'veritabanından da silindi');
});

test('sayıyla talep: birkaç bölüm gönderir, toplam talebi aşamaz, reddedilenin yeri açılır', async t => {
  const k = await kurum(t);
  await vardiya(k.admin);
  const [wp, top, sev] = [await k.giris('WP'), await k.giris('TOP'), await k.giris('SEV')];
  const yarin = addDays(today(), 1);
  const ac = await wp.yaz('request', { toDept: 'WP', date: yarin, shiftId: 'A', count: 5, fromDepts: [], note: 'Paletleme' });
  assert.equal(ac.s, 200, ac.v.error);
  const q = ac.v.state.requests[0];
  assert.equal(q.code, 'TLP-0001');
  const gonder = (o, d, ns, ek) => o.yaz('support', destek(d, 'WP', ns.map(n => k.kisi(d + n)), { date: yarin, requestId: q.id, ...ek }));
  assert.equal((await gonder(top, 'TOP', [0, 1, 2])).s, 200);
  const gorunen = (await sev.oku()).state;
  assert.equal(gonderilen(gorunen, gorunen.requests[0]), 3, 'Sevkiyat, Toplama’nın kaç kişi gönderdiğini görür');
  assert.equal(gorunen.supports.length, 0, 'ama kaydını görmez');
  const fazla = await gonder(sev, 'SEV', [0, 1, 2]);
  assert.equal(fazla.s, 400);
  assert.match(fazla.v.error, /5 kişi istendi; en çok 2 kişi daha/);
  // Aynı anda iki bölümden gelen son iki yer: toplam yine 5'i geçmez
  const yaris = await Promise.all([gonder(sev, 'SEV', [0, 1]), gonder(top, 'TOP', [3, 4])]);
  assert.deepEqual(yaris.map(r => r.s).sort(), [200, 400]);
  let d = (await wp.oku()).state;
  assert.equal(talepDurumu(d, d.requests[0]), 'karsilandi');
  assert.match((await gonder(sev, 'SEV', [5])).v.error, /karşılandı/);
  const ilk = d.supports.find(r => r.personIds.length === 3);
  assert.equal((await wp.yaz('decision', { id: ilk.id, status: 'rejected', reason: 'Yarın gerek kalmadı' }, { ['supports:' + ilk.id]: ilk.rev })).s, 200);
  d = (await wp.oku()).state;
  assert.equal(kalan(d, d.requests[0]), 3);
  assert.equal((await gonder(sev, 'SEV', [6], { date: addDays(yarin, 1) })).s, 400, 'talebin günü değiştirilemez');
  const g = d.requests[0], surum = { ['requests:' + g.id]: g.rev };
  assert.match((await wp.yaz('request', { ...g, count: 1 }, surum)).v.error, /2 kişi gönderildi/);
  assert.equal((await top.yaz('closeRequest', { id: g.id }, surum)).s, 400, 'başka bölüm kapatamaz');
  assert.equal((await wp.yaz('closeRequest', { id: g.id }, surum)).s, 200);
  assert.match((await gonder(sev, 'SEV', [7])).v.error, /kapatıldı/);
});

test('talep yalnız istenen bölümlere görünür; geçersiz sayı ve gün reddedilir', () => {
  const now = new Date('2026-12-24T09:00:00Z'), s = seed('owner', 'a@b.test', now);
  const u = id => s.users.find(x => x.id === id), yarin = '2026-12-25';
  const talep = (ek = {}, kim = 'u-sev') => applyAction(s, u(kim), 'request', { toDept: 'SEV', date: yarin, shiftId: 'A', count: 2, fromDepts: ['TOP'], note: '', ...ek }, now);
  for (const count of [0, -1, 2.5, 'beş', '', 201, null]) assert.throws(() => talep({ count }), /Kişi sayısı/, String(count));
  for (const date of ['2026-12-23', '2026-02-31', '', '2027-12-01']) assert.throws(() => talep({ date }), undefined, date);
  assert.throws(() => talep({ fromDepts: ['SEV'] }), /geçersiz/);
  assert.throws(() => talep({}, 'u-top'), /yetkili olduğun/);
  assert.throws(() => talep({}, 'u-read'), /yetkili olduğun/);
  s.requests = [];
  talep();
  assert.equal(scoped(s, u('u-top')).requests.length, 1);
  assert.equal(scoped(s, u('u-mal')).requests.length, 0);
  assert.equal(scoped(s, u('u-read')).requests.length, 1, 'rapor izleyicisi görür');
  const mal = s.people.find(p => p.deptId === 'MAL');
  assert.throws(() => applyAction(s, u('u-mal'), 'support', destek('MAL', 'SEV', [mal.id], { date: yarin, requestId: s.requests[0].id }), now), /bu bölümden istenmedi/);
  assert.equal(talepDurumu(s, s.requests[0], new Date('2026-12-26T09:00:00Z')), 'gecti');
});
