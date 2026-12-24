// Yanlış tıkla verilen karar kısa sürede geri alınır (DST-07, 24 Aralık 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GERI_ALMA_DAKIKA, addDays, applyAction, canUndoDecision, counted, runRules, seed, today } from '../lib/domain.mjs';

const now = new Date('2026-12-15T10:00:00Z');
const dk = n => new Date(now.getTime() + n * 60000);
const user = (s, id) => s.users.find(u => u.id === id);
const destek = (ek = {}) => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], date: addDays(today(now), -2), shiftId: 'A', hours: { p1: 4 }, realized: true, breakMinutes: 0, note: '', ...ek });
function kur(ek) {
  const s = seed('owner', 'demo@ornek.test', now);
  applyAction(s, user(s, 'u-top'), 'support', destek(ek), now);
  return { s, r: s.supports[0], sev: user(s, 'u-sev'), top: user(s, 'u-top') };
}

test('kararı veren onayı geri alır: kayıt yeniden bekler, sayılmaz, geçmişe yazılır; sonra reddedebilir', () => {
  const { s, r, sev } = kur();
  applyAction(s, sev, 'decision', { id: r.id, status: 'approved' }, now);
  assert.ok(counted(s, r));
  assert.ok(canUndoDecision(s, sev, r, dk(9)));
  applyAction(s, sev, 'undoDecision', { id: r.id }, dk(9));
  assert.equal(r.status, 'pending');
  assert.ok(!counted(s, r));
  assert.equal(r.decidedById, null);
  assert.deepEqual([s.events[0].action, s.events[0].detail, s.events[0].userId], ['Karar geri alındı', r.code + ' · önceki durum: approved', 'u-sev']);
  applyAction(s, sev, 'decision', { id: r.id, status: 'rejected', reason: 'Bu gün destek gelmedi' }, dk(9));
  assert.equal(r.status, 'rejected');
});

test('başkası, veren bölüm, rapor izleyicisi, yönetici ve süresi geçen geri alamaz; yetkisini yitiren de', () => {
  const { s, r, sev, top } = kur();
  applyAction(s, sev, 'decision', { id: r.id, status: 'approved' }, now);
  for (const u of [top, user(s, 'owner'), user(s, 'u-read'), user(s, 'u-mal')]) {
    assert.ok(!canUndoDecision(s, u, r, dk(1)), u.id);
    assert.throws(() => applyAction(s, u, 'undoDecision', { id: r.id }, dk(1)), /yalnız veren kişi/, u.id);
  }
  assert.throws(() => applyAction(s, { ...sev, deptIds: ['TOP'] }, 'undoDecision', { id: r.id }, dk(1)), /yalnız veren kişi/);
  assert.throws(() => applyAction(s, sev, 'undoDecision', { id: r.id }, dk(GERI_ALMA_DAKIKA + 1)), /10 dakika/);
  assert.equal(r.status, 'approved');
  const { s: t, r: b, sev: v } = kur();
  assert.throws(() => applyAction(t, v, 'undoDecision', { id: b.id }, now), /Geri alınacak/);
});

test('sistem onayı geri alınamaz; onay süresi dolmuş kayıt beklemeye dönüp kendiliğinden onaylanmaz', () => {
  const { s, r, sev } = kur();
  const sekiz = new Date(now.getTime() + 8 * 86400000);
  runRules(s, sev, sekiz);
  assert.equal(r.source, 'auto');
  assert.throws(() => applyAction(s, sev, 'undoDecision', { id: r.id }, sekiz), /yalnız veren kişi/);
  const { s: t, r: b, sev: v } = kur();
  const son = new Date(new Date(b.submittedAt).getTime() + t.settings.days * 86400000);
  applyAction(t, v, 'decision', { id: b.id, status: 'rejected', reason: 'Bu gün destek gelmedi' }, new Date(son - 60000));
  assert.throws(() => applyAction(t, v, 'undoDecision', { id: b.id }, new Date(+son + 60000)), /sistem onu hemen onaylar/);
  assert.equal(b.status, 'rejected');
});

test('ret geri alınırken kural aşılmaz: yeri dolan kayıt yeniden etkinleşmez', () => {
  const { s, r, sev, top } = kur();
  applyAction(s, sev, 'decision', { id: r.id, status: 'rejected', reason: 'Bu gün destek gelmedi' }, now);
  applyAction(s, top, 'support', destek({ hours: { p1: 3 } }), dk(1));
  assert.throws(() => applyAction(s, sev, 'undoDecision', { id: r.id }, dk(2)), /zaten girilmiş/);
  // Sayıyla talepte yeri başkası doldurduysa
  const { s: t, sev: v, top: tt } = kur(), yarin = addDays(today(now), 1);
  applyAction(t, v, 'request', { toDept: 'SEV', date: yarin, shiftId: 'A', count: 1, fromDepts: [], note: '' }, now);
  const talep = t.requests[0], gonder = id => applyAction(t, tt, 'support', destek({ personIds: [id], hours: { [id]: 4 }, date: yarin, realized: false, requestId: talep.id }), now);
  gonder('p1');
  const ilk = t.supports[0];
  applyAction(t, user(t, 'owner'), 'decision', { id: ilk.id, status: 'rejected', reason: 'Bu gün destek gelmedi' }, now);
  gonder('p2');
  assert.throws(() => applyAction(t, user(t, 'owner'), 'undoDecision', { id: ilk.id }, dk(1)), /karşılandı/);
  assert.equal(ilk.status, 'rejected');
});
