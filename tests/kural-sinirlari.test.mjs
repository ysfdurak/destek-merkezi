// Kuralların tam sınırı (31 Aralık 2026, bozma testi: tests/bozma.json). Bu kurallar kodda bozulunca bütün takım yeşil
// kalıyordu. Süreler sabitten okunmaz, elle yazılır: sabit değişirse test de fark etsin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, attendanceIndex, counted, entryFloor, laborWarnings, overtimeIndex, requiredBreak, runRules, seed, shiftTimes, writable } from '../lib/domain.mjs';

const now = new Date('2026-12-16T09:00:00Z'); // Çarşamba 12:00 (Türkiye)
const GUN = 864e5;
function alan(ayar = {}) {
  const s = seed('owner', 'owner@ornek.test', now);
  Object.assign(s, { supports: [], attendance: [], events: [], notifications: [], requests: [] });
  Object.assign(s.settings, { attendanceCheck: false, ...ayar });
  const kim = id => s.users.find(x => x.id === id);
  return { s, admin: s.users[0], top: kim('u-top'), sev: kim('u-sev') };
}
const destek = (ek = {}) => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], shiftId: 'A', date: '2026-12-15', realized: true, hours: { p1: 4 }, ...ek });
const kayit = (s, kod, ek = {}) => {
  const r = { id: kod, code: kod, fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], ...shiftTimes(s.shifts[0], '2026-12-15'), shiftId: 'A', hours: { p1: 4 }, realized: true,
    status: 'pending', createdBy: 'u-top', submittedBy: 'u-top', submittedAt: now.toISOString(), createdAt: now.toISOString() + kod, note: '', history: [], issueHistory: [], ...ek };
  s.supports.push(r);
  return r;
};

test('rapor izleyicisi kayıt giremez, bölümü onun kapsamında olsa da', () => {
  const izleyen = { id: 'u-iz', name: 'İzleyen', role: 'auditor', deptIds: ['TOP', 'SEV'], active: true };
  assert.equal(writable(izleyen, 'TOP'), false);
  assert.throws(() => applyAction(alan().s, izleyen, 'support', destek(), now), /yetkiniz yok/);
});

test('onay süresi tam dolduğu anda sistem onaylar, bir saniye önce onaylamaz', () => {
  const dene = fark => {
    const { s } = alan();
    const r = kayit(s, 'DST-1', { submittedAt: new Date(now - 7 * GUN + fark).toISOString() });
    runRules(s, { id: null, name: 'Sistem' }, now);
    return r.status;
  };
  assert.equal(dene(0), 'approved');
  assert.equal(dene(1000), 'pending');
});

test('son gün hatırlatması kaydı giren yetkiliye gitmez', () => {
  const { s, sev } = alan();
  // iki bölümün yetkilisi kendi girdiği kaydı onaylayamaz; hatırlatma öteki yetkiliyedir
  s.users.push({ id: 'u-iki', name: 'İki Bölüm', email: 'iki@ornek.test', role: 'manager', deptIds: ['TOP', 'SEV'], orgUnitIds: [], active: true });
  kayit(s, 'DST-1', { createdBy: 'u-iki', submittedBy: 'u-iki', submittedAt: new Date(now - 6.5 * GUN).toISOString() });
  runRules(s, { id: null, name: 'Sistem' }, now);
  assert.deepEqual(s.notifications.map(n => n.recipients), [[sev.email]]);
});

test('kişi ayrıldığı gün destek verebilir, ertesi gün veremez', () => {
  const dene = leaveDate => { const { s, top } = alan(); s.people.find(p => p.id === 'p1').leaveDate = leaveDate; applyAction(s, top, 'support', destek(), now); return s.supports.length; };
  assert.equal(dene('2026-12-15'), 1);
  assert.throws(() => dene('2026-12-14'), /ayrıldı/);
});

test('işe girdiği gün destek yazılır, bir gün öncesine yazılmaz', () => {
  const dene = startDate => { const { s, top } = alan(); s.people.find(p => p.id === 'p1').startDate = startDate; applyAction(s, top, 'support', destek(), now); return s.supports.length; };
  assert.equal(dene('2026-12-15'), 1);
  assert.throws(() => dene('2026-12-16'), /uygun değil/);
});

test('günün mesaisi iki kayda bölünür, iki kez yazılmaz', () => {
  const { s } = alan();
  kayit(s, 'DST-1', { hours: { p1: 8 } });                       // 7,5 saat normal, 0,5 mesai
  kayit(s, 'DST-2', { toDept: 'MAL', hours: { p1: 2 } });        // hepsi mesai: 2, toplam 2,5
  const i = overtimeIndex(s);
  assert.deepEqual([i.get('DST-1:p1'), i.get('DST-2:p1')], [0.5, 2]);
});

test('ayar açıkken çözülmemiş uyuşmazlık sayıma girmez, incelenince girer', () => {
  const { s } = alan({ attendanceCheck: true, excludeIssues: true });
  const r = kayit(s, 'DST-1', { status: 'approved' });
  s.attendance.push({ id: 'p1:2026-12-15', personId: 'p1', date: '2026-12-15', status: 'absent' });
  assert.equal(counted(s, r, attendanceIndex(s)), false);
  r.issueResolved = true;
  assert.equal(counted(s, r, attendanceIndex(s)), true);
});

test('hafta tam kapanış saatinde kapanır', () => {
  const { s } = alan({ weeklyClose: true, weeklyCloseDay: 1, weeklyCloseHour: 12, entryBackDays: 30 });
  assert.equal(entryFloor(s, new Date('2026-12-14T08:59:00Z')), '2026-12-07', 'pazartesi 11:59: geçen hafta açık');
  assert.equal(entryFloor(s, new Date('2026-12-14T09:00:00Z')), '2026-12-14', 'pazartesi 12:00: geçen hafta kapandı');
});

test('dönem penceresi yalnız açılan kişiye ve kapatılana kadar geçerlidir', () => {
  const eski = destek({ date: '2026-12-01' });
  const dene = ek => {
    const { s, top } = alan();
    s.windows = [{ id: 'w', closed: false, scope: 'all', dateFrom: '2026-12-01', dateTo: '2026-12-02', validFrom: '2026-12-16T08:00', validUntil: '2026-12-16T18:00', ...ek }];
    applyAction(s, top, 'support', eski, now);
    return s.supports.length;
  };
  assert.equal(dene({}), 1);
  assert.equal(dene({ userIds: ['u-top'] }), 1);
  assert.throws(() => dene({ userIds: ['u-mal'] }), /giriş kapalı|dönem/i);
  assert.throws(() => dene({ closed: true }), /giriş kapalı|dönem/i);
});

test('dönemi kapanan kayıt, tarihi açık güne çekilerek değiştirilemez', () => {
  const { s, top } = alan();
  kayit(s, 'DST-1', { ...shiftTimes(s.shifts[0], '2026-12-01') });
  assert.throws(() => applyAction(s, top, 'support', destek({ id: 'DST-1' }), now), /Mevcut kaydın dönemi kapalı/);
});

test('günde tam 11 saat uyarı vermez, 11 saat 1 dakika verir', () => {
  const uyari = saat => { const { s } = alan(); return laborWarnings(s, kayit(s, 'DST-1', { hours: { p1: saat } })).some(x => x.code === 'day11'); };
  assert.equal(uyari(11), false);
  assert.equal(uyari(11 + 1 / 60), true);
});

test('en az mola: 4 saate kadar 15, 7,5 saate kadar 30, üstü 60 dakika', () => {
  assert.deepEqual([4, 4.01, 7.5, 7.51].map(requiredBreak), [15, 30, 30, 60]);
});

test('yönetici kendi yetkisini düşüremez, hesabını pasife alamaz', () => {
  const { s, admin } = alan();
  const degis = ek => applyAction(s, admin, 'definition', { kind: 'users', value: { ...admin, ...ek } }, now);
  assert.throws(() => degis({ role: 'manager' }), /Kendi yönetici yetkinizi/);
  assert.throws(() => degis({ active: false }), /Kendi yönetici yetkinizi/);
});

test('gönderim yapılmış talebin günü ve bölümü değişmez, sayısı artabilir', () => {
  const { s, top, sev } = alan();
  const talep = { toDept: 'SEV', date: '2026-12-17', shiftId: 'A', count: 1 };
  applyAction(s, sev, 'request', talep, now);
  const id = s.requests[0].id;
  applyAction(s, top, 'support', destek({ date: '2026-12-17', realized: false, requestId: id }), now);
  const degis = ek => applyAction(s, sev, 'request', { ...talep, id, ...ek }, now);
  assert.throws(() => degis({ date: '2026-12-18' }), /değiştirilemez/);
  assert.throws(() => degis({ shiftId: 'B' }), /değiştirilemez/);
  degis({ count: 2 });
  assert.equal(s.requests[0].count, 2);
});
