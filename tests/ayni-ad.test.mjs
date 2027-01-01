// Personel ayrılınca aynı adlı etkin hesap, hesap kapatılınca aynı adlı ikinci hesap söylenmiyordu (1 Ocak 2027, türdeş taraması).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction, scoped, seed } from '../lib/domain.mjs';
import { adasIletisi, ayrilanHesaplar } from '../lib/ayni-ad.mjs';
import { translateText } from '../lib/i18n/translate.mjs';

const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const GUN = '2026-12-10';
function kur() {
  const s = seed('o', 'o@f.test', new Date('2026-12-01T10:00:00Z')), u = s.users.find(x => x.id === 'o'), deptId = s.departments[0].id;
  applyAction(s, u, 'definition', { kind: 'people', value: { name: 'Veli Can', code: '9001', deptId, active: true } });
  for (const [id, name, email] of [['h1', 'VELİ  CAN', 'veli@f.test'], ['h2', 'Veli Can', 'veli2@f.test'], ['h3', 'Veli Canan', 'canan@f.test']])
    applyAction(s, u, 'definition', { kind: 'users', value: { id, name, email, role: 'manager', deptIds: [deptId], active: true } });
  return { s, u, kisi: s.people.find(x => x.code === '9001') };
}
const ayril = (d, leaveDate, active = true) => applyAction(d.s, d.u, 'definition', { kind: 'people', value: { ...d.kisi, leaveDate, active } });
const kapat = (d, id) => applyAction(d.s, d.u, 'definition', { kind: 'users', value: { ...d.s.users.find(x => x.id === id), active: false } });
const bizim = (s, gun) => ayrilanHesaplar(s, gun).filter(x => x.metin.startsWith('Veli Can '));

test('ayrılan ya da pasife alınan personelin adaşı etkin hesaplar formda adıyla söylenir', () => {
  const { s, kisi } = kur();
  assert.equal(adasIletisi(s, 'people', kisi, GUN), '');
  for (const v of [{ ...kisi, active: false }, { ...kisi, leaveDate: '2026-12-09' }]) {
    const m = adasIletisi(s, 'people', v, GUN);
    assert.match(m, /VELİ {2}CAN \(veli@f\.test\), Veli Can \(veli2@f\.test\)\. Aynı kişiyse hesabı/);
    assert.doesNotMatch(m, /canan/);
    assert.ok(adasIletisi(s, 'people', { ...v, name: 'VELI CAN' }, GUN), 'noktasız büyük harfle yazılmış ad');
    assert.doesNotMatch(translateText(EN, m), /[çğışöü]|hesab/);
  }
});

test('ileri tarihli ayrılış: son çalışma günü dahil hatırlatılmaz, ertesi gün kendiliğinden çıkar', () => {
  const d = kur();
  ayril(d, GUN);
  const m = adasIletisi(d.s, 'people', { ...d.kisi, leaveDate: GUN }, GUN);
  assert.match(m, /son çalışma gününe \(10\.12\.2026\) kadar açık kalabilir/);
  assert.doesNotMatch(translateText(EN, m), /[çğışöü]|hesap/);
  assert.equal(bizim(d.s, '2026-12-09').length, 0);
  assert.equal(bizim(d.s, GUN).length, 0);
  const l = bizim(d.s, '2026-12-11');
  assert.equal(l.length, 1);
  assert.match(translateText(EN, l[0].metin), /^Veli Can \(staff ID 9001\) has left; active account with the same name: VELİ/);
  kapat(d, 'h1');
  assert.doesNotMatch(bizim(d.s, '2026-12-11')[0].metin, /veli@f/);
  kapat(d, 'h2');
  assert.equal(bizim(d.s, '2026-12-11').length, 0);
  assert.ok(d.s.users.find(x => x.id === 'h3').active, 'benzer ama başka ad kapanmaz');
});

test('hesap pasife alınınca aynı adlı ikinci etkin hesap söylenir, kendisi ve kapalı olan söylenmez', () => {
  const d = kur(), h1 = d.s.users.find(x => x.id === 'h1');
  assert.equal(adasIletisi(d.s, 'users', h1, GUN), '');
  const m = adasIletisi(d.s, 'users', { ...h1, active: false }, GUN);
  assert.match(m, /Aynı adlı başka etkin hesap var: Veli Can \(veli2@f\.test\)\./);
  assert.doesNotMatch(translateText(EN, m), /[çğışöü]|hesap/);
  kapat(d, 'h2');
  assert.equal(adasIletisi(d.s, 'users', { ...h1, active: false }, GUN), '');
});

test('hesap yönetmeyen rol başkasının hesabını görmez; kapatma yapılmaz, işlem kaydına yazılmaz', () => {
  const d = kur();
  ayril(d, '2026-12-09');
  const y = { ...d.s.users.find(x => x.id === 'h3') };
  assert.deepEqual(bizim(scoped(d.s, y), GUN), []);
  assert.ok(['h1', 'h2'].every(id => d.s.users.find(x => x.id === id).active));
  assert.doesNotMatch(JSON.stringify(d.s.events[0]), /veli@f/);
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /\{admin&&\(\(\)=>\{const m=adasIletisi\(/);
});
