// Ortak çatı paket 1 (içe aktarma): CSV artık SheetJS'e verilmez, ortak paketle (lib/ice-aktarma.mjs) metin olarak okunur.
// Eski yol (app/ui.tsx readImportFile, app/bulk.tsx fromExcel → XLSX.read(..., {type:'array'})) BOM'suz UTF-8'i ve
// Windows-1254'ü bozuyor, "7,5"i 75, sicil 00123'ü 123, "4/11/2026"yı ABD sırasıyla 11 Nisan yapıyordu (22 Aralık 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { readImport, guessMapping, buildSupportRows, buildRows, parseDate, toHours, SUPPORT_FIELDS, importErrorText } from '../lib/import.mjs';

const CP1254 = { 'ş': 0xFE, 'Ş': 0xDE, 'ı': 0xFD, 'İ': 0xDD, 'ğ': 0xF0, 'Ğ': 0xD0, 'ü': 0xFC, 'Ü': 0xDC, 'ö': 0xF6, 'Ö': 0xD6, 'ç': 0xE7, 'Ç': 0xC7 };
const cp1254 = s => Uint8Array.from([...s].map(c => CP1254[c] ?? c.charCodeAt(0)));
const utf8 = s => new TextEncoder().encode(s);   // BOM'suz
const noXLSX = () => { throw new Error('metin dosyası SheetJS\'e gitmemeli'); };
const CSV = 'Tarih;Sicil;Ad Soyad;Vardiya;Saat\r\n4/11/2026;00123;Ayşe Işık;A;7,5\r\n';
const people = [{ id: 'p1', code: '00123', name: 'Ayşe Işık' }];
const shifts = [{ id: 'A', name: 'Sabah' }];

async function bulkRead(bytes, dil = 'tr') {
  const t = await readImport(bytes, { kind: SUPPORT_FIELDS, maxRows: 300, loadXLSX: noXLSX });
  return { t, b: buildSupportRows(t.records, guessMapping(t.headers, SUPPORT_FIELDS), people, shifts, t.rowOffset, dil) };
}

test('BOM\'suz UTF-8 ve Windows-1254 CSV\'de Türkçe adlar bozulmaz', async () => {
  for (const [ad, bytes] of [['utf-8', utf8(CSV)], ['windows-1254', cp1254(CSV)]]) {
    const { t } = await bulkRead(bytes);
    assert.equal(t.encoding, ad);
    assert.equal(t.records[0]['Ad Soyad'], 'Ayşe Işık', ad);
  }
});

test('sicil 00123 baştaki sıfırla kalır ve personelle eşleşir', async () => {
  const { t, b } = await bulkRead(utf8(CSV));
  assert.equal(t.records[0].Sicil, '00123');
  assert.deepEqual(b.errors, []);
  assert.equal(b.rows[0].personId, 'p1');
});

test('4/11/2026 Türkçede 4 Kasım; İngilizcede belirsiz diye bildirilir, hiçbir dilde sessizce 11 Nisan olmaz', async () => {
  assert.equal(parseDate('4/11/2026', 'tr').date, '2026-11-04');
  assert.equal(parseDate('04.11.2026', 'en').date, '2026-11-04', 'noktalı tarih her dilde gün önce');
  assert.equal(parseDate('25/11/2026', 'en').date, '2026-11-25');
  assert.equal(parseDate('11/25/2026', 'en').date, '2026-11-25');
  assert.deepEqual(parseDate('4/11/2026', 'en'), { ambiguous: true });
  assert.equal((await bulkRead(utf8(CSV))).b.rows[0].date, '2026-11-04');
  const en = (await bulkRead(utf8(CSV), 'en')).b;
  assert.equal(en.rows.length, 0);
  assert.match(en.errors[0], /^Satır 2: Tarih belirsiz \(4\/11\/2026\)/);
  // Puantaj aktarımı da aynı kuralı uygular.
  const att = buildRows([{ Sicil: '00123', Tarih: '4/11/2026', Durum: 'Geldi' }], { code: 'Sicil', date: 'Tarih', status: 'Durum' }, 'attendance', {}, 2, 'en');
  assert.match(att.errors[0], /Tarih belirsiz/);
});

test('saat "7,5" 7,5 okunur; "1.500" 1,5 sanılmaz, iki türlü okunabilen bildirilir', async () => {
  assert.equal((await bulkRead(utf8(CSV))).b.rows[0].hours, 7.5);
  assert.equal(toHours('7,5', 'tr'), 7.5);
  assert.equal(toHours('7.5', 'tr'), 7.5);
  assert.equal(toHours('1.500', 'tr'), undefined, 'Türkçede 1.500 = 1500 saat, geçersiz');
  const b = (await bulkRead(utf8(CSV.replace('7,5', '1,500')))).b;
  assert.equal(b.rows.length, 0);
  assert.match(b.errors[0], /Destek saati belirsiz: "1,500" iki türlü okunabilir \(1,5 ya da 1500\)/);
});

test('STAFF ID, SHIFT, DATE, HOURS başlıkları eşlenir (Türkçe küçültme "ıd" yapmaz)', () => {
  const m = guessMapping(['DATE', 'STAFF ID', 'SHIFT', 'HOURS'], SUPPORT_FIELDS);
  assert.deepEqual([m.date, m.code, m.shift, m.hours], ['DATE', 'STAFF ID', 'SHIFT', 'HOURS']);
  const a = guessMapping(['STAFF ID', 'DATE', 'STATUS', 'SHIFT', 'İŞE GİRİŞ', 'NET SAAT'], 'attendance');
  assert.deepEqual([a.code, a.date, a.status, a.shift, a.hours], ['STAFF ID', 'DATE', 'STATUS', 'SHIFT', 'NET SAAT']);
});

test('örnek satır, satır sınırı ve aradaki boş satır: Excel satır numarası korunur, sessiz atma yok', async () => {
  const csv = 'Not: Aralık listesi\nTarih;Sicil;Vardiya;Saat\n04.11.2026;ÖRNEK-1;A;3\n\n05.11.2026;00123;A;3\n';
  const { t, b } = await bulkRead(utf8(csv));
  assert.equal(t.headerRow, 1, 'üstteki açıklama satırı başlık sayılmaz');
  assert.deepEqual(b.errors, ['Satır 3: Şablondaki örnek satır. Silin ya da kendi verinizle değiştirin.']);
  assert.equal(b.rows[0]._row, 5);
  const fazla = 'Tarih;Sicil;Vardiya;Saat\n' + '04.11.2026;00123;A;3\n'.repeat(301);
  await assert.rejects(readImport(utf8(fazla), { kind: SUPPORT_FIELDS, maxRows: 300, loadXLSX: noXLSX }),
    e => importErrorText(e, 'Dosya 1–300 satır içermeli.') === 'Dosya 1–300 satır içermeli.');
});

test('gerçek Excel dosyası SheetJS ile okunmaya devam eder (seri tarih, sayı hücresi)', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Tarih', 'Sicil', 'Vardiya', 'Saat'], [46330, '00123', 'A', 7.5]]), 'Veri');
  let yuklendi = 0;
  const t = await readImport(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { kind: SUPPORT_FIELDS, loadXLSX: async () => { yuklendi++; return XLSX; } });
  assert.equal(yuklendi, 1);
  const b = buildSupportRows(t.records, guessMapping(t.headers, SUPPORT_FIELDS), people, shifts, t.rowOffset, 'tr');
  assert.deepEqual(b.rows.map(r => [r.date, r.personId, r.hours]), [['2026-11-04', 'p1', 7.5]]);
});

test('arayüz CSV\'yi SheetJS\'e vermez; paket kopyası lib/ altında', () => {
  for (const f of ['../app/ui.tsx', '../app/bulk.tsx']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /XLSX\.read\(/, f);
    assert.match(src, /readImport\(/, f);
  }
  assert.match(readFileSync(new URL('../lib/ice-aktarma.mjs', import.meta.url), 'utf8'), /^\/\/ Ortak çatı paket 1: içe aktarma/);
});
