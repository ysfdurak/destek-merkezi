// 15 Aralık 2026 ürün kararları (çok gözlü tarama soruları): her kural bir testle korunur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction, seed, scoped, laborWarnings, keepsApproval, workedHours, issues, addDays } from '../lib/domain.mjs';

const now = new Date('2026-11-04T18:00:00Z'); // 21:00 TSİ
function setup() {
  const s = seed('owner', 'demo@ornek.test', now);
  s.supports = []; s.attendance = [];
  const by = id => s.users.find(u => u.id === id);
  return { s, admin: by('owner'), top: by('u-top'), sev: by('u-sev'), mal: by('u-mal'), reader: by('u-read') };
}
const base = (p = {}) => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: '2026-11-04T08:00', end: '2026-11-04T12:00', breakMinutes: 15, realized: true, note: '', ...p });

test('M12 aynı gün sabah ve öğleden sonra destek girilir; saatleri çakışan girilmez', () => {
  const { s, top } = setup();
  applyAction(s, top, 'support', base(), now);
  applyAction(s, top, 'support', base({ start: '2026-11-04T12:00', end: '2026-11-04T15:00', breakMinutes: 0 }), now);
  assert.equal(s.supports.length, 2);
  assert.throws(() => applyAction(s, top, 'support', base({ start: '2026-11-04T11:30', end: '2026-11-04T12:30', breakMinutes: 0 }), now), /Kadir Özer için aynı saatlerde/);
});

test('onaylı planlanan destek aynı saatlerle gerçekleşince onayı korunur; saat değişirse yeniden onaya gider', () => {
  const run = patch => {
    const { s, top, sev } = setup();
    applyAction(s, top, 'support', base({ start: '2026-11-05T08:00', end: '2026-11-05T12:00', realized: false }), now);
    const id = s.supports[0].id;
    applyAction(s, sev, 'decision', { id, status: 'approved' }, now);
    const old = structuredClone(s.supports[0]);
    const form = { ...old, realized: true, note: 'Tamamlandı', ...patch };
    applyAction(s, top, 'support', form, new Date('2026-11-05T15:00:00Z'));
    return { old, r: s.supports[0], keep: keepsApproval(old, form), event: s.events[0] };
  };
  const same = run({});
  assert.ok(same.keep);
  assert.deepEqual([same.r.status, same.r.realized, same.r.decidedBy, same.r.decidedAt], ['approved', true, same.old.decidedBy, same.old.decidedAt]);
  assert.match(same.event.action, /onay korundu/);
  assert.equal(same.r.history.length, 1);
  for (const patch of [{ end: '2026-11-05T13:00' }, { personIds: ['p2'] }, { toDept: 'MAL' }, { breakMinutes: 0 }]) assert.equal(run(patch).r.status, 'pending', JSON.stringify(patch));
});

test('M10/M20/M66 çalışma süresi sınırları yalnız uyarır, kaydı engellemez', () => {
  const { s, top } = setup();
  const codes = r => laborWarnings(s, r).map(x => x.code);
  assert.deepEqual(codes(base()), []);
  assert.deepEqual(codes(base({ start: '2026-11-04T06:00', end: '2026-11-04T20:00', breakMinutes: 60 })), ['day11']);
  assert.deepEqual(codes(base({ start: '2026-11-04T08:00', end: '2026-11-04T14:00', breakMinutes: 15 })), ['break']);
  // Gece vardiyasından 7,5 saat sonra
  applyAction(s, top, 'support', base({ start: '2026-11-02T23:30', end: '2026-11-03T08:00', breakMinutes: 60 }), now);
  const next = base({ start: '2026-11-03T15:30', end: '2026-11-03T18:00', breakMinutes: 0 });
  assert.deepEqual(codes(next), ['rest']);
  assert.match(laborWarnings(s, next)[0].message, /7:30 saat dinlenme/);
  applyAction(s, top, 'support', next, now);
  assert.equal(s.supports.length, 2);
  // Aynı gündeki parçalar tek iş günüdür; aralarındaki boşluk dinlenme sayılmaz
  assert.deepEqual(codes(base({ start: '2026-11-03T19:00', end: '2026-11-03T20:00', breakMinutes: 0 })).filter(c => c !== 'rest'), []);
});

test('M32 puantaj gizliliği: yalnız kendi bölümü, izin/rapor kodu yok; uyumsuzluk kontrolü sürer', () => {
  const { s, admin, top, mal, sev, reader } = setup();
  applyAction(s, top, 'support', base(), now);
  const row = (code, date, status, label) => ({ code, date, status, label });
  applyAction(s, admin, 'import', { kind: 'attendance', rows: [row('1001', '2026-11-04', 'absent', 'R'), row('1001', '2026-11-03', 'absent', 'R'), row('1003', '2026-11-04', 'absent', 'Yİ'), row('1004', '2026-11-04', 'present', 'Geldi')] }, now);
  assert.equal(scoped(s, admin).attendance.length, 4);
  assert.equal(scoped(s, admin).attendance[0].label, 'R');
  const forTop = scoped(s, top), forSev = scoped(s, sev), forMal = scoped(s, mal), forReader = scoped(s, reader);
  assert.deepEqual(forTop.attendance.map(a => a.id), ['p1:2026-11-04', 'p1:2026-11-03']);
  // Sevkiyat: kendi personeli + gelen desteğin yalnız destek günü, o da ekranda listelenmez
  assert.deepEqual(forSev.attendance.map(a => [a.id, !!a.limited]), [['p1:2026-11-04', true], ['p3:2026-11-04', false]]);
  assert.deepEqual(forMal.attendance.map(a => a.id), ['p4:2026-11-04']);
  assert.ok(forReader.attendance.every(a => a.limited));
  for (const v of [forTop, forSev, forMal, forReader]) assert.doesNotMatch(JSON.stringify(v.attendance.filter(a => a.status === 'absent')), /"label":"/);
  const found = issues(forSev, forSev.supports[0], null, now);
  assert.equal(found[0].code, 'absent');
  assert.doesNotMatch(found[0].message, /\(R\)/);
});

test('M49 saatler varsa süre saatlerden hesaplanır; dosyadaki süre saklanır, büyük fark bildirilir', () => {
  assert.equal(workedHours('2026-11-04T07:30', '2026-11-04T18:30'), 10);
  assert.equal(workedHours('2026-11-04T07:00', '2026-11-04T15:30', { mealMinutes: 30, teaMinutes: 30 }), 7.5);
  const { s, admin } = setup();
  const row = (code, hours) => ({ code, date: '2026-11-04', status: 'present', start: '2026-11-04T07:30', end: '2026-11-04T18:30', hours });
  applyAction(s, admin, 'import', { kind: 'attendance', rows: [row('1001', 10), row('1002', 5), { code: '1003', date: '2026-11-04', status: 'present', hours: 3.5 }] }, now);
  assert.deepEqual(s.attendance.map(a => [a.hours, a.fileHours]), [[10, 10], [10, 5], [3.5, undefined]]);
  assert.match(s.events[0].detail, /1 satırda süre farkı/);
});

test('M11 en çok 1 yıl ileri; M59 ret gerekçesi en az 10 karakter', () => {
  const { s, top, sev } = setup();
  const on = d => base({ start: d + 'T08:00', end: d + 'T10:00', breakMinutes: 0, realized: false });
  assert.throws(() => applyAction(s, top, 'support', on(addDays('2026-11-04', 366)), now), /1 yıl/);
  applyAction(s, top, 'support', on(addDays('2026-11-04', 365)), now);
  const id = s.supports[0].id;
  assert.throws(() => applyAction(s, sev, 'decision', { id, status: 'rejected', reason: 'olmaz     ' }, now), /en az 10 karakter/);
  applyAction(s, sev, 'decision', { id, status: 'rejected', reason: 'İhtiyaç kalmadı' }, now);
});

test('İngilizce derlemede Türkçe dosya başlıkları tanınmaya devam eder', async () => {
  const { donustur } = await import('../ceviri/donustur.mjs');
  const code = readFileSync(new URL('../lib/import.mjs', import.meta.url), 'utf8');
  const out = donustur(code, new Map([['gün', 'days'], ['başlangıç', 'start'], ['bitiş', 'end'], ['saat', 'hours'], ['Bitiş', 'End']]), './x.mjs') ?? code;
  for (const word of ['gün', 'başlangıç', 'bitiş', 'saat']) assert.ok(!out.includes(`__t("${word}")`), word);
  assert.ok(out.includes('__t("Bitiş")'), 'etiketler çevrilir');
});
