// Kalabalık bölümde personel seçme (DST-08): arama ve seçilenler üstte. Tarayıcı denemesi: tests/yuk/test_senaryo.py
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { secimListesi } from '../lib/domain.mjs';

const kisiler = Array.from({ length: 108 }, (_, i) => ({ id: 'p' + i, name: i === 90 ? 'Işıl Yıldız' : `Deneme ${i}`, code: 'S' + (1000 + i) }));
const kimlik = l => l.map(x => x.id);

test('ad ve sicille aranır, I/ı ve sözcük sırası fark etmez', () => {
  assert.deepEqual(kimlik(secimListesi(kisiler, [], 'yildiz isil').diger), ['p90']);
  assert.deepEqual(kimlik(secimListesi(kisiler, [], 'S1042').diger), ['p42']);
  assert.equal(secimListesi(kisiler, [], '').diger.length, 108);
});

test('seçilenler arama ne olursa olsun üstte kalır ve aşağıda yinelenmez', () => {
  const { secili, diger } = secimListesi(kisiler, ['p100', 'p3'], 'yıldız');
  assert.deepEqual(kimlik(secili), ['p3', 'p100']);
  assert.deepEqual(kimlik(diger), ['p90']);
  assert.equal(secimListesi(kisiler, ['p100', 'p3'], '').diger.length, 106);
});
