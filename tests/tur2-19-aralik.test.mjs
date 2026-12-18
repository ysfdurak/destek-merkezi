// Tur 2 (19 Aralık 2026): her ekran, her göz, kötü niyet dahil. Bulunan yolların kalıcı korumaları.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, applyAction, seed, today } from '../lib/domain.mjs';
import { createApplication } from '../server/main.mjs';

const now = new Date('2026-12-15T10:00:00Z');
const state = () => seed('owner', 'demo@ornek.test', now);
const user = (s, id) => s.users.find(u => u.id === id);

test('takvimde olmayan gün (31 Şubat, 29 Şubat 2027) API ile de destek kaydına giremez', () => {
  const s = state(), top = user(s, 'u-top');
  const row = date => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], date, shiftId: 'A', hours: { p1: 4 }, realized: false, breakMinutes: 0, note: '' });
  for (const date of ['2027-02-29', '2027-02-31', '2027-04-31', '2026-13-45']) {
    assert.throws(() => applyAction(s, top, 'support', row(date), now), /takvimde olmayan/, date);
  }
  // Saat aralıklı (Access) kayıt da aynı kuraldan geçer
  const timed = { fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: '2027-02-30T08:00', end: '2027-02-30T12:00', realized: false, breakMinutes: 0, note: '' };
  assert.throws(() => applyAction(s, top, 'support', timed, now), /takvimde olmayan/);
  assert.throws(() => applyAction(s, top, 'support', { ...timed, start: '2027-01-05T25:00', end: '2027-01-05T26:00' }, now), /takvimde olmayan/);
  // Gerçek gün kabul edilir
  applyAction(s, top, 'support', row(addDays(today(now), 3)), now);
  assert.equal(s.supports.filter(r => r.status === 'pending').length >= 1, true);
});

test('dönem açma gerekçesi sınırsız uzunlukta saklanmaz', () => {
  const s = state();
  const w = { dateFrom: '2026-11-01', dateTo: '2026-11-02', validFrom: '2026-12-15T09:00', validUntil: '2026-12-16T09:00', scope: 'all', locationIds: [], deptIds: [], userIds: [] };
  assert.throws(() => applyAction(s, user(s, 'owner'), 'window', { ...w, reason: 'a'.repeat(20000) }, now), /1000 karakter/);
  applyAction(s, user(s, 'owner'), 'window', { ...w, reason: 'Ay sonu düzeltmesi' }, now);
});

test('arayüz: serbest metin alanları sunucunun sınırını gösterir (sessizce kesilmez), sürüm tek yerden', () => {
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  const form = readFileSync(new URL('../app/support-form.tsx', import.meta.url), 'utf8');
  const areas = [...(ui + form).matchAll(/<textarea[^>]*>/g)].map(m => m[0]);
  assert.ok(areas.length >= 4);
  for (const a of areas) assert.match(a, /maxLength=\{1000\}/, a.slice(0, 80));
  assert.doesNotMatch(ui, /V1\.\d/, 'alt bilgideki sürüm elle yazılmış');
  assert.match(ui, /SURUM/);
  // Yönetici ekranının adresi elle yazılınca diğer roller genel bakışa döner
  assert.match(ui, /actor\.role!=='admin'&&\['periods','definitions','settings'\]\.includes\(page\)\)go\('overview'\)/);
});

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

test('pasife alınan hesabın oturumu silinir: hesap yeniden açılınca eski çerez çalışmaz', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-t2-')), port = await freePort(), origin = 'http://127.0.0.1:' + port;
  const app = createApplication({ port, database: join(dir, 'app.sqlite'), yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const request = (path, body, session) => fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { ...(session ? { cookie: session } : {}), ...(body ? { origin, 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const setup = await request('/api/setup', { name: 'Yönetici', email: 'admin@example.com', password: 'Test-Parola-123456', demo: true });
  const admin = setup.headers.get('set-cookie').split(';')[0];
  const save = async value => {
    const v = await (await request('/api/state', undefined, admin)).json();
    return request('/api/state', { action: 'definition', revision: v.revision, payload: { kind: 'users', value } }, admin);
  };
  const top = { id: 'u-top', name: 'Sevgi Kara · Toplama', email: 'toplama@example.com', role: 'manager', deptIds: ['TOP'], orgUnitIds: [] };
  assert.equal((await save({ ...top, active: true, localPassword: 'Toplama-Parola-1234' })).status, 200);
  const login = await request('/api/login', { email: 'toplama@example.com', password: 'Toplama-Parola-1234' });
  const old = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/api/state', undefined, old)).status, 200);
  assert.equal((await save({ ...top, active: false })).status, 200);
  assert.equal((await request('/api/state', undefined, old)).status, 401);
  assert.equal((await save({ ...top, active: true })).status, 200);
  // Önceden burada 200 dönüyordu: eski oturum hesabın yeniden açılmasıyla canlanıyordu
  assert.equal((await request('/api/state', undefined, old)).status, 401);
});
