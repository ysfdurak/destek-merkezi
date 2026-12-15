// Çok gözlü tarama (iki incelemeci + doğrulayıcı), 15 Aralık 2026: doğrulanmış hataların koruma testleri.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, sampleHistory, runRules, applyAction, due } from '../lib/domain.mjs';

const now = new Date('2026-12-15T10:00:00Z');

test('M1 otomatik onay işlem geçmişinde düğmeye basana değil Sisteme yazılır', () => {
  const s = seed('owner', 'owner@example.com', now);
  const admin = s.users[0];
  applyAction(s, admin, 'rules', {}, now);
  const auto = s.events.filter(e => e.action === 'Otomatik onay');
  assert.ok(auto.length >= 1);
  for (const e of auto) assert.deepEqual([e.user, e.userId], ['Sistem', null]);
  assert.equal(s.events.find(e => e.action === 'Kurallar çalıştırıldı').user, admin.name);
});

// M2, M3, M4: örnek alanın karar bilgisi tutarsızdı (karar vereni olmayan karar, kişiye yazılmış ve süresinden
// önce tarihli sistem onayı, girişten önce onaya gönderilmiş kayıt). Örnek tarihe bağlı üretildiği için birçok
// ardışık günde ve gece yarısına yakın saatlerde denenir (hata defteri: tarihle tohumlanan demo verisi).
function demoState(at) {
  const s = seed('owner', 'demo@ornek.test', at);
  sampleHistory(s, at);
  runRules(s, { id: null, name: 'Sistem' }, at); // demo alanı açılınca kurallar çalışır (M1)
  return s;
}
const moments = [];
for (let d = 0; d < 45; d++) for (const h of ['T21:40:00Z', 'T06:15:00Z', 'T14:50:00Z']) moments.push(new Date(Date.parse('2026-11-20' + h) + d * 864e5));

test('M2/M3/M4 örnek alanda her karar karar verenle, tutarlı zamanla kaydedilir', () => {
  for (const at of moments) {
    const s = demoState(at);
    for (const r of s.supports) {
      const where = r.code + ' @ ' + at.toISOString();
      assert.ok(Date.parse(r.submittedAt) >= Date.parse(r.createdAt), 'onaya gönderim girişten önce: ' + where);
      if (!['approved', 'rejected'].includes(r.status)) continue;
      assert.ok(r.decidedAt && r.decidedBy, 'karar vereni/zamanı yok: ' + where);
      assert.ok(Date.parse(r.decidedAt) >= Date.parse(r.submittedAt), 'karar gönderimden önce: ' + where);
      assert.ok(Date.parse(r.decidedAt) <= at.getTime(), 'karar gelecekte: ' + where);
      if (r.source === 'auto') {
        assert.equal(r.decidedBy, 'Sistem', 'sistem onayı kişiye yazılmış: ' + where);
        assert.ok(Date.parse(r.decidedAt) >= due(s, r).getTime(), 'sistem onayı süresinden önce: ' + where);
      } else {
        const u = s.users.find(x => x.id === r.decidedById);
        assert.ok(u && u.name === r.decidedBy && u.deptIds.includes(r.toDept), 'karar veren karşı bölüm yetkilisi değil: ' + where);
      }
    }
  }
});

test('M3 onay süresi raporu karar verilen her kaydı sayar; dışarıda bıraktığını söyler', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const { today, addDays } = await import('../lib/domain.mjs');
  const at = new Date('2026-12-15T01:45:00Z');
  const s = demoState(at);
  const filters = { from: addDays(today(at), -27), to: today(at) };
  const section = rep => rep.sections.find(x => x.sheet === 'Onay süresi');
  const rows = section(buildReport('gecikme', s, filters)).rows;
  const decided = s.supports.filter(r => ['approved', 'rejected'].includes(r.status) && r.start.slice(0, 10) >= filters.from && r.start.slice(0, 10) <= filters.to).length;
  assert.equal(rows.reduce((a, r) => a + r[1], 0), decided);
  // Karar zamanı eksik kayıt varsa sessizce düşmez: not bunu söyler.
  const broken = structuredClone(s);
  const r = broken.supports.find(x => x.status === 'approved');
  delete r.decidedAt;
  assert.match(section(buildReport('gecikme', broken, filters)).note, /karar zamanı olmayan 1 kayıt hariç/i);
});
