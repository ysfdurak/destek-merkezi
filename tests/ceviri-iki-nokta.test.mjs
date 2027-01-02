// İçinde iki nokta geçen satır hatası İngilizcede yarı Türkçe kalıyordu: "Row 2: Bilinmeyen sicil: 55" (1 Ocak 2027). "Satır {0}: {1}"
// kalıbı son iki noktadan bölünüyor, koddaki 'Bilinmeyen sicil: ' + sicil birleşimi sözlükte hiç aranmıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction, seed } from '../lib/domain.mjs';
import { fill, translateText } from '../lib/i18n/translate.mjs';

const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const cevir = s => translateText(EN, s);
const BASLIK = ['2 satırda hata var, hiçbir kayıt değiştirilmedi.', cevir('2 satırda hata var, hiçbir kayıt değiştirilmedi.')];
// Kullanıcı verisi: sözlükte olmayan, iki noktalı ve sözlükte anahtarı olan (çevrilmemeli) değerler
const VERI = ['55', 'A: B', 'Onaylandı', 'X-1 (yedek)'];

test('katalogdaki iki noktalı bütün iletiler satır hatası içinde de tam çevrilir', () => {
  const anahtarlar = Object.keys(EN).filter(k => k.includes(':'));
  let denenen = 0;
  for (const k of anahtarlar) {
    if (/^\s/.test(k)) continue;   // kayıt ayrıntısının ara parçası (" · önceki durum: "), iletinin başı olamaz
    const ornek = [];
    if (/\{\d+\}/.test(k)) { const d = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']; ornek.push([fill(k, d), fill(EN[k], d)]); }
    else if (Object.hasOwn(EN, k + '{0}')) continue;   // aynı ileti yer tutuculu kalıbıyla yukarıda deneniyor
    else if (/(: |\()$/.test(k)) for (const d of VERI) { const s = k.endsWith('(') ? ')' : ''; ornek.push([k + d + s, EN[k] + d + s]); }
    else ornek.push([k, EN[k]]);
    for (const [tr, en] of ornek) {
      assert.equal(cevir(tr), en, tr);
      if (tr.includes('\n')) continue;
      assert.equal(cevir('Satır 7: ' + tr), 'Row 7: ' + en, 'Satır 7: ' + tr);
      assert.equal(cevir(BASLIK[0] + '\nSatır 7: ' + tr + '\nSatır 8: ' + tr), BASLIK[1] + '\nRow 7: ' + en + '\nRow 8: ' + en, tr);
      denenen++;
    }
  }
  assert.ok(anahtarlar.length > 60 && denenen > 60, `${anahtarlar.length} / ${denenen}`);
});

test('kişi adıyla başlayan iletiler satır hatası içinde de tam çevrilir', () => {
  for (const k of Object.keys(EN)) {
    if (!/\{\d+\}/.test(k) || k.includes('\n')) continue;
    const d = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'];
    assert.equal(cevir('Satır 7: ' + fill(k, d)), 'Row 7: ' + fill(EN[k], d), k);
  }
});

test('parantezli parça ve eki çevrilir, kullanıcının verisi olduğu gibi kalır', () => {
  assert.equal(cevir('Satır 2: Bilinmeyen sicil: 55'), 'Row 2: Unknown staff ID: 55');
  assert.equal(cevir('Satır 2: Bilinmeyen vardiya: Onaylandı'), 'Row 2: Unknown shift: Onaylandı');
  assert.equal(cevir('Satır 2: Tarih geçersiz (32.13.2026).'), 'Row 2: Invalid date (32.13.2026).');
  assert.equal(cevir('Satır 2: Bilinmeyen sicil: boş'), 'Row 2: Unknown staff ID: empty');
  for (const s of ['Kullanıcının notu: yarın gel', 'Satırı olmayan yazı (x)', '55: 66']) assert.equal(cevir(s), s);
});

// Vardiya adı "Onaylandı" iken ileti "(Approved), support on Draft shift" oluyordu (1 Ocak 2027).
test('kalıba gelen ad sözlükte olsa da hiçbir kalıpta çevrilmez; yalnız satır iletisi ve parametre adı çevrilir', () => {
  assert.equal(cevir('Puantajda başka vardiyada (Onaylandı), destek Taslak vardiyasında'), 'On a different shift in the timesheet (Onaylandı), support on Taslak shift');
  assert.equal(cevir('Satır 2: Onaylandı için aynı saatlerde başka bir destek kaydı var (Taslak).'), 'Row 2: Onaylandı already has another support record at the same time (Taslak).');
  assert.equal(cevir('DST-1 · Onaylandı'), 'DST-1 · Onaylandı', 'ret gerekçesi');
  assert.equal(cevir('Onaylandı · yetki değişmedi'), 'Onaylandı · permissions unchanged');
  const AD = ['Onaylandı', 'Taslak', 'Toplama', 'Bilinmeyen sicil: 5'];
  for (const ad of AD) assert.notEqual(cevir(ad), ad, ad + ' sözlükte olmalı, yoksa deneme bir şey göstermez');
  const bizim = { 'Satır {0}: {1}': 1, '{0} {1}–{2} arasında olmalı.': 0, 'yeni: {0} · kapsam: {1}': 0, '{0} · kapsam: {1}': 0, '{0} (pasif)': 0 };
  let denenen = 0;
  for (const k of Object.keys(EN)) {
    const yer = [...new Set([...k.matchAll(/\{(\d+)\}/g)].map(m => +m[1]))];
    for (const no of yer) for (const ad of AD) {
      if (bizim[k] === no) continue;
      // Birden çok yer tutucuda boşluklu adın nerede bittiği, metnin başında 'Bilinmeyen sicil: ' ile iletinin kendisi ayırt edilemez
      if (ad.includes(':') && (yer.length > 1 || k.startsWith('{'))) continue;
      const d = yer.map(i => 'Q' + i); d[no] = ad;
      if (EN[fill(k, d)] !== undefined) continue;   // doldurulmuş hâli başlı başına sözlükte
      assert.equal(cevir(fill(k, d)), fill(EN[k], d), k);
      denenen++;
    }
  }
  assert.ok(denenen > 400, String(denenen));
  // Yetki geçmişi: rol bizim sözümüz, bölüm adı kullanıcının
  assert.equal(cevir('yeni: Bölüm yetkilisi (pasif) · kapsam: Onaylandı'), 'new: ' + EN['Bölüm yetkilisi'] + ' (inactive) · scope: Onaylandı');
  assert.equal(cevir('Hatırlatma zamanı (saat) 1–90 arasında olmalı.'), EN['Hatırlatma zamanı (saat)'] + ' must be between 1 and 90.');
});

test('puantaj dosyasının bütün satır hataları sunucudan tam İngilizce döner', () => {
  const s = seed('o', 'o@f.test', new Date('2026-12-01T10:00:00Z')), u = s.users.find(x => x.id === 'o'), code = s.people[0].code;
  const sat = x => ({ code, date: '2026-11-02', status: 'present', hours: 8, ...x });
  const rows = [null, sat({ date: 'x' }), sat({ date: undefined }), sat({ code: 'ÖRNEK-1' }), sat({ code: 'QQ' }), sat({ code: null }), sat({ status: 'z' }), sat({ start: '2026-11-02T08:00' }),
    sat({ start: '2026-11-02T08:00', end: '2026-11-04T08:00' }), sat({ shift: 'QQ' }), sat({ hours: 30, date: '2026-11-03' }), sat({ start: '2026-11-05T08:00', end: '2026-11-05T09:00', date: '2026-11-05' }), sat({}), sat({})];
  let ileti = '';
  try { applyAction(s, u, 'import', { kind: 'attendance', rows }); } catch (e) { ileti = e.message; }
  const satirlar = cevir(ileti).split('\n');
  assert.ok(satirlar.length > 10, ileti);
  for (const x of satirlar) assert.doesNotMatch(x.replace('ÖRNEK', ''), /[çğışöüİ]|Satır|sicil|Durum|Tarih/, x);
});
