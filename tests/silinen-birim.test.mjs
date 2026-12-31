// Silinen üst birim kullanıcı yetkisinde kalıyordu (31 Aralık 2026, ileri hoyrat turu): kullanıcı bir daha kaydedilemiyor,
// pasife alınamıyor; aynı kodla açılan yeni birimin bölümlerine kendiliğinden yetkili oluyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, scopeDepts, seed } from '../lib/domain.mjs';

const an = new Date();
function kur() {
  const s = seed('o', 'o@f.test'), admin = s.users[0];
  const yap = (islem, p) => applyAction(s, admin, islem, p, an), tanim = (kind, value) => yap('definition', { kind, value });
  if (!s.locations.some(x => x.id === 'IST')) tanim('locations', { code: 'IST', name: 'Depo' });
  tanim('orgUnits', { code: 'M9', name: 'Geçici Müdürlük', level: 2 });
  tanim('departments', { code: 'BB1', name: 'Birinci', locationId: 'IST' });
  tanim('departments', { code: 'BB2', name: 'İkinci', locationId: 'IST' });
  tanim('users', { name: 'Ayla Koç', email: 'ayla@f.test', role: 'manager', deptIds: ['BB1'], orgUnitIds: ['M9'], active: true });
  return { s, yap, tanim, ayla: () => s.users.find(x => x.email === 'ayla@f.test') };
}

test('birim silinince kullanıcı yetkisinden de çıkar; kullanıcı pasife alınabilir', () => {
  const { yap, tanim, ayla } = kur();
  yap('deleteOrgUnit', { id: 'M9' });
  assert.deepEqual(ayla().orgUnitIds, []);
  assert.deepEqual(ayla().deptIds, ['BB1']);
  tanim('users', { ...ayla(), active: false });
  assert.equal(ayla().active, false);
});

test('aynı kodla açılan yeni birim eski kullanıcıya yetki vermez', () => {
  for (const eskiKayit of [false, true]) {
    const { s, yap, tanim, ayla } = kur();
    yap('deleteOrgUnit', { id: 'M9' });
    if (eskiKayit) ayla().orgUnitIds = ['M9']; // eski sürümün bıraktığı kayıt
    tanim('orgUnits', { code: 'M9', name: 'Yeni Müdürlük', level: 2 });
    tanim('departments', { id: 'BB2', name: 'İkinci', locationId: 'IST', parentId: 'M9' });
    assert.deepEqual(scopeDepts(s, ayla()), ['BB1']);
  }
});

test('eski sürümden kalan silinmiş birim yetkisi kaydı engellemez; yeni verilen geçersiz birim reddedilir', () => {
  const { yap, tanim, ayla } = kur();
  yap('deleteOrgUnit', { id: 'M9' });
  ayla().orgUnitIds = ['M9'];
  tanim('users', { ...ayla(), name: 'Ayla Koç Er' });
  assert.deepEqual(ayla().orgUnitIds, []);
  assert.throws(() => tanim('users', { ...ayla(), orgUnitIds: ['YOK'] }), /Hiyerarşi yetkisi geçersiz/);
});
