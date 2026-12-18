// Ön test kararları (kullanıcı, 18 Aralık 2026): ayrılış tarihi, izinli etiketi, demoda "X olarak" işlem,
// vardiya toplamı ve saatli/vardiyalı kayıt çakışması uyarısı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { actorName, addDays, afterLeave, applyAction, attendanceNote, availableOn, runRules, seed, today, warnings } from '../lib/domain.mjs';
import { createApplication } from '../server/main.mjs';

const now = new Date('2026-12-15T10:00:00Z');
const day = addDays(today(now), -2);
const state = () => seed('owner', 'demo@ornek.test', now);
const user = (s, id) => s.users.find(u => u.id === id);
const admin = s => user(s, 'owner');
const person = (s, id) => s.people.find(p => p.id === id);
const row = (date, extra = {}) => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], date, shiftId: 'A', hours: { p1: 4 }, realized: date <= day, breakMinutes: 0, note: '', ...extra });
const leave = (s, id, leaveDate, active = true) => applyAction(s, admin(s), 'definition', { kind: 'people', value: { ...person(s, id), leaveDate, active } }, now);

test('ayrılış tarihi: sonraki günlere destek girilmez, önceki günler (pasife alınsa da) girilebilir', () => {
  const s = state(), top = user(s, 'u-top');
  leave(s, 'p1', addDays(day, 1), false);
  applyAction(s, top, 'support', row(day), now);                      // ayrılmadan önceki gün: pasif olsa da girilir
  assert.throws(() => applyAction(s, top, 'support', row(addDays(day, 3), { realized: false }), now), /tarihinde ayrıldı; sonraki günlere/);
  assert.equal(availableOn(person(s, 'p1'), addDays(day, 1)), true);   // ayrılış günü dahil
  assert.equal(availableOn(person(s, 'p1'), addDays(day, 2)), false);
  // Ayrılış tarihi olmayan pasif kişi eskisi gibi hiç seçilemez
  leave(s, 'p2', undefined, false);
  assert.throws(() => applyAction(s, top, 'support', row(day, { personIds: ['p2'], hours: { p2: 4 } }), now), /aktifliği uygun değil/);
  assert.throws(() => leave(s, 'p3', '2026-13-40'), /Ayrılış tarihi geçersiz/);
});

test('ayrılış tarihinden sonraki bekleyen kayıt listelenir, onayda uyarı çıkar, sistem onayı vermez', () => {
  const s = state(), top = user(s, 'u-top'), future = addDays(today(now), 3);
  applyAction(s, top, 'support', row(future, { realized: false }), now);
  const r = s.supports[0];
  leave(s, 'p1', addDays(today(now), 1));
  assert.deepEqual(afterLeave(s, person(s, 'p1')).map(x => x.code), [r.code]);
  assert.match(s.events[0].detail, new RegExp('ayrılıştan sonraki kayıtlar: ' + r.code));
  assert.match(s.events[0].detail, /ayrılış: — → /);
  assert.ok(warnings(s, r).some(w => w.code === 'left'));
  // Süre dolsa da sistem onaylamaz; kayıt bekleyen kalır ve onay kutusunda uyarıyla durur
  runRules(s, { id: null, name: 'Sistem' }, new Date(now.getTime() + 8 * 86400000));
  assert.equal(r.status, 'pending');
  // Elle onay engellenmez (uyarı bilgidir)
  applyAction(s, user(s, 'u-sev'), 'decision', { id: r.id, status: 'approved' }, now);
  assert.equal(r.status, 'approved');
  // Ayrılış tarihi olmayan kişinin süresi dolan kaydı eskisi gibi sistem onayı alır
  const t = state();
  applyAction(t, user(t, 'u-top'), 'support', row(future, { realized: false }), now);
  runRules(t, { id: null, name: 'Sistem' }, new Date(now.getTime() + 8 * 86400000));
  assert.equal(t.supports[0].status, 'approved');
});

test('izinli etiketi puantaja göre; puantaj yoksa "henüz girilmedi" denir, "izinli değil" denmez', () => {
  const s = state(), date = today(now);
  assert.equal(attendanceNote(s, 'p2', date)?.text, 'İzinli (puantaja göre)');   // örnek veride bugünkü yıllık izin
  assert.equal(attendanceNote(s, 'p1', date)?.text, 'Puantaj henüz girilmedi');
  s.attendance.push({ id: 'p1:' + day, personId: 'p1', date: day, status: 'present', hours: 7.5 });
  assert.equal(attendanceNote(s, 'p1', day), null);
  // Bilgi amaçlı: izinli kişiye destek girişi engellenmez (varsayılan ayar)
  applyAction(s, user(s, 'u-top'), 'support', { ...row(date, { toDept: 'MAL', personIds: ['p2'], hours: { p2: 4 } }), realized: false }, now);
});

test('vardiya süresi + mesai payı aşılınca formda ve onayda uyarı; saatli kayıtla vardiya kaydı çakışması da uyarı', () => {
  const s = state(), top = user(s, 'u-top');
  applyAction(s, top, 'support', row(day, { hours: { p1: 7.5 } }), now);
  applyAction(s, top, 'support', row(day, { toDept: 'MAL', hours: { p1: 3 } }), now);   // 10,5 = 7,5 + 3: sınırda, uyarı yok
  assert.ok(!warnings(s, s.supports[0]).some(w => w.code === 'shiftTotal'));
  const r = s.supports[0];
  applyAction(s, top, 'support', { ...row(day, { toDept: 'MAL', hours: { p1: 7.5 } }), id: r.id }, now);   // 15 saat: engel yok, uyarı var
  const w = warnings(s, s.supports.find(x => x.id === r.id));
  assert.ok(w.some(x => x.code === 'shiftTotal' && /A vardiyasında toplam 15:00 saat/.test(x.message)), JSON.stringify(w));
  // Mesai payı ayarı: 8 saate çıkınca 15 saat uyarı vermez
  applyAction(s, admin(s), 'settings', { ...s.settings, shiftOvertimeHours: 8 }, now);
  assert.ok(!warnings(s, s.supports.find(x => x.id === r.id)).some(x => x.code === 'shiftTotal'));
  assert.throws(() => applyAction(s, admin(s), 'settings', { ...s.settings, shiftOvertimeHours: -1 }, now), /mesai payı/);
  // Access'ten gelen saatli kayıt (vardiyasız) başka bölüme, vardiya penceresi içinde: kabul edilir, uyarı verilir
  const t = state(), tt = user(t, 'u-top');
  applyAction(t, tt, 'support', row(day, { hours: { p1: 7.5 } }), now);
  applyAction(t, tt, 'support', { fromDept: 'TOP', toDept: 'STK', personIds: ['p1'], start: day + 'T09:00', end: day + 'T11:00', breakMinutes: 0, realized: true, note: '' }, now);
  const timed = t.supports[0], shift = t.supports[1];
  assert.ok(warnings(t, timed).some(x => x.code === 'overlap' && x.message.includes(shift.code)));
  assert.ok(warnings(t, shift).some(x => x.code === 'overlap' && x.message.includes(timed.code)));
});

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

test('demoda başka kullanıcı seçilerek yapılan işlem geçmişe "Demo Yönetici (Derya olarak)" yazılır', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-k18-')), port = await freePort(), origin = 'http://127.0.0.1:' + port;
  const app = createApplication({ port, database: join(dir, 'app.sqlite'), yedek: { acik: false } }, { send: { mode: 'test', testRecipient: 't@example.com', send: async () => {} } });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const request = (path, body, session, extra = {}) => fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { ...extra, ...(session ? { cookie: session } : {}), ...(body ? { origin, 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const setup = await request('/api/setup', { name: 'Demo Yönetici', email: 'admin@example.com', password: 'Test-Parola-123456', demo: true });
  const owner = setup.headers.get('set-cookie').split(';')[0], as = { 'x-demo-user': 'u-mal' };
  const view = await (await request('/api/state', undefined, owner, as)).json();
  assert.equal(view.actor.id, 'u-mal');
  // DST-0007: Mal Kabul → Sevkiyat. Sevkiyat olarak onay, Derya olarak geri çekme denenir
  const res = await request('/api/state', { action: 'cancel', payload: { id: 'r6', kind: 'withdraw', reason: '' }, revision: view.revision }, owner, as);
  assert.equal(res.status, 200, await res.clone().text());
  const after = (await (await request('/api/state', undefined, owner)).json()).state;
  const derya = after.users.find(u => u.id === 'u-mal').name.split(' · ')[0], as_ = `Demo Yönetici (${derya} olarak)`;
  const event = after.events.find(e => e.action === 'Destek geri çekildi' && e.detail.startsWith('DST-0007'));
  assert.equal(event.user, as_);
  assert.equal(after.supports.find(r => r.id === 'r6').cancelledBy, as_);
  // Kendi kimliğiyle yapılan işlem eskisi gibi yalnız adıyla yazılır
  const own = await request('/api/state', { action: 'rules', payload: {}, revision: (await (await request('/api/state', undefined, owner)).json()).revision }, owner);
  assert.equal(own.status, 200);
  assert.equal((await (await request('/api/state', undefined, owner)).json()).state.events.find(e => e.action === 'Kurallar çalıştırıldı').user, 'Demo Yönetici');
  // İngilizce açılmış demo alanında ek İngilizce
  assert.equal(actorName({ name: 'Derya · Goods Receipt', asBy: 'Demo Admin', asEn: true }), 'Demo Admin (as Derya)');
});
