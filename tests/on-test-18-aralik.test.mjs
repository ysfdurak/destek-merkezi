// Kör test ön testi (18 Aralık 2026): sahada olamayacak işlem ve onay kuralının dolaylı yolla aşılması.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, applyAction, runRules, scoped, seed, today } from '../lib/domain.mjs';

const now = new Date('2026-12-15T10:00:00Z');
const day = addDays(today(now), -2);
const state = () => seed('owner', 'demo@ornek.test', now);
const user = (s, id) => s.users.find(u => u.id === id);
const admin = s => user(s, 'owner');
const support = (to, hours, extra = {}) => ({ fromDept: 'TOP', toDept: to, personIds: ['p1'], date: day, shiftId: 'A', hours: { p1: hours }, realized: true, breakMinutes: 0, note: '', ...extra });

test('bir kişiye bir günde 24 saatten fazla destek yazılamaz (aynı vardiyada üç bölüme 39 saat kabul ediliyordu)', () => {
  const s = state(), top = user(s, 'u-top');
  applyAction(s, top, 'support', support('SEV', 7.5), now);
  applyAction(s, top, 'support', support('MAL', 7.5), now);
  assert.throws(() => applyAction(s, top, 'support', support('STK', 24), now), /bir günde en çok 24 saat/);
  // Sınırın altı serbest: mesai ve aynı vardiyada bölünmüş destek engellenmez
  applyAction(s, top, 'support', support('STK', 9), now);
  // Düzenlemede kaydın kendi eski saati iki kez sayılmaz
  const r = s.supports.find(x => x.toDept === 'STK');
  applyAction(s, top, 'support', { ...support('STK', 8.5), id: r.id }, now);
  // Toplu giriş de aynı kuraldan geçer
  const t = state(), tt = user(t, 'u-top');
  assert.throws(() => applyAction(t, tt, 'supportBatch', { items: [support('SEV', 20), support('MAL', 20)] }, now), /24 saat/);
});

test('kaydı giren, kendi kaydındaki puantaj uyuşmazlığını inceleyip sistem onayının önünü açamaz', () => {
  const s = state();
  applyAction(s, admin(s), 'definition', { kind: 'users', value: { id: 'u-cift', name: 'Çift Yetkili', email: 'cift@ornek.test', role: 'manager', deptIds: ['TOP', 'SEV'], active: true } }, now);
  const cift = user(s, 'u-cift');
  s.attendance.push({ id: 'p1:' + day, personId: 'p1', date: day, status: 'absent', label: 'İzinli', start: null, end: null });
  applyAction(s, cift, 'support', support('SEV', 4), now);
  const r = s.supports[0];
  assert.throws(() => applyAction(s, cift, 'decision', { id: r.id, status: 'approved' }, now), /karar veremez/);
  assert.throws(() => applyAction(s, cift, 'resolve', { id: r.id, reason: 'Kendim inceledim' }, now), /inceleyemez/);
  // Süre dolunca uyuşmazlık açık kaldığı için sistem onayı bekletilir
  runRules(s, { id: null, name: 'Sistem' }, new Date(now.getTime() + 8 * 86400000));
  assert.equal(r.status, 'pending');
  // Karşı bölümün başka yetkilisi inceleyebilir
  applyAction(s, user(s, 'u-sev'), 'resolve', { id: r.id, reason: 'Vardiya amiriyle konuşuldu' }, now);
  assert.equal(r.issueResolved, true);
});

test('bölüm değiştiren kişi: desteğin günündeki bölüm geçerlidir', () => {
  const s = state();
  const p4 = s.people.find(p => p.id === 'p4');
  // Mal Kabul'den Stok Kontrol'e, bugünden geçerli
  applyAction(s, admin(s), 'definition', { kind: 'people', value: { ...p4, deptId: 'STK', deptFrom: today(now) } }, now);
  const row = (from, date) => ({ fromDept: from, toDept: 'TOP', personIds: ['p4'], date, shiftId: 'A', hours: { p4: 4 }, realized: true, breakMinutes: 0, note: '' });
  // Geçen günlerdeki desteği eski bölüm girer, yeni bölüm o günler için giremez
  applyAction(s, user(s, 'u-mal'), 'support', row('MAL', day), now);
  assert.throws(() => applyAction(s, user(s, 'u-stk'), 'support', row('STK', addDays(day, -1)), now), /bağlı bölümü/);
  // Bugünden sonrası yeni bölümündür
  assert.throws(() => applyAction(s, user(s, 'u-mal'), 'support', { ...row('MAL', addDays(today(now), 1)), realized: false }, now), /bağlı bölümü/);
  applyAction(s, user(s, 'u-stk'), 'support', { ...row('STK', addDays(today(now), 1)), realized: false }, now);
  // Eski bölümün yetkilisi kişiyi listesinde görür
  assert.ok(scoped(s, user(s, 'u-mal')).people.some(p => p.id === 'p4'));
});

test('pano ve rapor merkezi: klavyeyle yazılırken gelen 0002 ya da 9999 yılı sayfayı boşaltmaz', async () => {
  const { rangeProblem, dashboard } = await import('../lib/dashboard.mjs');
  const { buildReport } = await import('../lib/reports.mjs');
  const s = state();
  // Gün.ay yazılıp yıl "2026" diye yazılırken alan sırayla 0002, 0020, 0202 yılını verir; 9999 sonrası ISO dışına çıkar
  for (const [from, to] of [['0002-12-01', '2026-12-18'], ['0202-12-01', '2026-12-18'], ['2026-12-01', '9999-12-31'], ['', '2026-12-18'], ['2026-12-18', '2026-12-01'], ['2001-01-01', '2026-12-18']]) {
    assert.ok(rangeProblem(from, to), `${from} – ${to} kabul edilmemeli`);
  }
  assert.throws(() => dashboard(s, { from: '2026-12-01', to: '9999-12-31', deptIds: ['TOP'] }), /Invalid time value/, 'denetimsiz hesap gerçekten çöküyor');
  // Kabul edilen uç aralıklar hesaplanır
  for (const [from, to] of [['2090-01-02', '2099-12-31'], ['2000-01-01', '2000-01-01']]) {
    assert.equal(rangeProblem(from, to), '');
    dashboard(s, { from, to, deptIds: ['TOP'] });
    buildReport('ozet', s, { from, to, deptIds: [] });
  }
});
