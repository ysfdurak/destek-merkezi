// Kurum kurulumu: sürüm tutarlılığı, ortam değişkeninden ilk yönetici, onaylı bildirim ve varsayılan kapalı sürüm kontrolü.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { configFromEnv, createApplication } from '../server/main.mjs';
import { PROJE, SURUM } from '../server/surum.mjs';
import { yeniMi } from '../server/kurulum.mjs';

const SIFRE = 'Kurum-Ilk-Sifresi-2026';

async function start(t, env = {}, fetcher) {
  const dir = mkdtempSync(join(tmpdir(), 'destek-kurum-'));
  const config = configFromEnv({
    DESTEK_BASE_URL: 'https://destek.kurum.test', DATA_DIR: dir, DEMO_MODE: 'false',
    DESTEK_ILK_YONETICI: 'bt@kurum.test', DESTEK_ILK_SIFRE: SIFRE, DESTEK_ILK_AD: 'BT Yönetici',
    DESTEK_BILDIRIM_URL: 'https://olcum.ornek.test/kurulum/v1/bildir',
    DESTEK_SURUM_URL: 'https://olcum.ornek.test/kurulum/v1/surum', ...env
  });
  config.yedek.acik = false;
  const app = createApplication(config, { fetcher });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const port = app.server.address().port;
  t.after(async () => { await new Promise(r => app.server.close(r)); rmSync(dir, { recursive: true, force: true }); });
  const call = (path, { body, cookie } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = httpRequest({ host: '127.0.0.1', port, path, method: data ? 'POST' : 'GET', headers: {
      host: 'destek.kurum.test', ...(cookie ? { cookie } : {}),
      ...(data ? { 'content-type': 'application/json', origin: 'https://destek.kurum.test' } : {})
    } }, res => {
      let text = '';
      res.on('data', c => text += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(data);
  });
  const login = async (email = 'bt@kurum.test', password = SIFRE) => {
    const r = await call('/api/login', { body: { email, password } });
    assert.equal(r.status, 200, 'giriş');
    return (r.headers['set-cookie'] ?? []).map(c => c.split(';')[0]).join('; ');
  };
  return { app, dir, call, login };
}

test('sürüm üç yerde aynı: server/surum.mjs, package.json, CHANGELOG.md', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, SURUM);
  assert.match(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), new RegExp(`^## \\[${SURUM.replaceAll('.', '\\.')}\\]`, 'm'));
  assert.equal(PROJE, 'destek');
});

test('yeniMi sürümleri sayı olarak karşılaştırır', () => {
  assert.equal(yeniMi('1.10.0', '1.9.3'), true);
  assert.equal(yeniMi('1.8.0', '1.8.0'), false);
  assert.equal(yeniMi('1.7.9', '1.8.0'), false);
});

test('ilk yönetici ortam değişkeninden bir kez kurulur; çalışma alanı boş başlar', async t => {
  const istekler = [];
  const { call, login, dir } = await start(t, {}, async (...a) => { istekler.push(a); throw Error('ağ yok'); });
  assert.equal((await call('/api/startup')).json().setup, false, 'kurulum ekranı açılmamalı');
  const s = (await call('/api/state', { cookie: await login() })).json();
  assert.equal(s.actor.name, 'BT Yönetici');
  assert.equal(s.state.isDemo, false);
  assert.deepEqual([s.state.people.length, s.state.supports.length, s.state.departments.length], [0, 0, 0]);
  assert.equal(s.surum, SURUM);
  assert.equal(s.kurulum, true);
  assert.equal(istekler.length, 0, 'açılışta dışarıya istek gitmemeli');
  // İkinci açılışta değişkenler yok sayılır (farklı parola yazılsa da mevcut yönetici değişmez).
  const again = createApplication({ ...configFromEnv({ DESTEK_BASE_URL: 'https://destek.kurum.test', DATA_DIR: dir, DESTEK_ILK_YONETICI: 'baska@kurum.test', DESTEK_ILK_SIFRE: 'Baska-Bir-Sifre-123' }), yedek: { acik: false } });
  assert.equal(again.store.read().state.users.length, 1);
  assert.equal(again.store.read().state.users[0].email, 'bt@kurum.test');
  again.store.db.close();
});

test('geçersiz ilk yönetici ayarı açılışı durdurur', () => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-kurum-'));
  try {
    assert.throws(() => createApplication({ ...configFromEnv({ DESTEK_BASE_URL: 'https://destek.kurum.test', DATA_DIR: dir, DESTEK_ILK_YONETICI: 'bt@kurum.test', DESTEK_ILK_SIFRE: 'kisa' }), yedek: { acik: false } }), /12 karakter/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('bildirim yalnız yönetici onayıyla gider; yalnız izinli alanlar gönderilir', async t => {
  const giden = [];
  const fetcher = async (url, init) => { giden.push({ url: String(url), init }); return new Response('{"tamam":true}', { status: 201 }); };
  const { call, login } = await start(t, {}, fetcher);
  const c = await login();
  let d = (await call('/api/kurulum', { cookie: c })).json();
  assert.equal(d.bildirim.durum, 'sorulmadi');
  assert.equal(d.surumKontrol.acik, false, 'sürüm kontrolü varsayılan kapalı');
  assert.equal(giden.length, 0, 'ekranı açmak dışarıya istek göndermez');

  assert.equal((await call('/api/kurulum', { cookie: c, body: { islem: 'bildir', kurum: 'X' } })).status, 400);
  d = (await call('/api/kurulum', { cookie: c, body: { islem: 'bildir', kurum: 'Örnek Lojistik', iletisim: 'bt@kurum.test', not: 'Depo' } })).json();
  assert.equal(d.bildirim.durum, 'gonderildi');
  assert.equal(giden.length, 1);
  assert.equal(giden[0].url, 'https://olcum.ornek.test/kurulum/v1/bildir');
  const g = JSON.parse(giden[0].init.body);
  assert.deepEqual(Object.keys(g).sort(), ['dil', 'iletisim', 'kimlik', 'kurum', 'not', 'p', 'surum']);
  assert.deepEqual([g.p, g.surum, g.kurum], ['destek', SURUM, 'Örnek Lojistik']);
  assert.match(g.kimlik, /^[0-9a-f-]{36}$/);
});

test('sürüm kontrolü açılınca yalnız proje ve sürüm sorulur; yeni sürüm ve güvenlik uyarısı gösterilir', async t => {
  const giden = [];
  const fetcher = async url => { giden.push(String(url)); return new Response(JSON.stringify({ surum: '9.0.0', guvenlik: true, adres: 'https://github.com/ysfdurak/destek-merkezi/releases/tag/v9.0.0' }), { status: 200 }); };
  const { call, login } = await start(t, {}, fetcher);
  const c = await login();
  const d = (await call('/api/kurulum', { cookie: c, body: { islem: 'surum-kontrol', acik: true } })).json();
  assert.equal(d.surumKontrol.acik, true);
  assert.deepEqual([d.surumKontrol.sonuc.son, d.surumKontrol.sonuc.yeni, d.surumKontrol.sonuc.guvenlik], ['9.0.0', true, true]);
  const u = new URL(giden[0]);
  assert.deepEqual([...u.searchParams.keys()].sort(), ['p', 's']);
  // Gün içinde ikinci açılış yeniden sormaz.
  await call('/api/kurulum', { cookie: c });
  assert.equal(giden.length, 1);
  const kapali = (await call('/api/kurulum', { cookie: c, body: { islem: 'surum-kontrol', acik: false } })).json();
  assert.equal(kapali.surumKontrol.acik, false);
});

test('adresler boşsa bölüm görünmez; yönetici olmayan ve demo erişemez', async t => {
  const { call, login } = await start(t, { DESTEK_BILDIRIM_URL: '', DESTEK_SURUM_URL: '' });
  const c = await login();
  assert.equal((await call('/api/state', { cookie: c })).json().kurulum, undefined);
  assert.equal((await call('/api/kurulum')).status, 401);
});

test('e-posta ayarı ortam değişkeninden okunur, varsayılan kapalı', () => {
  assert.deepEqual(configFromEnv({ DESTEK_BASE_URL: 'https://a.test' }).mail, { mode: 'off' });
  const m = configFromEnv({ DESTEK_BASE_URL: 'https://a.test', DESTEK_MAIL_MODE: 'live', DESTEK_GRAPH_TENANT_ID: 't', DESTEK_GRAPH_CLIENT_ID: 'c', DESTEK_MAIL_SENDER: 'destek@kurum.test', DESTEK_MAIL_DOMAINS: 'kurum.test, kurum.com.tr' }).mail;
  assert.deepEqual([m.mode, m.sender, m.allowedRecipientDomains], ['live', 'destek@kurum.test', ['kurum.test', 'kurum.com.tr']]);
});
