// 19 Aralık 2026 kararları (tur 2 soruları; Yusuf). Her test eski kodda kırmızıydı.
//   1. Hesap kilidi hesap + IP çiftine bağlı (B): başkası yanlış denemelerle yöneticiyi her yerden kilitleyemez.
//      Genel karar: doğru parola ağ (IP) sınırında da geçer, yanlış parola o sınırda 429 alır.
//   2. Örnek verili kurum alanında sahipten başka parolalı kullanıcı oluşunca kimlik seçici kapanır (B). Demo sunucusu değişmez.
//   3. Herkese açık demo dolunca en uzun süredir boşta (en az 1 saat) duran alan silinip yer açılır (B).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs';
import { request as httpRequest, createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server/main.mjs';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

/** Kurum kurulumu: ilk kurulum sunucunun başında (vekilsiz) yapılır, sonra aynı veritabanı vekil arkasında açılır;
 *  istemci adresi X-Forwarded-For'dan gelir (iki farklı cihaz denenebilsin). */
async function kurum(t, { demo = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'destek-k19-'));
  const database = join(dir, 'app.sqlite');
  const ilkPort = await freePort();
  const ilk = createApplication({ port: ilkPort, database, yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  ilk.server.listen(ilkPort, '127.0.0.1');
  await once(ilk.server, 'listening');
  let kur;
  try {
    kur = await fetch(ilk.baseUrl.origin + '/api/setup', { method: 'POST', headers: { origin: ilk.baseUrl.origin, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Demo Yönetici', email: 'admin@example.com', password: 'Ilk-Parola-123456', demo }) });
  } finally { await new Promise(r => ilk.server.close(r)); ilk.store.db.close(); }
  assert.equal(kur.status, 201);
  const app = createApplication({ host: '127.0.0.1', port: 0, baseUrl: 'https://destek.kurum.test', proxy: true, database, yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const port = app.server.address().port;
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = istemci(port, 'destek.kurum.test', '10.0.0.5');
  return { app, call, cerez };
}
const cerez = r => (r.headers['set-cookie'] ?? []).map(c => c.split(';')[0]).join('; ');
/** Host başlığı fetch ile yazılamadığı için düz http isteği. */
const istemci = (port, host, varsayilanIp) => (path, { body, cookie, ip = varsayilanIp, headers = {} } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const req = httpRequest({ host: '127.0.0.1', port, path, method: data ? 'POST' : 'GET', headers: {
    host, 'x-forwarded-for': ip, ...(cookie ? { cookie } : {}),
    ...(data ? { 'content-type': 'application/json', origin: `https://${host}` } : {}), ...headers,
  } }, res => {
    let text = '';
    res.on('data', c => text += c);
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) }));
  });
  req.on('error', reject);
  req.end(data);
});
async function demoSunucusu(t, demo = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'destek-k19d-'));
  const app = createApplication({ host: '127.0.0.1', port: 0, baseUrl: 'https://destek.ornek.test', proxy: true, database: join(dir, 'd.sqlite'), yedek: { acik: false }, demo: { acik: true, klasor: join(dir, 'demo'), ...demo } });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); rmSync(dir, { recursive: true, force: true }); });
  return { app, dir, call: istemci(app.server.address().port, 'destek.ornek.test', '203.0.113.7') };
}

test('hesap kilidi hesap + IP çiftine bağlı: saldırganın 5 yanlışı yöneticiyi başka cihazdan kilitlemez', async t => {
  const { call } = await kurum(t);
  const gir = (password, ip) => call('/api/login', { body: { email: 'admin@example.com', password }, ip });
  for (let i = 0; i < 5; i++) assert.equal((await gir('yanlis-parola-xx', '203.0.113.66')).status, 401);
  assert.equal((await gir('Ilk-Parola-123456', '203.0.113.66')).status, 429, 'saldırganın cihazında hesap kilitli (doğru parola da beklenir)');
  assert.equal((await gir('Ilk-Parola-123456', '10.0.0.5')).status, 200, 'yönetici kendi bilgisayarından girer');
  // E-posta büyük/küçük harf ya da boşlukla kilit atlatılamaz
  assert.equal((await call('/api/login', { body: { email: ' ADMIN@example.com ', password: 'Ilk-Parola-123456' }, ip: '203.0.113.66' })).status, 429);
});

test('parola doğrulaması arka iş parçacığında; aynı anda gelen yanlışlar hesap kilidini yine kurar (21 Aralık 2026)', async t => {
  // Hata defteri: "Ara katman küresel kilidi olay döngüsünde bekledi" (Emanet) ve "Aynı anda gönderilen PIN denemeleri
  // kilidi aştı" (Zimmet). scryptSync her girişte olay döngüsünü kilitliyordu; await'e alınınca kilit yarışa açılır:
  // 10 yanlış ve doğru parola aynı anda gelince hepsi ön denetimi boş sayaçla geçer. Kilit await'ten sonra yeniden sorulur.
  const { call } = await kurum(t);
  const ip = '203.0.113.77';
  const hepsi = await Promise.all([...Array.from({ length: 10 }, () => 'yanlis-parola-xx'), 'Ilk-Parola-123456']
    .map(password => call('/api/login', { body: { email: 'admin@example.com', password }, ip })));
  const dogru = hepsi.pop();
  assert.ok(hepsi.every(r => [401, 429].includes(r.status)), hepsi.map(r => r.status).join(','));
  assert.equal(dogru.status, 429, 'aynı anda 10 yanlışla gelen doğru parola girmemeli');
  assert.equal((await call('/api/login', { body: { email: 'admin@example.com', password: 'Ilk-Parola-123456' }, ip })).status, 429);
});

test('ağ (IP) sınırı dolunca doğru parola yine girer, yanlış parola 429 alır', async t => {
  const { call } = await kurum(t);
  const ip = '10.0.0.9';
  // Aynı ağdan (ortak çıkış adresi) 30 yanlış deneme, farklı e-postalara: ağ sınırı dolar
  for (let i = 0; i < 30; i++) await call('/api/login', { body: { email: `yok${i}@example.com`, password: 'yanlis-parola-xx' }, ip });
  assert.equal((await call('/api/login', { body: { email: 'yok@example.com', password: 'yanlis-parola-xx' }, ip })).status, 429);
  assert.equal((await call('/api/login', { body: { email: 'admin@example.com', password: 'Ilk-Parola-123456' }, ip })).status, 200);
  // Doğru giriş ağ sayacını sıfırlamaz: saldırgan kendi hesabıyla girip 30 yeni tahmin hakkı kazanamaz
  assert.equal((await call('/api/login', { body: { email: 'yok@example.com', password: 'yanlis-parola-xx' }, ip })).status, 429);
});

test('örnek verili kurum alanında sahipten başka parolalı kullanıcı eklenince kimlik seçici kapanır', async t => {
  const { call } = await kurum(t, { demo: true });
  const giris = await call('/api/login', { body: { email: 'admin@example.com', password: 'Ilk-Parola-123456' } });
  assert.equal(giris.status, 200);
  const owner = cerez(giris), as = { 'x-demo-user': 'u-mal' };
  const once_ = (await call('/api/state', { cookie: owner, headers: as })).json();
  assert.equal(once_.canTest, true, 'yalnız örnek kişiler varken seçici açık');
  assert.equal(once_.actor.id, 'u-mal');
  const top = { id: 'u-top', name: 'Sevgi Kara · Toplama', email: 'toplama@example.com', role: 'manager', deptIds: ['TOP'], orgUnitIds: [], active: true, localPassword: 'Toplama-Parola-1234' };
  const kaydet = await call('/api/state', { cookie: owner, body: { action: 'definition', revision: once_.revision, payload: { kind: 'users', value: top } } });
  assert.equal(kaydet.status, 200);
  const sonra = (await call('/api/state', { cookie: owner, headers: as })).json();
  assert.equal(sonra.canTest, false, 'gerçek parolalı kullanıcı var: deneme kimliği kapandı');
  assert.notEqual(sonra.actor.id, 'u-mal', 'başlıkla başka kimliğe geçilemez');
  assert.deepEqual(sonra.testUsers, []);
  assert.equal(sonra.testKapali, true, 'ekran seçicinin neden kapandığını söyler');
  assert.equal(once_.testKapali, undefined);
  // Yazma da başkası adına yapılamaz: kaydı Sevgi olarak girip Halil olarak onaylama yolu kapalı
  const r = await call('/api/state', { cookie: owner, headers: { 'x-demo-user': 'u-sev' }, body: { action: 'rules', payload: {}, revision: sonra.revision } });
  assert.equal(r.status, 200);
  assert.equal(r.json().actor.id, sonra.actor.id);
});

test('demo sunucusunda kimlik seçici açık kalır (parolalı kullanıcı eklense de)', async t => {
  const { call } = await demoSunucusu(t);
  const a = await call('/api/demo', { body: {} });
  assert.equal(a.status, 201);
  const c = cerez(a);
  const v = (await call('/api/state', { cookie: c })).json();
  const top = { id: 'u-top', name: 'Sevgi', email: 'toplama@example.com', role: 'manager', deptIds: ['TOP'], orgUnitIds: [], active: true, localPassword: 'Toplama-Parola-1234' };
  assert.equal((await call('/api/state', { cookie: c, body: { action: 'definition', revision: v.revision, payload: { kind: 'users', value: top } } })).status, 200);
  assert.equal((await call('/api/state', { cookie: c, headers: { 'x-demo-user': 'u-mal' } })).json().canTest, true);
});

test('demo dolunca en uzun süredir boşta (en az 1 saat) duran alan silinir; hepsi kullanılıyorsa 503', async t => {
  const { app, dir, call } = await demoSunucusu(t, { enFazla: 3, saatlikIpSiniri: 50 });
  const ac = ip => call('/api/demo', { body: {}, ip });
  const dosyalar = () => readdirSync(join(dir, 'demo')).filter(f => f.endsWith('.sqlite'));
  for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3']) assert.equal((await ac(ip)).status, 201);
  // Hepsi az önce kullanıldı: gerçek ziyaretçinin alanı silinmez
  assert.equal((await ac('203.0.113.4')).status, 503);
  const [a, b] = dosyalar();
  const iki = new Date(Date.now() - 2 * 3600000), uc = new Date(Date.now() - 3 * 3600000);
  utimesSync(join(dir, 'demo', a), iki, iki);
  utimesSync(join(dir, 'demo', b), uc, uc);
  assert.equal((await ac('203.0.113.4')).status, 201, 'boştaki alan silinip yer açıldı');
  const kalan = dosyalar();
  assert.equal(kalan.length, 3);
  assert.ok(!kalan.includes(b), 'en uzun süredir boşta olan silindi');
  assert.ok(kalan.includes(a), 'daha az boşta olan kaldı');
  assert.equal(app.demo.summary().rows.some(r => r.tur === 'yer_acildi'), true, 'sayaçta görünür');
});

test('hesap kilidi: aynı IPv6 bağlantısı adres değiştirerek kilidi aşamaz (DIY-02)', async t => {
  const { call } = await kurum(t);
  const gir = (password, ip) => call('/api/login', { body: { email: 'admin@example.com', password }, ip });
  for (let i = 0; i < 5; i++) assert.equal((await gir('yanlis-parola-xx', `2a02:1:2:3::${i + 1}`)).status, 401);
  assert.equal((await gir('yanlis-parola-xx', '2a02:1:2:3:aaaa::9')).status, 429);
  assert.equal((await gir('Ilk-Parola-123456', '2a02:1:2:4::1')).status, 200, 'başka bağlantı kilitlenmez');
});
