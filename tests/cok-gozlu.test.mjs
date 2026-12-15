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
