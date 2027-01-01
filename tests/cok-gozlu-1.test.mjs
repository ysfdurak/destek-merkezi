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

test('İngilizce kayıt listesinde sistem onayını veren "System"', async () => {
  const s = demoState();
  assert.ok(s.supports.some(r => r.source === 'auto' && r.decidedBy === 'Sistem'));
  await withEnglish('reports.mjs', ({ buildAll }) => {
    const sec = buildAll(s, { from: '2026-10-01', to: '2026-12-31', groupLevel: 1 }).flatMap(r => r.sections).find(x => x.columns.includes('Decision') && x.columns.includes('Recorded') || x.sheet === 'Record list');
    const i = sec.columns.indexOf('Decision'), ad = sec.rows.map(r => r[i]);
    assert.ok(i >= 0 && ad.includes('System'), String(new Set(ad)));
    assert.ok(!ad.includes('Sistem'));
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
    // Yazılan gerekçe kullanıcının verisidir, olduğu gibi kalır (1 Ocak 2027); geri kalanı çevrilir
    const gerekce = s.supports.flatMap(r => [r.cancelReason, r.reason, r.issueNote]).find(g => g && e.detail.endsWith(' · ' + g)) ?? '';
    const d = translateText(en, e.detail);
    assert.ok(d.endsWith(gerekce), d);
    assert.doesNotMatch(d.slice(0, d.length - gerekce.length), TR, e.detail);
  }
  for (const d of ['DST-0001 · önceki durum: Approved · değişen: record type, description', 'Timesheet · 9 satır'.replace('Timesheet', 'Puantaj'), '0 otomatik onay, 1 bildirim taslağı', '7 gün otomatik onay · 7 gün geriye dönük giriş'])
    assert.doesNotMatch(translateText(en, d), TR, d);
});

// M41, M64, M67: tarih üç biçimde (15 Ara, 2026-12-15, 15.12.2026), iletide ISO tarih, notta "1.9 gün".
test('M41/M64/M67 kişinin okuduğu tarih gg.aa.yyyy, ondalık virgül; iletide ISO tarih yok', async () => {
  const { dateText, dateTimeText, numText } = await import('../lib/domain.mjs');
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
  globalThis.__DIL = 'en';
  try { assert.equal(dateText('2026-12-15'), '15 Dec 2026'); assert.equal(numText(1.94), '1.9'); } finally { globalThis.__DIL = undefined; }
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
  for (const [text, q] of [['Okan Taş', 'okan tas'], ['Cengiz Bal', 'cengiz bal'], ['Kadir Özer', 'KADİR ÖZER'], ['İade kabul', 'iade'], ['Çağrı Öztürk', 'cagri ozturk']])
    assert.ok(fold(text).includes(fold(q)), text + ' / ' + q);
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /aramaMetni=birKez\(.*\?\.code\]\)\]\.join\(' '\)\)/, 'arama sicili de tarar');
});

// Excel biçimi: M29, M43, M69, M71, M81.
test('M29 kayıt listesinin kişi bazında sayfası: kişi başına satır, sicil ve tarihle', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const s = demoState();
  const f = { from: '2026-11-18', to: '2026-12-15' };
  const rep = buildReport('liste', s, f);
  const per = rep.sections.find(x => x.excelOnly);
  assert.ok(per, 'kişi bazında bölüm yok');
  assert.deepEqual(per.columns.slice(0, 4), ['Kayıt', 'Sicil', 'Personel', 'Tarih']);
  assert.equal(per.rows.length, rep.sections[0].rows.reduce((n, r) => n + r[rep.sections[0].columns.indexOf('Kişi')], 0));
  for (const row of per.rows) assert.ok(s.people.some(p => p.code === row[1] && p.name === row[2]), row.join(' | '));
  assert.match(readFileSync(new URL('../app/report-center.tsx', import.meta.url), 'utf8'), /if \(sec\.excelOnly\) return/, 'ekranda ve baskıda gösterilmez');
});

test('M43/M69/M81 Excel: matris toplamı, boş sayfada başlık, süzgeç ve bilgi sayfası', async () => {
  const XLSX = await import('xlsx');
  const { workbookOf, infoSheet } = await import('../lib/excel.mjs');
  const { buildReport } = await import('../lib/reports.mjs');
  const { dashboard, dashboardSheets } = await import('../lib/dashboard.mjs');
  const { applyAction } = await import('../lib/domain.mjs');
  const s = demoState();
  const f = { from: '2026-11-18', to: '2026-12-15' };
  const m = dashboardSheets(dashboard(s, f), { ...f, scope: 'Tümü', groupName: 'Bölüm', deptName: x => x })['Destek matrisi'];
  assert.equal(m.columns.at(-1), 'Toplam');
  for (const row of m.rows) assert.equal(row.at(-1), row.slice(1, -1).reduce((a, b) => a + b, 0));
  // Tek uyumsuz kayıt reddedilince "Uyumsuz - bölüm" sayfası boş kalıyordu (başlık bile yok).
  applyAction(s, s.users.find(u => u.id === 'u-sev'), 'decision', { id: s.supports.find(r => r.code === 'DST-0003').id, status: 'rejected', reason: 'Kişi izinliydi' }, now);
  const sec = buildReport('bolum', s, { from: '2026-12-09', to: '2026-12-15' }).sections.find(x => x.sheet.startsWith('Uyumsuz'));
  assert.equal(sec.rows.length, 0);
  const list = buildReport('liste', s, f).sections[0];
  const wb = XLSX.read(XLSX.write(workbookOf(XLSX, { Bilgi: infoSheet([['Rapor', 'Birim raporu'], ['Dönem', '18.11.2026 – 15.12.2026'], ['Boş', '']]), [sec.sheet]: { columns: sec.columns, rows: sec.rows }, Liste: { columns: list.columns, rows: list.rows } }), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['Bilgi', sec.sheet, 'Liste']);
  assert.deepEqual(XLSX.utils.sheet_to_json(wb.Sheets[sec.sheet], { header: 1 })[0], sec.columns, 'boş sayfada başlık');
  assert.deepEqual(XLSX.utils.sheet_to_json(wb.Sheets.Bilgi, { header: 1 }), [['Bilgi', 'Değer'], ['Rapor', 'Birim raporu'], ['Dönem', '18.11.2026 – 15.12.2026']]);
  assert.equal(wb.Sheets.Liste['!autofilter']?.ref, XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: list.rows.length, c: list.columns.length - 1 } }));
  assert.match(readFileSync(new URL('../app/report-center.tsx', import.meta.url), 'utf8'), /Seçili dönem ve filtrede kayıt yok\./);
});

test('M71 toplu destek şablonu: gerçek tarih hücresi, ertesi gün, açıklama sayfası', async () => {
  const XLSX = await import('xlsx');
  const { workbookOf, FORMATS } = await import('../lib/excel.mjs');
  const imp = await import('../lib/import.mjs');
  const s = demoState();
  const book = imp.supportTemplateBook(imp.supportTemplate('2026-12-15', 'A'), s.shifts);
  const wb = XLSX.read(XLSX.write(workbookOf(XLSX, book), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellNF: true });
  assert.deepEqual(wb.SheetNames, ['Veri', 'Açıklama']);
  const a2 = wb.Sheets.Veri.A2;
  assert.deepEqual([a2.t, a2.z], ['n', FORMATS.date]);
  assert.equal(imp.toDate(a2.v), '2026-12-16', 'örnek satır ertesi gün için');
  assert.match(XLSX.utils.sheet_to_csv(wb.Sheets['Açıklama']), /A, B, C/);
  // Değiştirilmeden yüklenen şablon yine "örnek satır" diye reddedilir (M21).
  const recs = XLSX.utils.sheet_to_json(wb.Sheets.Veri, { raw: true, defval: '' });
  const b = imp.buildSupportRows(recs, imp.guessMapping(Object.keys(recs[0]), imp.SUPPORT_FIELDS), s.people, s.shifts);
  assert.equal(b.rows.length, 0);
  assert.ok(b.errors.every(e => /örnek satır/i.test(e)), b.errors.join('\n'));
});

// Örnek alan: M26 işlem geçmişinde yalnız "Örnek çalışma alanı hazırlandı" vardı; M50 gece açılan alanda bugünün
// puantajı herkes için 18:30'a kadar "İşe geldi" diye hazırdı.
test('M26/M50 örnek alanın işlem geçmişi kararları izler; bugünün puantajı gün bitmeden gelmez', async () => {
  const { today, mismatches, scoped } = await import('../lib/domain.mjs');
  for (const at of [now, new Date('2026-12-15T22:40:00Z')]) {
    const s = demoState(at);
    const ev = (action, code) => s.events.some(e => e.action === action && e.detail.startsWith(code));
    for (const r of s.supports) {
      assert.ok(ev('Destek onaya gönderildi', r.code), r.code + ' gönderim');
      const was = r.status === 'cancelled' ? r.cancelledFrom : r.status;
      if (r.decidedAt && was === 'approved') assert.ok(ev(r.source === 'auto' ? 'Otomatik onay' : 'Destek onaylandı', r.code), r.code + ' onay');
      if (was === 'rejected') assert.ok(ev('Destek reddedildi', r.code), r.code + ' ret');
      if (r.status === 'cancelled') assert.ok(ev('Destek geri çekildi', r.code), r.code + ' geri çekme');
    }
    const times = s.events.map(e => e.time);
    assert.deepEqual(times, [...times].sort().reverse(), 'geçmiş yeniden eskiye');
    const ayse = s.users.find(u => u.id === 'u-top');
    assert.ok(scoped(s, ayse).events.length > 1, 'bölüm yetkilisi kendi işlemlerini görür');
    const d = today(at);
    assert.deepEqual(s.attendance.filter(a => a.date === d).map(a => [a.personId, a.status, a.label]), [['p2', 'absent', 'Yıllık izin']], at.toISOString());
    assert.equal(mismatches(s, s.supports.find(r => r.code === 'DST-0003'))[0]?.code, 'absent', 'uyumsuzluk örneği sürer');
  }
});

// Sözlüğe kısa sözcük eklemek derlemede koddaki aynı dizgiyi de çevirir: "personel" anahtarı İngilizce arayüzde rapor
// kimliğini 'staff' yaptı, adresteki "rapor=personel" dil değişince Dönem özetine döndü (bu düzeltme turunda yakalandı).
// Rapor kimlikleri, ekran adresleri ve içe aktarma eş adları sözlükte anahtar olamaz. Önceden eklenmiş dört eş ad
// ("gün", "başlangıç", "bitiş", "saat") ayrıca soruldu; listeye yenisi eklenmesin.
test('Sözlük kod kimliklerini (rapor, adres, içe aktarma eş adı) çevirmez', async () => {
  const { REPORTS } = await import('../lib/reports.mjs');
  const { SLUGS } = await import('../lib/route.mjs');
  const { FIELDS, SUPPORT_FIELDS } = await import('../lib/import.mjs');
  const known = new Set(['gün', 'başlangıç', 'bitiş', 'saat']);
  const ids = [...REPORTS.map(r => r.id), ...Object.values(SLUGS).filter(Boolean), ...[...FIELDS.attendance, ...SUPPORT_FIELDS].flatMap(f => f.aliases).filter(a => !known.has(a))];
  assert.deepEqual(ids.filter(k => Object.hasOwn(en, k)), []);
});
