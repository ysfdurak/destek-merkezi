// İngilizce arayüz gerçek dosyalarla (22 Aralık 2026): şablon, dışa aktarma, ABD tarihi ve çevrilmemiş birimler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { attendanceTemplate, supportTemplate, supportTemplateBook, guessMapping, guessStatus, buildRows, dateOrder, SUPPORT_FIELDS } from '../lib/import.mjs';
import { cell, display } from '../lib/excel.mjs';
import { dateText } from '../lib/domain.mjs';
import { candidates } from '../ceviri/ortak.mjs';
import { toJs } from '../ceviri/donustur.mjs';
import { translateText } from '../lib/i18n/translate.mjs';

const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const inEnglish = fn => { globalThis.__DIL = 'en'; try { return fn(); } finally { globalThis.__DIL = undefined; } };
const TR = /[çğıöşüÇĞİÖŞÜ]/;

test('İngilizce şablonun başlıkları İngilizce ve geri yüklenince bütün alanlar eşlenir', () => inEnglish(() => {
  const att = Object.keys(attendanceTemplate('2026-12-15')[0]), sup = Object.keys(supportTemplate('2026-12-15', 'A')[0]);
  for (const h of [...att, ...sup, ...Object.keys(supportTemplateBook(supportTemplate('2026-12-15', 'A')))]) assert.doesNotMatch(h, TR);
  assert.deepEqual(att, ['Staff ID', 'Date', 'Status', 'Start', 'End', 'Working time']);
  const m = guessMapping(att, 'attendance');
  assert.deepEqual([m.code, m.date, m.status, m.start, m.end, m.hours], att);
  const b = guessMapping(sup, SUPPORT_FIELDS);
  assert.deepEqual([b.date, b.code, b.shift, b.hours], sup);
}));

test('İngilizce Excel ve ekranda tarih ay adıyla, sayı İngiliz yazımıyla', () => {
  inEnglish(() => {
    assert.equal(cell({ type: 'date', value: '2026-03-02' }).z, 'd mmm yyyy');
    assert.equal(cell({ type: 'datetime', value: '2026-03-02T07:30' }).z, 'd mmm yyyy hh:mm');
    assert.equal(dateText('2026-03-02'), '2 Mar 2026');
    assert.equal(display(1250.5), '1,250.5');
  });
  assert.equal(cell({ type: 'date', value: '2026-03-02' }).z, 'dd.mm.yyyy');
  assert.equal(display(1250.5), '1.250,5');
});

test('ABD dökümü: ayın ilk 12 günü sütunun kendi kanıtıyla okunur; kanıt yoksa ya da çelişiyorsa bildirilir', () => {
  const read = dates => buildRows(dates.map(d => ({ 'Staff ID': '00123', Date: d, Status: 'Present' })), { code: 'Staff ID', date: 'Date', status: 'Status' }, 'attendance', { present: 'present' }, 2, 'en');
  assert.equal(dateOrder(['11/02/2026', '11/25/2026']), 'mdy');
  assert.equal(dateOrder(['02/11/2026', '25/11/2026']), 'dmy');
  assert.equal(dateOrder(['25/11/2026', '11/25/2026']), '');
  const us = read(['11/02/2026', '11/25/2026']);
  assert.deepEqual(us.errors, []);
  assert.deepEqual(us.rows.map(r => r.date), ['2026-11-02', '2026-11-25']);
  assert.match(read(['11/02/2026', '11/03/2026']).errors[0], /Tarih belirsiz/);
});

test('süre birimi "sa" geçen her arayüz metni sözlükte (kısa olduğu için genel taramadan kaçıyordu)', () => {
  const miss = [];
  for (const d of ['app', 'lib']) for (const f of readdirSync(new URL('../' + d, import.meta.url)).filter(x => /\.(tsx|mjs)$/.test(x))) {
    const url = new URL(`../${d}/${f}`, import.meta.url);
    for (const it of candidates(toJs(readFileSync(url, 'utf8'), f))) if (/(^|[\s}])sa(?![\p{L}\d_-])/u.test(it.key) && EN[it.key] === undefined) miss.push(f + ': ' + it.key);
  }
  assert.deepEqual(miss, []);
});

test('Türkçe harf taşımayan Türkçe metnin de İngilizcesi var ("· Reddedilen", " · Karar: ")', () => {
  // Sözlüğün Türkçe yanında geçip İngilizce yanında hiç geçmeyen sözcük Türkçedir (İvme'nin denetimi böyle metinleri atlayıp
  // "eksik yok" diyordu; burada da dört metin İngilizce ekranda Türkçe kalmıştı, 1 Ocak 2027). Küçük harfli tek sözcük kod sayılır.
  const sozcuk = s => s.toLocaleLowerCase('tr').match(/[a-zçğıöşü]{3,}/g) || [];
  const ing = new Set(Object.values(EN).flatMap(v => String(v).toLowerCase().match(/[a-z]{3,}/g) || []));
  const turkce = new Set(Object.keys(EN).flatMap(sozcuk).filter(k => !ing.has(k)));
  // Kod: biçim adları, içe aktarılan eski durum kodu. ortak-* ve ice-aktarma iki dilini kendi taşır.
  const kod = new Set(['panel talep', 'panel son-karar', 'kart-tablo uyumsuz', 'MAL']);
  const miss = [];
  for (const d of ['app', 'lib']) for (const f of readdirSync(new URL('../' + d, import.meta.url)).filter(x => /\.(tsx|mjs)$/.test(x) && !/^(ortak-|ice-aktarma\.)/.test(x))) {
    for (const it of candidates(toJs(readFileSync(new URL(`../${d}/${f}`, import.meta.url), 'utf8'), f))) {
      const k = it.key.trim();
      if (EN[it.key] !== undefined || kod.has(k) || k.startsWith('/') || !(/\s|^[^\p{L}]/u.test(k) || /^[A-ZÇĞİÖŞÜ]/.test(k))) continue;
      if (sozcuk(k).some(x => turkce.has(x))) miss.push(f + ': ' + it.key);
    }
  }
  assert.deepEqual(miss, []);
  const yetki = translateText(EN, 'yeni: Bölüm yetkilisi · kapsam: Cold Room');
  assert.equal(yetki, 'new: ' + EN['Bölüm yetkilisi'] + ' · scope: Cold Room', 'sunucudan gelen işlem kaydı');
});
