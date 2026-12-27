// Kurumun saat dilimi (DESTEK_SAAT_DILIMI, 27 Aralık 2026): gün sınırı, haftalık kapanış saati, form saati ve e-posta kurumundur.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { entryFloor, instant, isNightWork, netHours, today } from '../lib/domain.mjs';
import { saatDilimiKur } from '../lib/saat-dilimi.mjs';
import { configFromEnv, createApplication } from '../server/main.mjs';

afterEach(() => saatDilimiKur(''));
test('gün ve form saati kurumundur', () => {
  const an = new Date('2027-01-01T04:30:00Z');
  assert.equal(today(an), '2027-01-01');
  saatDilimiKur('America/New_York');
  assert.equal(today(an), '2026-12-31');
  assert.equal(instant('2026-12-31T08:00').toISOString(), '2026-12-31T13:00:00.000Z');
  assert.equal(instant('2026-07-01T08:00').toISOString(), '2026-07-01T12:00:00.000Z');
});
test('haftalık kapanış kurumun saatinde işler', () => {
  const s = { settings: { weeklyClose: true, weeklyCloseDay: 1, weeklyCloseHour: 12, entryBackDays: 60 } };
  const pzt = new Date('2027-01-11T15:00:00Z'); // Türkiye 18:00, New York 10:00
  assert.equal(entryFloor(s, pzt), '2027-01-11');
  saatDilimiKur('America/New_York');
  assert.equal(entryFloor(s, pzt), '2027-01-04', 'saat 12 olmadan önceki hafta açık');
});
test('saatin değiştiği gece: gece çalışması duvar saatiyle, süre gerçek saatle', () => {
  saatDilimiKur('Europe/London'); // 28 Mart 2027 01:00 → 02:00
  assert.equal(isNightWork('2027-03-27T23:00', '2027-03-28T07:00'), true);
  assert.equal(netHours({ start: '2027-03-27T23:00', end: '2027-03-28T07:00', breakMinutes: 0 }), 7);
});
test('tanınmayan ad sunucuyu açık iletiyle durdurur', () => {
  assert.throws(() => createApplication({ ...configFromEnv({ DESTEK_BASE_URL: 'https://d.example', DESTEK_SAAT_DILIMI: 'Londra' }) }), /Saat dilimi tanınmadı: Londra/);
});
