// Çok gözlü tarama (iki incelemeci + doğrulayıcı), 15 Aralık 2026: ciddiyet 1 bulgularının koruma testleri.
// Arayüzde görülenler tests/yuk/test_senaryo.py içinde (gerçek Chromium).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { seed, sampleHistory, runRules } from '../lib/domain.mjs';
import { translateText } from '../lib/i18n/translate.mjs';
import { donustur } from '../ceviri/donustur.mjs';

const now = new Date('2026-12-15T10:00:00Z');
const en = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const TR = /[çğıöşüÇĞİÖŞÜ]/;
function demoState(at = now) {
  const s = seed('owner', 'demo@ornek.test', at);
  sampleHistory(s, at);
  runRules(s, { id: null, name: 'Sistem' }, at);
  return s;
}

// lib/ altındaki bir modülü derlemedeki çeviriyle (ceviri/donustur.mjs) İngilizce derler; çalışma anı app/i18n.js ile
// aynı: __tt kalıbı doldururken değeri 1 olan sayıdan sonraki çoğul ismi tekile çevirir.
async function withEnglish(file, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'destek-en-'));
  const lib = new URL('../lib/', import.meta.url);
  try {
    const runtime = path.join(dir, 'rt.mjs');
    writeFileSync(runtime, `import { fill, singularize } from '${new URL('i18n/translate.mjs', lib).href}';\nconst D = ${JSON.stringify(en)};\nexport const __t = s => Object.hasOwn(D, s) ? D[s] : s;\nexport const __tt = (k, ...v) => Object.hasOwn(D, k) ? fill(D[k], v) : k.replace(/\\{(\\d+)\\}/g, (m, i) => String(v[+i]));\nexport const __tn = (n, s) => String(n).trim() === '1' ? singularize(__t(s)) : __t(s);\nexport const __L = () => 'en-GB';\n`);
    const code = donustur(readFileSync(new URL(file, lib), 'utf8'), new Set(Object.keys(en)), pathToFileURL(runtime).href)
      .replace(/from '\.\/([\w-]+\.mjs)'/g, (m, f) => `from '${new URL(f, lib).href}'`);
    const out = path.join(dir, file.replace('.mjs', '.en.mjs'));
    writeFileSync(out, code);
    globalThis.__DIL = 'en';
    globalThis.__tVeri = x => translateText(en, x);
    return await fn(await import(pathToFileURL(out).href));
  } finally {
    globalThis.__DIL = undefined;
    globalThis.__tVeri = undefined;
    rmSync(dir, { recursive: true, force: true });
  }
}

// M7, M35, M36: Türkçe açılan alan İngilizceye geçince raporlarda "Giver bölüm", "Bölüms", "Mismatched - bölüm";
// İngilizce sayfa adları 31 karakterde kesiliyordu ("Giver → receiver (finalised rec"); "median 1 days".
test('M7/M36 İngilizce raporlarda düzey adları çevrilir, sayfa adları kesilmez', async () => {
  const s = demoState();
  assert.deepEqual(s.settings.orgLevels, ['Bölüm', 'Müdürlük', 'Direktörlük'], 'alan Türkçe açıldı');
  await withEnglish('reports.mjs', ({ buildAll }) => {
    for (const groupLevel of [1, 2, 3]) {
      const sheets = [];
      for (const rep of buildAll(s, { from: '2026-11-18', to: '2026-12-15', groupLevel })) {
        assert.doesNotMatch(rep.title + rep.subtitle, /bölüm|müdürlük|direktörlük/i, rep.kind);
        for (const sec of rep.sections) {
          const where = rep.kind + ' / ' + sec.title;
          assert.doesNotMatch(sec.sheet, TR, where);
          assert.ok(sec.sheet.length <= 31, where);
          assert.doesNotMatch(sec.title + ' ' + sec.columns.join(' '), /bölüm|müdürlük|direktörlük/i, where);
          sheets.push(sec.sheet);
        }
      }
      assert.ok(sheets.includes('Giver-receiver matrix') && sheets.includes('Entry delay'), sheets.join(', '));
      assert.ok(!sheets.some(n => /\($|\(finalised rec|day → day/.test(n)), 'kesilmiş sayfa adı: ' + sheets.join(', '));
    }
  });
});

test('M35 İngilizcede 1 sonrası tekil, saat birimi "h"', () => {
  assert.equal(translateText(en, 'Ortalama 1,9 gün, ortanca 1 gün. Planlanan kayıtlar hariç.'), 'Average 1,9 days, median 1 day. Planned records excluded.');
  // Onay kutusu kartı: "3:45 sa · 1 kişi"
  const { fill } = { fill: (k, ...v) => translateText(en, k.replace(/\{(\d+)\}/g, (m, i) => v[+i])) };
  assert.equal(fill('{0} sa · {1} kişi', '3:45', 1), '3:45 h · 1 person');
  assert.equal(fill('{0} sa · {1} kişi', '7:30', 2), '7:30 h · 2 people');
  assert.equal(en[' sa'], ' h');
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /`\$\{sa\} sa · \$\{r\.personIds\.length\} kişi`/);
});

// M8, M72: işlem geçmişi İngilizce arayüzde Türkçe; Türkçe girdilerde iç kodlar ("önceki durum: approved",
// "attendance · 9 satır").
test('M8/M72 işlem geçmişindeki saklanan metinler sözlükte; ekranda iç kod görünmez', () => {
  const s = demoState();
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /const x=eventLine\(e\)/, 'geçmiş satırı eventLine ile yazılır');
  for (const e of s.events) {
    assert.doesNotMatch(translateText(en, e.action), TR, e.action);
    assert.doesNotMatch(translateText(en, e.detail), TR, e.detail);
  }
  for (const d of ['DST-0001 · önceki durum: Approved · değişen: record type, description', 'Timesheet · 9 satır'.replace('Timesheet', 'Puantaj'), '0 otomatik onay, 1 bildirim taslağı', '7 gün otomatik onay · 7 gün geriye dönük giriş'])
    assert.doesNotMatch(translateText(en, d), TR, d);
});

// M41, M64, M67: tarih üç biçimde (15 Ara, 2026-12-15, 15.12.2026), iletide ISO tarih, notta "1.9 gün".
test('M41/M64/M67 kişinin okuduğu tarih gg.aa.yyyy, ondalık virgül; iletide ISO tarih yok', async () => {
  const { dateText, dateTimeText, numText, applyAction } = await import('../lib/domain.mjs');
  const { display } = await import('../lib/excel.mjs');
  const { buildReport } = await import('../lib/reports.mjs');
  assert.equal(dateText('2026-12-15'), '15.12.2026');
  assert.equal(dateTimeText('2026-12-15T07:30'), '15.12.2026 07:30');
  assert.equal(numText(1.94), '1,9');
  assert.equal(display({ type: 'date', value: '2026-12-15' }), '15.12.2026');
  const s = demoState();
  const rep = buildReport('gecikme', s, { from: '2026-11-18', to: '2026-12-15' });
  assert.match(rep.subtitle, /^18\.11\.2026 – 15\.12\.2026/);
  assert.doesNotMatch(rep.sections[0].note, /\d\.\d gün/, rep.sections[0].note);
  const mm = buildReport('uyumsuz', s, { from: '2026-11-18', to: '2026-12-15' });
  for (const row of mm.sections[1].rows) assert.doesNotMatch(row[1], /\d{4}-\d{2}-\d{2}/, row[1]);
  // Aynı kişiye aynı gün ikinci kayıt: ileti gg.aa.yyyy
  const r = s.supports.find(x => x.code === 'DST-0001');
  assert.throws(() => applyAction(s, s.users[0], 'support', { fromDept: r.fromDept, toDept: r.toDept, personIds: r.personIds, start: r.start.slice(0, 10) + 'T20:00', end: r.start.slice(0, 10) + 'T21:00', breakMinutes: 0, realized: false, note: '' }, now),
    e => e.message.includes(dateText(r.start) + ' tarihinde') && !/\d{4}-\d{2}-\d{2}/.test(e.message));
  globalThis.__DIL = 'en';
  try { assert.equal(dateText('2026-12-15'), '15/12/2026'); assert.equal(numText(1.94), '1.9'); } finally { globalThis.__DIL = undefined; }
});

// Metin ve etiketler: M40, M42, M51, M61, M65, M76.
test('M40/M42/M51 rapor adları ve sütun adları ne saydığını söyler', async () => {
  const { buildReport, REPORTS } = await import('../lib/reports.mjs');
  const { dashboard } = await import('../lib/dashboard.mjs');
  const s = demoState();
  const f = { from: '2026-11-18', to: '2026-12-15' };
  const bolum = buildReport('bolum', s, f);
  assert.equal(bolum.title, REPORTS.find(r => r.id === 'bolum').name, 'kart ve önizleme aynı ad');
  const gunluk = buildReport('ozet', s, f).sections.find(x => x.title === 'Güne göre');
  assert.ok(gunluk.columns.includes('Destek veren kişi (ret ve iptal hariç)'), gunluk.columns.join(', '));
  assert.deepEqual(dashboard(s, f).mismatch.byCode.map(x => x.code), ['absent', 'outside', 'shift', 'exceeds']);
  assert.match(readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8'), /puantajda başka vardiyada görünen kişiye vardiyalı destek/);
});

test('M61 yöneticiye kapalı dönem iletisi ne yapacağını söyler', async () => {
  const { applyAction } = await import('../lib/domain.mjs');
  const s = demoState();
  const p = { fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: '2026-11-02T09:00', end: '2026-11-02T12:00', breakMinutes: 0, realized: true, note: '' };
  assert.throws(() => applyAction(s, s.users[0], 'support', p, now), /Dönem yönetiminden/);
  assert.throws(() => applyAction(s, s.users.find(u => u.id === 'u-top'), 'support', p, now), /Adminin dönem açması gerekiyor/);
});

test('M65 puantaj içe aktarmada R kodu ve "Net Saat" sütunu tanınır', async () => {
  const { guessStatus, guessMapping } = await import('../lib/import.mjs');
  for (const k of ['R', 'RP', 'Mİ', 'RT']) assert.equal(guessStatus(k), 'absent', k);
  assert.equal(guessStatus('N'), 'present');
  assert.equal(guessMapping(['Sicil', 'Tarih', 'Kod', 'Giriş', 'Çıkış', 'Net Saat'], 'attendance').hours, 'Net Saat');
  assert.equal(guessMapping(['Sicil', 'Tarih', 'Kod', 'Giriş Saati', 'Çıkış Saati'], 'attendance').hours, '');
});

test('M76 arama Türkçe harf ve büyük/küçük harf farkını katlar', async () => {
  const { fold } = await import('../lib/domain.mjs');
  for (const [text, q] of [['Bora Şahin', 'bora sahin'], ['Selin Aydın', 'Selin aydin'], ['Selin Aydın', 'SELİN AYDIN'], ['İade kabul', 'iade'], ['Çağrı Öztürk', 'cagri ozturk']])
    assert.ok(fold(text).includes(fold(q)), text + ' / ' + q);
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /person\(id\)\?\.code\]\)\]\.join\(' '\)\)\.includes\(fold\(search\)\)/, 'arama sicili de tarar');
});
