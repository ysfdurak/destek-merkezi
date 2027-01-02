// Yapıştırılan sıfır genişlikli boşluk (U+200B) trim() ile silinmez: zorunlu gerekçe görünmez karakterle geçiyordu
// (Ocak turu, türdeş tarama; 1 Ocak 2027). Bu testler eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, benzerIletisi, ikizIletisi, scoped, seed, sicilDizini } from '../lib/domain.mjs';
import { buildSupportRows } from '../lib/import.mjs';
import { tx } from '../server/i18n.mjs';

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

test('adı ya da sicili eskiden görünmez kaydedilmiş kayıt düzenlenir ve pasife alınır', () => {
  const { s, admin, yap } = kur();
  const eski = '\u200b\u200b', kisi = s.people[0], lok = s.locations[0], yonetici = s.users.find(u => u.id !== admin.id);
  Object.assign(kisi, { name: eski, code: eski }); lok.name = eski; yonetici.name = eski;
  const kaydet = (kind, value) => yap('definition', { kind, value });
  kaydet('people', { ...kisi, active: false });
  const bul = (kind, id) => s[kind].find(x => x.id === id);
  assert.deepEqual([bul('people', kisi.id).active, bul('people', kisi.id).code], [false, eski]);
  kaydet('locations', { ...lok, active: false });
  kaydet('users', { ...yonetici, active: false });
  assert.deepEqual([bul('locations', lok.id).active, bul('users', yonetici.id).active], [false, false]);
  // Dokunulan alan görünür olmalı; başkasının görünmez sicili de alınamaz
  assert.throws(() => kaydet('people', { ...kisi, name: eski + '\u200b' }), /Ad zorunlu/);
  assert.throws(() => kaydet('people', { ...kisi, code: eski + '\u200b' }), /Sicil boş/);
  assert.throws(() => kaydet('people', { ...s.people[1], code: eski }), /Sicil boş/);
  assert.throws(() => kaydet('people', { name: eski, code: 'YENI-1', deptId: kisi.deptId }), /Ad zorunlu/);
  kaydet('people', { ...kisi, name: 'Ali Veli', code: 'YENI-1' });
  assert.equal(bul('people', kisi.id).name, 'Ali Veli');
  const duzey = '\u200b\u200b\u200b';
  s.orgUnits = [];
  s.settings.orgLevels = ['Bölüm', duzey];
  yap('orgLevels', { levels: ['Takım', duzey] });
  assert.throws(() => yap('orgLevels', { levels: ['Takım', duzey + '\u200b'] }), /Düzey adları/);
  for (const value of [undefined, null, 5]) assert.throws(() => kaydet('people', value), /Ad zorunlu/);
});

test('ayrışık harfli ya da görünmez karakterli sicil aynı kişidir; eski ikiz kilitlenmez', () => {
  const { s, yap } = kur();
  const nfd = x => x.normalize('NFD'), kaydet = value => yap('definition', { kind: 'people', value }), deptId = s.departments[0].id;
  kaydet({ name: 'Gül Öz', code: 'DÖ-15', deptId });
  const kisi = s.people.find(p => p.code === 'DÖ-15');
  for (const code of [nfd('DÖ-15'), 'DÖ-\u200b15']) assert.throws(() => kaydet({ name: 'Başka Kişi', code, deptId }), /başka personele ait/);
  const satir = (code, date) => ({ code, date, status: 'present', hours: 8 });
  yap('import', { kind: 'attendance', rows: [satir(nfd('DÖ-15'), '2026-11-02'), satir('DÖ-15\u200b', '2026-11-03'), satir('DÖ-15', '2026-11-04')] });
  assert.equal(s.attendance.filter(a => a.personId === kisi.id && a.date >= '2026-11-02' && a.date <= '2026-11-04').length, 3);
  assert.match(s.events[0].detail, /yazımı farklı sicille eşleşenler: Gül Öz$/, 'benzer eşleşme sessiz kalmaz');
  assert.throws(() => yap('import', { kind: 'attendance', rows: [satir('DÖ-15', '2026-11-05'), satir(nfd('DÖ-15'), '2026-11-05')] }), /tekrar ediyor/);

  // Eski sürümde açılmış aynı görünen ikiz: kendi yazımıyla bulunur, belirsizse tahmin edilmez, pasife alınabilir
  s.people.push({ ...kisi, id: 'eski-ikiz', code: nfd('DÖ-15') });
  const bul = sicilDizini(s.people);
  assert.deepEqual([bul('DÖ-15').kisi.id, bul(nfd('DÖ-15')).kisi.id, bul('DÖ-\u200b15').kisi], [kisi.id, 'eski-ikiz', undefined]);
  kaydet({ ...s.people.at(-1), active: false });
  assert.equal(s.people.at(-1).active, false);
  // İkizlerden biri pasif olsa da benzeyen sicil etkin olana gitmez; ileti iki kaydı da söyler
  assert.throws(() => yap('import', { kind: 'attendance', rows: [satir('DÖ-\u200b15', '2026-11-06')] }), /belirsiz\..*Gül Öz, Gül Öz.*Satır alınmadı/);
  // En az uzunluk ayrışık harfle dolmaz
  const r = s.supports.find(x => x.status === 'pending'), yetkili = s.users.find(u => u.role === 'manager' && u.deptIds.includes(r.toDept));
  assert.throws(() => yap('decision', { id: r.id, status: 'rejected', reason: nfd('öçşüğöç') }, yetkili), /en az 10/);
});

test('toplu destek dosyasında ayrışık harfli sicil bulunur', () => {
  const kisi = [{ id: 'k', name: 'Gül Öz', code: 'DÖ-15', active: true }], vardiya = [{ id: 'A', name: 'Sabah' }];
  const kayit = code => [{ T: '2026-11-02', S: code, V: 'A', H: '3' }], esleme = { date: 'T', code: 'S', shift: 'V', hours: 'H' };
  for (const code of ['DÖ-15'.normalize('NFD'), 'DÖ-15\u200b']) {
    const r = buildSupportRows(kayit(code), esleme, kisi, vardiya);
    assert.deepEqual([r.errors, r.rows[0]?.personId, r.notes.length], [[], 'k', 1]);
    assert.match(r.notes[0], /yazımı farklı; .* sayıldı/);
  }
});

const toplu = (code, people, tumu) => buildSupportRows([{ T: '2026-11-02', S: code, V: 'A', H: '3' }], { date: 'T', code: 'S', shift: 'V', hours: 'H' }, people, [{ id: 'A', name: 'Sabah' }], 2, 'tr', tumu);

test('boş sicil, sicili görünmez kaydedilmiş kişiye yazılmaz', () => {
  const { s, yap } = kur();
  s.people.push({ ...s.people[0], id: 'gorunmez', name: 'Görünmez', code: '\u200b\u200b' });
  for (const code of ['', null, undefined, ' ', '\u2060', 0]) {
    assert.throws(() => yap('import', { kind: 'attendance', rows: [{ code, date: '2026-11-02', status: 'present', hours: 8 }] }), /Bilinmeyen sicil/, JSON.stringify(code));
    const r = toplu(code, s.people);
    assert.deepEqual([r.rows, r.errors.length], [[], 1], JSON.stringify(code));
  }
});

test('ikizi başka bölümde olan sicil benim bölümümdekine yazılmaz; yetkilinin süzülmüş listesinde de', () => {
  const { s, admin } = kur();
  const yetkili = s.users.find(u => u.role === 'manager'), benim = yetkili.deptIds[0], oteki = s.departments.find(d => !yetkili.deptIds.includes(d.id)).id;
  const kisi = (id, code, deptId) => ({ ...s.people[0], id, name: id, code, deptId, deptHistory: [], active: true });
  s.people.push(kisi('Benim', 'S\u200b1', benim), kisi('Öteki', 'S1', oteki), kisi('Tek', 'Ö\u200b7', benim));
  for (const u of [yetkili, admin]) {
    const g = scoped(s, u), bolum = g.people.filter(p => p.deptId === benim);
    assert.equal(g.people.some(p => p.id === 'Öteki'), u === admin);
    for (const code of ['S1', 'S\u20601']) {
      const r = toplu(code, bolum, g.people);
      assert.equal(r.rows.length, 0, `${u.role} ${JSON.stringify(code)}`);
      if (code !== 'S1' || u !== admin) assert.match(r.errors[0], /belirsiz\..*Benim.*Satır alınmadı/);
    }
    assert.deepEqual(toplu('S\u200b1', bolum, g.people).rows.map(r => r.personId), ['Benim'], 'kendi yazımı kişinin kendisidir');
    const tek = toplu('Ö7', bolum, g.people);
    assert.deepEqual([tek.rows.map(r => r.personId), tek.notes.length], [['Tek'], 1]);
  }
});

test('rastgele ikizlerde birebir olmayan eşleşme ya söylenir ya reddedilir, hiçbir zaman belirsizken yazmaz', () => {
  let x = 7;
  const rast = n => (x = (x * 48271) % 2147483647) % n, yaz = ['Ö1', 'Ö1'.normalize('NFD'), 'Ö\u200b1', 'S2', 'S\u20602', '\u200b', 'S3'];
  const asil = i => ['Ö1', 'Ö1', 'Ö1', 'S2', 'S2', '', 'S3'][i];
  const sayac = { birebir: 0, benzer: 0, ret: 0 };
  for (let t = 0; t < 2000; t++) {
    const secim = yaz.map((_, i) => i).filter(() => rast(2)), bolum = new Map(secim.map(i => [i, rast(2)]));
    const tumu = secim.map(i => ({ id: 'p' + i, name: 'Kişi ' + i, code: yaz[i], active: rast(3) > 0, bolum: bolum.get(i) }));
    const i = rast(yaz.length), ikizler = secim.filter(j => asil(j) && asil(j) === asil(i));
    const r = toplu(yaz[i], tumu.filter(p => p.bolum === 1), tumu);
    if (secim.includes(i)) { assert.deepEqual(r.rows.map(q => q.personId), bolum.get(i) ? ['p' + i] : []); assert.equal(r.notes.length, 0); sayac.birebir++; continue; }
    if (ikizler.length === 1 && bolum.get(ikizler[0])) { assert.deepEqual([r.rows[0].personId, r.notes.length], ['p' + ikizler[0], 1]); sayac.benzer++; continue; }
    assert.deepEqual([r.rows.length, r.errors.length], [0, 1]); sayac.ret++;
    if (ikizler.length > 1) for (const j of ikizler) assert.ok(r.errors[0].includes('Kişi ' + j), r.errors[0]);
  }
  assert.ok(Math.min(...Object.values(sayac)) > 100, JSON.stringify(sayac));
});

test('belirsiz sicil iletisi sunucuda ve ekranda İngilizce de tam çevrilir', () => {
  const a = { name: 'Ali' }, b = { name: 'Veli' };
  for (const ileti of [ikizIletisi('S1', [a, b]), ikizIletisi('S1', [a]), benzerIletisi('S1', a)])
    for (const metin of [ileti, 'Satır 2: ' + ileti, '1 satırda hata var, hiçbir kayıt değiştirilmedi.\nSatır 2: ' + ileti])
      assert.doesNotMatch(tx('en', metin), /[çğışüöİ]|Sicil|Satır/i, metin);
});
