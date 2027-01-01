// Aynı tarayıcıda öteki sekmede başka hesaba geçilince eski sekmenin yazdığı kayıt yeni kişinin adına geçiyordu (Ocak turu,
// türdeş tarama: Emanet 38, Zimmet 147). Bu testler eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server/main.mjs';

const PAROLA = 'Ilk-Parola-123456';
async function kurum(t) {
  const sonda = createServer().listen(0, '127.0.0.1');
  await once(sonda, 'listening');
  const port = sonda.address().port;
  await new Promise(r => sonda.close(r));
  const dir = mkdtempSync(join(tmpdir(), 'destek-hesap-'));
  const app = createApplication({ port, database: join(dir, 'app.sqlite'), yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const kok = app.baseUrl.origin;
  const iste = (yol, { govde, cerez, ...baslik } = {}) => fetch(kok + yol, { method: govde ? 'POST' : 'GET', headers: { origin: kok, 'content-type': 'application/json', ...(cerez ? { cookie: cerez } : {}), ...baslik }, body: govde && JSON.stringify(govde) });
  const cerezi = r => r.headers.getSetCookie()[0].split(';')[0];
  const ilk = cerezi(await iste('/api/setup', { govde: { name: 'Yönetici', email: 'admin@example.com', password: PAROLA, demo: false } }));
  const yaz = (action, payload, ek) => iste('/api/state', { govde: { action, payload, kayitlar: {} }, cerez: ilk, ...ek });
  const r = await yaz('definition', { kind: 'users', value: { name: 'İkinci Yönetici', email: 'ikinci@example.com', role: 'admin', deptIds: [], active: true, localPassword: PAROLA } });
  assert.equal(r.status, 200, await r.text());
  const giris = async email => cerezi(await iste('/api/login', { govde: { email, password: PAROLA } }));
  const a = await giris('admin@example.com'), b = await giris('ikinci@example.com');
  const kim = async cerez => (await iste('/api/state', { cerez })).headers.get('x-hesap');
  return { app, iste, a, b, kim };
}
const lokasyon = ad => ({ action: 'definition', payload: { kind: 'locations', value: { code: ad, name: ad, active: true } }, kayitlar: {} });

test('hesabı değişen sekmenin yazma isteği yapılmaz; oturumdaki hesap yanıtta söylenir', async t => {
  const { app, iste, a, b, kim } = await kurum(t);
  const A = await kim(a), B = await kim(b);
  assert.ok(A && B && A !== B, 'her yanıt oturumdaki hesabı X-Hesap ile taşır');

  // Sekme A ile açıldı, çerez artık B'nin
  const onceki = JSON.stringify(app.store.read().state);
  for (const [yol, govde] of [['/api/state', lokasyon('L1')], ['/api/password', { current: PAROLA, next: 'Yeni-Parola-123456' }], ['/api/mail-test', {}], ['/api/kurulum', { islem: 'reddet' }]]) {
    const r = await iste(yol, { govde, cerez: b, 'x-hesap': A }), v = await r.json();
    assert.equal(r.status, 409, yol);
    assert.equal(v.kod, 'hesap_degisti', yol);
    assert.match(v.error, /başka bir hesaba geçildi; işlem yapılmadı/);
    assert.equal(r.headers.get('x-hesap'), B, yol);
  }
  assert.equal(JSON.stringify(app.store.read().state), onceki, 'hiçbir şey yazılmadı');
  assert.equal((await iste('/api/login', { govde: { email: 'ikinci@example.com', password: PAROLA } })).status, 200, 'parola değişmedi');
  const en = await (await iste('/api/state', { govde: lokasyon('L1'), cerez: b + '; destek_dil=en', 'x-hesap': A })).json();
  assert.deepEqual(en, { error: 'This browser switched to another account; nothing was saved. Reload the page.', kod: 'hesap_degisti' });

  // Kendi hesabıyla ve başlığı hiç göndermeyen eski istemciyle işlem yapılır
  const kendi = await iste('/api/state', { govde: lokasyon('L2'), cerez: b, 'x-hesap': B });
  assert.equal(kendi.status, 200, await kendi.text());
  assert.equal((await iste('/api/state', { govde: lokasyon('L3'), cerez: b })).status, 200);
  // Değişmeyen durumun kısa yanıtı da hesabı söyler: yoklama öteki sekmedeki geçişi görür
  const v = await (await iste('/api/state', { cerez: b })).json();
  const kisa = await iste('/api/state', { cerez: b, 'x-bilinen': v.bilinen });
  assert.equal((await kisa.json()).ayni, true);
  assert.equal(kisa.headers.get('x-hesap'), B);
});

test('çıkış ve giriş eski sekmeden de yapılır; oturumsuz istek 401 kalır', async t => {
  const { iste, a, b, kim } = await kurum(t);
  const A = await kim(a);
  assert.equal((await iste('/api/state', { govde: lokasyon('L1'), 'x-hesap': A })).status, 401);
  assert.equal((await iste('/api/login', { govde: { email: 'admin@example.com', password: PAROLA }, cerez: b, 'x-hesap': A })).status, 200);
  assert.equal((await iste('/api/logout', { govde: {}, cerez: b, 'x-hesap': A })).status, 200);
});

test('istemci: uymayan hesapta uyarır, geciken yanıtı ne karşılaştırır ne kullanır', async t => {
  const { hesapKur, hesapNe, hesapliIstek } = await import('../lib/hesap.mjs');
  const eskiFetch = globalThis.fetch, eskiOlay = globalThis.dispatchEvent;
  let uyari = 0, giden, yanit, bekle = Promise.resolve();
  globalThis.fetch = async (url, init) => { giden = init.headers; await bekle; return new Response('{}', { headers: yanit ? { 'x-hesap': yanit } : {} }); };
  globalThis.dispatchEvent = e => { if (e.type === 'hesap-degisti') uyari++; return true; };
  t.after(() => { globalThis.fetch = eskiFetch; globalThis.dispatchEvent = eskiOlay; hesapKur(''); });

  yanit = 'A';
  const ilk = await hesapliIstek('/x');
  assert.deepEqual([giden['X-Hesap'], ilk.oturumdaki, ilk.degisti, uyari], [undefined, 'A', false, 0]);
  hesapKur('A');
  await hesapliIstek('/x', { headers: { 'x-puantaj': 'tumu' } });
  assert.deepEqual([giden, uyari], [{ 'x-puantaj': 'tumu', 'X-Hesap': 'A' }, 0]);
  yanit = 'B';
  assert.equal((await hesapliIstek('/x')).degisti, true);
  assert.equal(uyari, 1);
  assert.equal(hesapNe(), 'A', 'sekme yeni hesabı kendiliğinden benimsemez');
  yanit = ''; // başlığı göndermeyen eski sunucu
  assert.equal((await hesapliIstek('/x')).degisti, false);

  // A'nın isteği yoldayken bu sekmede çıkılıp B ile girildi: A'nın yanıtı B'nin ekranında uyarı çıkarmaz
  let birak; bekle = new Promise(r => { birak = r; }); yanit = 'A';
  const yolda = hesapliIstek('/x');
  hesapKur('B'); birak();
  const s = await yolda;
  assert.deepEqual([s.gec, s.degisti, uyari], [true, false, 1]);
});

// Denetimde tarayıcıda görüldü: öteki sekmede çıkılıp bu sekmede yeniden girilince ya da ilk hesaba dönülünce
// doğru hesapta "buradan işlem yapılamaz" yazısı kalıyordu.
test('ekran: uyarı oturum kapanınca ve hesap yeniden uyunca kalkar, uymayan yanıtta kalır', () => {
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  const load = ui.match(/async function load\(.*\n/)[0];
  assert.match(load, /status===401\)\{[^}]*setHesapDegisti\(false\)/);
  const sira = ['if(gec||degisti)return;', 'if(!r.ok)', '}setHesapDegisti(false);', 'if(v.ayni)return;'].map(x => load.indexOf(x));
  assert.ok(sira.every((x, i) => x >= 0 && (!i || x > sira[i - 1])), String(sira));
});
