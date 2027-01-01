// Çok uzun metin sunucuyu oyalamaz (2 Ocak 2027): çeviri kalıbı düzenli ifadeyle aranıyordu, süre uzunlukla karesel ve küpsel büyüyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction, kisa, seed } from '../lib/domain.mjs';
import { fill, translateText } from '../lib/i18n/translate.mjs';

const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const KALIP = Object.keys(EN).filter(k => /\{\d+\}/.test(k));
const sure = f => { const t = performance.now(); f(); return performance.now() - t; };
const kur = () => { const s = seed('o', 'o@f.test', new Date('2026-12-01T10:00:00Z')); return { s, u: s.users.find(x => x.id === 'o') }; };
const ileti = f => { try { f(); } catch (e) { return e.message; } return ''; };

test('uzun metinde çeviri süresi: katalogdaki her sabit parçanın yinelendiği 100 bin harf', () => {
  translateText(EN, 'ısınma');
  const parca = [...new Set(KALIP.flatMap(k => k.split(/\{\d+\}/)).filter(Boolean))];
  assert.ok(parca.length > 80);
  for (const p of parca) for (const on of ['', 'Satır 2: ']) {
    const m = (on + p.repeat(Math.ceil(1e5 / p.length))).slice(0, 1e5);
    const ms = sure(() => translateText(EN, m));
    assert.ok(ms < 300, `${JSON.stringify(on + p)} ${Math.round(ms)} ms`);
  }
});

test('sınırın hemen altındaki metin de hızlı; olağan ileti çevrilir', () => {
  for (const p of [' · ', ': (a) ', '–', ' saat ', ' ']) for (const on of ['', 'Satır 2: ']) {
    const ms = sure(() => translateText(EN, (on + p.repeat(2000)).slice(0, 2000)));
    assert.ok(ms < 300, `${JSON.stringify(p)} ${Math.round(ms)} ms`);
  }
  const uzun = 'x'.repeat(5000) + ' zorunlu.';
  assert.equal(translateText(EN, uzun), uzun, 'çok uzun satır olduğu gibi kalır');
  assert.equal(translateText(EN, '1 satırda hata var, hiçbir kayıt değiştirilmedi.\n' + uzun), '1 row have errors; no record was changed.\n' + uzun);
});

test('kalıba göre hazırlanmış metin: sabit sözleri yinelenir, sonu uymaz', () => {
  for (const k of KALIP) {
    const lit = k.split(/\{\d+\}/), orta = lit.slice(1, -1).join(' a ') || lit.at(-1) || lit[0];
    for (const n of [1990, 1e5]) for (const son of ['!', lit.at(-1)]) {
      const govde = lit[0] + orta.repeat(Math.ceil(n / orta.length));
      const m = govde.slice(0, n - son.length) + son;
      const ms = sure(() => translateText(EN, m));
      assert.ok(ms < 300, `${k} (${n}) ${Math.round(ms)} ms`);
    }
  }
});

test('sabit parçalar üst üste binmez', () => {
  assert.equal(translateText({ 'ab{0}b{1}': '<{0}|{1}>' }, 'abc'), 'abc');
  assert.equal(translateText({ 'ab{0}b{1}': '<{0}|{1}>' }, 'abxbc'), '<x|c>');
  assert.equal(translateText({ 'aba{0}ba': '<{0}>' }, 'aba'), 'aba');
});

test('kalıp bölünüşü açgözlü düzenli ifadeyle birebir aynı', () => {
  let tohum = 7; const r = n => (tohum = (tohum * 1103515245 + 12345) % 2147483648) % n;
  const ek = ['', 'a', ' · ', ': ', ' ', '5', ' / ', '–', ')', ' (', 'x y'];
  for (const k of KALIP) {
    const D = { [k]: k.replace(/\{\d+\}/g, x => `<${x}>`) }, sira = [...k.matchAll(/\{(\d+)\}/g)].map(x => +x[1]);
    const re = new RegExp('^' + k.split(/\{\d+\}/).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*)') + '$');
    for (let i = 0; i < 12; i++) {
      const lit = k.split(/\{\d+\}/), deg = () => ek[r(ek.length)] + (r(3) ? '' : lit[r(lit.length)]) + ek[r(ek.length)];
      let m = k.replace(/\{\d+\}/g, deg);
      if (!r(4)) m = m.slice(r(3), m.length - r(3));
      const e = m.match(re), v = [];
      if (e) sira.forEach((no, j) => { v[no] = e[j + 1]; });
      // İç içe çeviri aynı tek kalıbı yeniden uygular; derinlik 2'den başlatılınca yalnız bölünüş görünür
      assert.equal(translateText(D, m, 2), m in D ? D[m] : e ? fill(D[k], v) : m, JSON.stringify([k, m]));
    }
  }
});

test('puantaj dosyasındaki uzun değer iletide kısalır, satırı bölmez', () => {
  const { s, u } = kur(), code = s.people[0].code, uz = ': (a) \n'.repeat(50000);
  for (const row of [{ code: uz, date: '2026-12-01', status: 'present' }, { code, date: uz, status: 'present' }, { code, date: '2026-12-01', status: 'present', shift: uz }, { _row: uz, code: 'QQ', date: '2026-12-01', status: 'present' }]) {
    const m = ileti(() => applyAction(s, u, 'import', { kind: 'attendance', rows: [row] }));
    assert.match(m, /^1 satırda hata var/);
    assert.equal(m.split('\n').length, 2);
    assert.ok(m.length < 200, String(m.length));
    assert.doesNotMatch(translateText(EN, m), /satırda|hiçbir/);
  }
  assert.equal(kisa('00123'), '00123');
  assert.equal(kisa('a'.repeat(60)), 'a'.repeat(60));
  assert.equal(kisa('a'.repeat(61)), 'a'.repeat(60) + '…');
  assert.equal(kisa(' '.repeat(5000) + '00123' + ' '.repeat(5000)), '00123');
  assert.equal(kisa(' \n'.repeat(300) + 'b'.repeat(70)), 'b'.repeat(60) + '…');
});

test('kesme emojiyi ve işaretli harfi bölmez', () => {
  for (const e of ['😀', '👨‍👩‍👧', '👍🏽', '🇹🇷', 'o\u0308']) for (let n = 50; n <= 60; n++) {
    const k = kisa('a'.repeat(n) + e.repeat(20));
    assert.ok(k.isWellFormed(), JSON.stringify(k));
    assert.match(k, new RegExp(`^a{${n}}(?:${e})*…$`, 'u'), JSON.stringify(k));
    assert.ok(k.length <= 61);
  }
  const zincir = kisa('😀' + '\u200d😀'.repeat(300));
  assert.ok(zincir.isWellFormed() && zincir.length > 10 && zincir.length <= 61, 'tek karakter 60 harfi aşıyor');
  assert.ok(sure(() => kisa('\u0308'.repeat(1e6))) < 300);
});

test('sınırdan uzun eski e-posta değişmiyorsa hesap düzenlenir ve pasife alınır; değişen uzun e-posta reddedilir', () => {
  const { s, u } = kur(), y = s.users.find(x => x.role === 'manager');
  y.email = 'a'.repeat(260) + '@f.test';
  const tanim = value => ileti(() => applyAction(s, u, 'definition', { kind: 'users', value }));
  const su = () => s.users.find(x => x.id === y.id);
  assert.equal(tanim({ ...su(), name: 'Yeni Ad' }), '');
  assert.equal(su().name, 'Yeni Ad');
  assert.equal(tanim({ ...su(), active: false }), '');
  assert.equal(su().active, false);
  assert.match(tanim({ ...su(), email: 'b' + su().email }), /Geçerli e-posta/);
});

test('uzun e-posta ve sicil reddedilir; eskiden kayıtlı uzun sicilli kişi düzenlenir', () => {
  const { s, u } = kur(), deptId = s.departments[0].id;
  const tanim = (kind, value) => ileti(() => applyAction(s, u, 'definition', { kind, value }));
  const ms = sure(() => assert.match(tanim('users', { name: 'X', role: 'manager', deptIds: [], email: 'a@' + '.'.repeat(60000) + ' ' }), /Geçerli e-posta/));
  assert.ok(ms < 300, Math.round(ms) + ' ms');
  assert.match(tanim('users', { name: 'X', role: 'manager', deptIds: [], email: 'a@' + 'b'.repeat(260) + '.test' }), /Geçerli e-posta/);
  assert.equal(tanim('people', { name: 'X', code: '9'.repeat(61), deptId }), 'Sicil en çok 60 karakter olabilir.');
  assert.equal(translateText(EN, 'Sicil en çok 60 karakter olabilir.'), 'The staff ID can be at most 60 characters.');
  assert.equal(tanim('people', { name: 'X', code: '9'.repeat(60), deptId }), '');
  s.people[0].code = '8'.repeat(80);
  assert.equal(tanim('people', { ...s.people[0], active: false }), '');
});
