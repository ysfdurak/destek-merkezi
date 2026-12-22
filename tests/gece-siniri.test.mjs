// Gece çalışmasında 7,5 saat uyarısı (İş Kanunu md. 69). 22 Aralık 2026: uygulama 11 saat, mola ve dinlenme sınırlarını
// denetliyordu ama gece vardiyasına 3 saat mesai eklenince hiçbir uyarı çıkmıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, laborWarnings, isNightWork, shiftTimes } from '../lib/domain.mjs';

const kur = () => { const s = seed('u', 'u@example.test', new Date('2026-11-04T09:00:00Z')); s.supports = []; s.attendance = []; return s; };
const kayit = (s, shiftId, saat) => { const t = shiftTimes(s.shifts.find(x => x.id === shiftId), '2026-11-04'); return { id: 'x', personIds: [s.people[0].id], start: t.start, end: t.end, breakMinutes: t.breakMinutes, shiftId, status: 'approved', hours: { [s.people[0].id]: saat } }; };

test('gece sayılan aralık: yarısından çoğu 20.00–06.00', () => {
  assert.equal(isNightWork('2026-11-04T23:30', '2026-11-05T08:00'), true);
  assert.equal(isNightWork('2026-11-04T00:00', '2026-11-04T08:00'), true);
  assert.equal(isNightWork('2026-11-04T15:30', '2026-11-05T00:00'), false); // 4 saat gece / 8,5
  assert.equal(isNightWork('2026-11-04T16:00', '2026-11-05T00:00'), false); // tam yarısı: "yarısından çok" değil
  assert.equal(isNightWork('2026-11-04T07:00', '2026-11-04T15:30'), false);
  assert.equal(isNightWork('2026-11-04T02:00', '2026-11-04T10:00'), false); // tam yarısı
});

test('gece vardiyasında 7,5 saati aşan çalışma uyarı verir; gündüz ve akşam vardiyasında vermez', () => {
  const s = kur(), kod = (v, h) => laborWarnings(s, kayit(s, v, h)).map(x => x.code);
  assert.deepEqual(kod('C', 7.5), []);
  assert.deepEqual(kod('C', 9.5), ['night']);
  assert.deepEqual(kod('C', 12), ['day11'], '11 saat aşılınca tek uyarı yeter');
  assert.deepEqual(kod('A', 9.5), []);
  assert.deepEqual(kod('B', 9.5), []);
  assert.match(laborWarnings(s, kayit(s, 'C', 9.5))[0].message, /Gece çalışması 9:30 saat; 7,5 saat/);
});
