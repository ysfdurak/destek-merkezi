// Çakışma uyarısı neyin değiştiğini söyler, kişinin kendi kaydına "başka biri" demez; eski puantaj dosyası sayıyla uyarır (2 Ocak 2027).
// Ekrandaki akış: tests/yuk/test_kayit_surumu.py (iki gerçek sekme).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { candidates } from '../ceviri/ortak.mjs';
import { toJs } from '../ceviri/donustur.mjs';
import { ALANLAR, degisenler, farkMetni, kayitOzeti, puantajYazisi, zatenKayitli } from '../lib/cakisma.mjs';
import { SETTINGS_DEFAULTS, addDays, applyAction, ezilecekIzi, ezilecekPuantaj, seed, today } from '../lib/domain.mjs';
import { gecmisAyrintisi } from '../lib/i18n/gecmis.mjs';

const veri = () => structuredClone(seed('admin', 'a@ornek.test'));
const yap = (s, kim, a, p) => applyAction(structuredClone(s), s.users.find(x => x.id === kim), a, structuredClone(p));
const kim = (s, id) => s.users.find(x => x.id === id);
const destek = (r, ek) => ({ id: r.id, fromDept: r.fromDept, toDept: r.toDept, personIds: r.personIds, shiftId: r.shiftId, hours: r.hours, breakMinutes: r.breakMinutes, realized: r.realized, date: r.start.slice(0, 10), note: r.note, ...ek });
const bekleyen = s => s.supports.find(r => r.status === 'pending' && r.realized) ?? s.supports.find(r => r.status === 'pending');

test('uyarı yalnız değişen alanları eski → yeni yazar; kimlik yerine ad', () => {
  const s = veri(), kisi = s.people[0];
  const y = yap(s, 'admin', 'definition', { kind: 'people', value: { ...kisi, code: '77001', deptId: 'SEV' } });
  const p = { kind: 'people', value: { ...kisi, name: 'Benim adım' } };
  assert.deepEqual(degisenler(s, y, 'definition', p), [{ alan: 'Sicil', eski: '1001', yeni: '77001' }, { alan: 'Bölüm', eski: 'Toplama', yeni: 'Sevkiyat' }]);
  assert.equal(farkMetni(s, y, 'definition', p), '\nArada değişen:\nSicil: 1001 → 77001\nBölüm: Toplama → Sevkiyat');
  assert.equal(farkMetni(s, s, 'definition', p), '');
});

test('ret ve geri çekme: ötekinin yeni notu hem farkta hem kaydın güncel hâlinde', () => {
  const s = veri(), r = bekleyen(s);
  const y = structuredClone(s), q = y.supports.find(x => x.id === r.id);
  q.note = 'Ötekinin notu'; q.hours = { [q.personIds[0]]: 2.5 };
  for (const [a, p] of [['decision', { id: r.id, status: 'rejected', reason: 'yeterince uzun gerekçe' }], ['cancel', { id: r.id, kind: 'withdraw', reason: '' }]]) {
    assert.ok(farkMetni(s, y, a, p).includes(`Açıklama: ${r.note} → Ötekinin notu`), a);
    const ozet = kayitOzeti(y, a, p);
    assert.match(ozet, /Kaydın güncel hâli: Onay bekliyor · .+ → .+ 2,5\nAçıklama: Ötekinin notu$/);
  }
  assert.equal(kayitOzeti(y, 'definition', { kind: 'people', value: s.people[0] }), '');
});

test('uzun açıklamada farkın olduğu yer görünür', () => {
  const s = veri(), y = veri(), bas = 'aynı baş '.repeat(40);
  s.supports[0].note = bas + 'eski son'; y.supports[0].note = bas + 'yeni 😀 son';
  const [d] = degisenler(s, y, 'cancel', { id: s.supports[0].id });
  assert.ok(d.eski.startsWith('…') && d.eski.endsWith('eski son'), d.eski);
  assert.ok(d.yeni.endsWith('yeni 😀 son'), d.yeni);
});

test('yanıtı kaybolan kendi kaydı: aynı içerik kaydedilmişse başarı; başkasının değişikliği ya da kararı ise çakışma', () => {
  const s = veri(), r = bekleyen(s), onaylayan = s.users.find(x => x.role === 'manager' && x.deptIds.includes(r.toDept)).id, veren = r.createdBy;
  const isler = [
    ['admin', 'definition', { kind: 'locations', value: { ...s.locations[0], name: 'Yeni ad' } }], ['admin', 'definition', { kind: 'people', value: { ...s.people[0], deptId: 'SEV' } }],
    ['admin', 'definition', { kind: 'users', value: { ...s.users[1], email: 'yeni@ornek.test' } }], ['admin', 'settings', { ...s.settings, days: '9' }], ['admin', 'orgLevels', { levels: ['Ekip', 'Müdürlük', 'Direktörlük'] }],
    [onaylayan, 'decision', { id: r.id, status: 'approved' }], [onaylayan, 'decision', { id: r.id, status: 'rejected', reason: 'yeterince uzun gerekçe' }], [veren, 'cancel', { id: r.id, kind: 'withdraw', reason: 'vazgeçildi' }], [veren, 'support', destek(r, { note: 'Benim notum' })]];
  for (const [u, a, p] of isler) {
    const y = yap(s, u, a, p), ne = a + ' ' + JSON.stringify(p).slice(0, 80);
    assert.equal(zatenKayitli(s, y, kim(s, u), a, p), true, ne);
    assert.equal(zatenKayitli(s, s, kim(s, u), a, p), false, ne);   // kaydedilmemiş iş başarı sayılmaz
  }
  const red = { id: r.id, status: 'rejected', reason: 'yeterince uzun gerekçe' };
  assert.equal(zatenKayitli(s, yap(s, 'admin', 'decision', red), kim(s, onaylayan), 'decision', red), false, 'aynı gerekçeyle başkası reddetti');
  const ben = { kind: 'locations', value: { ...s.locations[0], name: 'Benim adım' } };
  assert.equal(zatenKayitli(s, yap(yap(s, 'admin', 'definition', ben), 'admin', 'definition', { kind: 'locations', value: { ...s.locations[0], name: 'Benim adım', active: false } }), kim(s, 'admin'), 'definition', ben), false, 'kaydımdan sonra başkası değiştirdi');
});

test('sunucunun geri vermediği alan gönderildiyse zaten kayıtlı denmez (parola); ekranın gönderdiği bütün kayıt denir', () => {
  const s = veri(), u = s.users[1], ben = kim(s, 'admin'), p = ek => ({ kind: 'users', value: { ...u, name: 'Düzeltilmiş ad', ...ek } });
  const y = yap(s, 'admin', 'definition', p({}));
  assert.equal(zatenKayitli(s, y, ben, 'definition', p({ localPassword: '' })), true, 'boş parola kutusu');
  assert.equal(zatenKayitli(s, y, ben, 'definition', p({ localPassword: 'deneme-degeri-1' })), false, 'parola');
  assert.equal(zatenKayitli(s, y, ben, 'definition', p({ ilerideEklenen: 1 })), false, 'tanınmayan alan');
  const r = s.supports.find(x => x.status === 'rejected' || x.status === 'pending'), d = { ...r, ...destek(r, { note: 'Benim notum' }), rev: 2 }, yr = yap(s, r.createdBy, 'support', d);
  assert.equal(zatenKayitli(s, yr, kim(s, r.createdBy), 'support', d), true, 'ekran kaydın bütününü gönderir');
  assert.equal(zatenKayitli(s, yr, kim(s, r.createdBy), 'support', { ...d, gizli: 'x' }), false);
});

test('kaydın kullanıcıya görünen her alanı uyarıda var', () => {
  // Alanı değiştirince fark boş kalmasın: yeni alan eklenip ALANLAR unutulursa burada kırılır.
  const s = veri(), p = (kind, r) => ({ kind, value: { id: r.id } });
  const baska = v => typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : Array.isArray(v) ? [] : /^\d{4}-/.test(v) ? '2026-01-05' + v.slice(10) : /^\d\d:/.test(v) ? '03:15' : v + ' x';
  const dene = (tablo, r, atla = []) => {
    for (const k of Object.keys(r)) {
      if (['id', 'rev', 'level', 'deptHistory', ...atla].includes(k) || r[k] == null) continue;
      const y = structuredClone(s), q = tablo === 'settings' ? y.settings : y[tablo].find(x => x.id === r.id);
      q[k] = baska(r[k]);
      assert.ok(degisenler(s, y, tablo === 'settings' ? 'settings' : 'definition', tablo === 'settings' ? {} : p(tablo, r)).length, `${tablo}.${k} uyarıda yok`);
    }
  };
  Object.assign(s.people[0], { startDate: '2026-02-01', leaveDate: '2026-11-01' });
  Object.assign(s.users[1], { orgUnitIds: ['CIK'], active: true }); s.shifts[0].locationId = 'IST';
  for (const t of ['locations', 'departments', 'orgUnits', 'shifts', 'people']) dene(t, s[t][0]);
  dene('users', s.users[1]);
  s.settings = { ...SETTINGS_DEFAULTS, ...s.settings };
  dene('settings', s.settings, ['orgLevels']);
  const y = structuredClone(s); y.settings.orgLevels = ['Ekip', 'Müdürlük', 'Direktörlük'];
  assert.equal(degisenler(s, y, 'orgLevels', {})[0].alan, 'Hiyerarşi düzeyleri');
  assert.ok(ALANLAR.requests.length >= 7 && ALANLAR.windows.length);
});

test('eski puantaj dosyası: farklı değer yazılacak kayıtlar sayılır, aynı içerik ve yeni gün sayılmaz; geçmişe sayı yazılır', () => {
  const s = veri(), gun = addDays(today(), -3), satir = (code, ek) => ({ _row: 2, code, date: gun, status: 'present', label: 'Geldi', start: gun + 'T07:00', end: gun + 'T15:30', shift: 'A', ...ek });
  const dosya = [satir('1001'), satir('1002', { _row: 3 }), satir('1003', { _row: 4, start: undefined, end: undefined, hours: 7.5 })];
  const a = yap(s, 'admin', 'import', { kind: 'attendance', rows: dosya, fileName: 'a.xlsx' });
  assert.equal(a.events[0].detail, 'attendance · 3 satır');
  assert.deepEqual(ezilecekPuantaj(a, dosya), [], 'aynı dosya yeniden yüklenince uyarı yok');
  const b = yap(a, 'admin', 'import', { kind: 'attendance', rows: [satir('1002', { status: 'absent', label: 'Rapor', start: undefined, end: undefined })], fileName: 'b.xlsx' });
  assert.match(b.events[0].detail, /1 satır · 1 kaydın üzerine farklı değer yazıldı$/);
  const ezilen = ezilecekPuantaj(b, [...dosya, satir('1004', { _row: 5 })]);
  assert.deepEqual(ezilen.map(x => [x.satir, x.ad, x.date, puantajYazisi(x.eski, s.shifts), puantajYazisi(x.yeni, s.shifts)]), [[3, 'Ebru Yalçın', gun, 'İşte değil (Rapor) · A', 'İşe geldi (Geldi) · 07:00–15:30 · 7:30 · A']]);
  const c = yap(b, 'admin', 'import', { kind: 'attendance', rows: dosya, fileName: 'a.xlsx' });
  assert.match(c.events[0].detail, /3 satır · 1 kaydın üzerine farklı değer yazıldı$/);
});

test('kontrol adımından sonra puantaj değiştiyse hiçbir şey yazılmaz; iz aynıysa ya da gönderilmediyse yazılır', () => {
  const s = veri(), gun = addDays(today(), -3), satir = (code, label) => ({ _row: 2, code, date: gun, status: label === 'Geldi' ? 'present' : 'absent', label });
  const yukle = (v, rows, ek) => yap(v, 'admin', 'import', { kind: 'attendance', rows, fileName: 'a', ...ek });
  const a = yukle(s, [satir('1001', 'İzin')]), dosya = [satir('1001', 'Geldi'), satir('1002', 'Geldi')], iz = ezilecekIzi(ezilecekPuantaj(a, dosya));
  for (const oteki of [satir('1002', 'İzin'), satir('1001', 'Rapor')]) {   // ikincisinde sayı aynı, ezilecek değer başka
    const b = yukle(a, [oteki]), once = structuredClone(b);
    assert.throws(() => applyAction(b, kim(b, 'admin'), 'import', { kind: 'attendance', rows: dosya, fileName: 'a', ezilecek: iz }), e => e.kod === 'puantaj_degisti');
    assert.deepEqual(b.attendance, once.attendance);
    yukle(b, dosya, { ezilecek: ezilecekIzi(ezilecekPuantaj(b, dosya)) }); yukle(b, dosya);
  }
  assert.equal(yukle(a, dosya, { ezilecek: iz }).attendance.length, a.attendance.length + 1);
});

test('ezilen sayısı geçmişte, uyarının bütün sözleri sözlükte İngilizce', () => {
  const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
  assert.equal(gecmisAyrintisi(EN, 'Excel/CSV içe aktarıldı', 'attendance · 5 satır · 2 incelenmiş kayıt yeniden kontrole alındı · 4 kaydın üzerine farklı değer yazıldı · 3 satırda süre farkı · yazımı farklı sicille eşleşenler: Taslak (Ö1)'),
    'Timesheet · 5 rows · 2 reviewed records sent back for checking · records overwritten with different values: 4 · time difference in 3 rows · matched by a differently spelled staff ID: Taslak (Ö1)');
  const kod = candidates(toJs(readFileSync(new URL('../lib/cakisma.mjs', import.meta.url), 'utf8'), 'cakisma.mjs')).map(x => x.key);
  for (const k of ['Arada değişen:', 'Kaydın güncel hâli:', 'Açıklama', ...Object.values(ALANLAR).flat().map(x => x[0])]) assert.ok(EN[k] && (kod.includes(k) || !/[çğıöşüİ]/i.test(k)), k);
});
