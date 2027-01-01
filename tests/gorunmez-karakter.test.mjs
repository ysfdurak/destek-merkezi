// Yapıştırılan sıfır genişlikli boşluk (U+200B) trim() ile silinmez: zorunlu gerekçe görünmez karakterle geçiyordu
// (Ocak turu, türdeş tarama; 1 Ocak 2027). Bu testler eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, seed } from '../lib/domain.mjs';

const an = new Date('2026-12-01T10:00:00Z');
const GORUNMEZ = ['\u200b'.repeat(12), ' \u2060\ufeff\u200d \u00ad\u202e '.repeat(3)];
function kur() {
  const s = seed('o', 'o@f.test', an), admin = s.users.find(u => u.id === 'o');
  return { s, admin, yap: (a, p, u = admin) => applyAction(s, u, a, p, an) };
}

test('ret, iptal, inceleme ve dönem gerekçesi görünmez karakterle geçmez', () => {
  const { s, yap } = kur();
  const bekleyen = s.supports.find(r => r.status === 'pending'), d = s.departments.find(x => x.id === bekleyen.toDept);
  const yetkili = s.users.find(u => u.role === 'manager' && u.deptIds.includes(d.id));
  for (const reason of GORUNMEZ) {
    const once = JSON.stringify(s);
    assert.throws(() => yap('decision', { id: bekleyen.id, status: 'rejected', reason }, yetkili), /Ret gerekçesi/);
    assert.throws(() => yap('cancel', { id: bekleyen.id, kind: 'mismatch', reason }), /gerekçe/i);
    assert.throws(() => yap('window', { dateFrom: '2026-11-01', dateTo: '2026-11-02', validFrom: '2026-12-01T10:00', validUntil: '2026-12-02T10:00', scope: 'all', reason }), /Açılış gerekçesi zorunlu/);
    assert.throws(() => yap('definition', { kind: 'locations', value: { code: 'GRN', name: reason } }), /Ad zorunlu/);
    assert.throws(() => yap('definition', { kind: 'people', value: { name: 'Ali', code: reason, deptId: d.id } }), /Sicil boş/);
    assert.throws(() => yap('orgLevels', { levels: ['Bölüm', reason] }), /Düzey adları/);
    assert.equal(JSON.stringify(s), once, 'hiçbir şey yazılmadı');
  }
  // On karakterin dokuzu görünmezse de kısa sayılır
  assert.throws(() => yap('decision', { id: bekleyen.id, status: 'rejected', reason: 'a' + '\u200b'.repeat(11) }, yetkili), /en az 10 karakter/);
  // Görünen metnin içindeki birleştirici (emoji) engel değildir ve olduğu gibi saklanır
  const metin = 'Kişi o gün izinli 👩‍🔧';
  yap('decision', { id: bekleyen.id, status: 'rejected', reason: metin }, yetkili);
  assert.equal(s.supports.find(r => r.id === bekleyen.id).reason, metin);
});
