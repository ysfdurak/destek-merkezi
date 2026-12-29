// Çok gözlü tarama (iki incelemeci + doğrulayıcı), 15 Aralık 2026: doğrulanmış hataların koruma testleri.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, sampleHistory, runRules, applyAction, due } from '../lib/domain.mjs';

const now = new Date('2026-12-15T10:00:00Z');

test('M1 otomatik onay işlem geçmişinde düğmeye basana değil Sisteme yazılır', () => {
  const s = seed('owner', 'owner@example.com', now);
  const admin = s.users[0];
  applyAction(s, admin, 'rules', {}, now);
  const auto = s.events.filter(e => e.action === 'Otomatik onay');
  assert.ok(auto.length >= 1);
  for (const e of auto) assert.deepEqual([e.user, e.userId], ['Sistem', null]);
  assert.equal(s.events.find(e => e.action === 'Kurallar çalıştırıldı').user, admin.name);
});

// M2, M3, M4: örnek alanın karar bilgisi tutarsızdı (karar vereni olmayan karar, kişiye yazılmış ve süresinden
// önce tarihli sistem onayı, girişten önce onaya gönderilmiş kayıt). Örnek tarihe bağlı üretildiği için birçok
// ardışık günde ve gece yarısına yakın saatlerde denenir (hata defteri: tarihle tohumlanan demo verisi).
function demoState(at) {
  const s = seed('owner', 'demo@ornek.test', at);
  sampleHistory(s, at);
  runRules(s, { id: null, name: 'Sistem' }, at); // demo alanı açılınca kurallar çalışır (M1)
  return s;
}
const moments = [];
for (let d = 0; d < 45; d++) for (const h of ['T21:40:00Z', 'T06:15:00Z', 'T14:50:00Z']) moments.push(new Date(Date.parse('2026-11-20' + h) + d * 864e5));

test('M2/M3/M4 örnek alanda her karar karar verenle, tutarlı zamanla kaydedilir', () => {
  for (const at of moments) {
    const s = demoState(at);
    for (const r of s.supports) {
      const where = r.code + ' @ ' + at.toISOString();
      assert.ok(Date.parse(r.submittedAt) >= Date.parse(r.createdAt), 'onaya gönderim girişten önce: ' + where);
      if (!['approved', 'rejected'].includes(r.status)) continue;
      assert.ok(r.decidedAt && r.decidedBy, 'karar vereni/zamanı yok: ' + where);
      assert.ok(Date.parse(r.decidedAt) >= Date.parse(r.submittedAt), 'karar gönderimden önce: ' + where);
      assert.ok(Date.parse(r.decidedAt) <= at.getTime(), 'karar gelecekte: ' + where);
      if (r.source === 'auto') {
        assert.equal(r.decidedBy, 'Sistem', 'sistem onayı kişiye yazılmış: ' + where);
        assert.ok(Date.parse(r.decidedAt) >= due(s, r).getTime(), 'sistem onayı süresinden önce: ' + where);
      } else {
        const u = s.users.find(x => x.id === r.decidedById);
        assert.ok(u && u.name === r.decidedBy && u.deptIds.includes(r.toDept), 'karar veren karşı bölüm yetkilisi değil: ' + where);
      }
    }
  }
});

test('M3 onay süresi raporu karar verilen her kaydı sayar; dışarıda bıraktığını söyler', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const { today, addDays } = await import('../lib/domain.mjs');
  const at = new Date('2026-12-15T01:45:00Z');
  const s = demoState(at);
  const filters = { from: addDays(today(at), -27), to: today(at) };
  const section = rep => rep.sections.find(x => x.sheet === 'Onay süresi');
  const rows = section(buildReport('gecikme', s, filters)).rows;
  const decided = s.supports.filter(r => ['approved', 'rejected'].includes(r.status) && r.start.slice(0, 10) >= filters.from && r.start.slice(0, 10) <= filters.to).length;
  assert.equal(rows.reduce((a, r) => a + r[1], 0), decided);
  // Karar zamanı eksik kayıt varsa sessizce düşmez: not bunu söyler.
  const broken = structuredClone(s);
  const r = broken.supports.find(x => x.status === 'approved');
  delete r.decidedAt;
  assert.match(section(buildReport('gecikme', broken, filters)).note, /karar zamanı olmayan 1 kayıt hariç/i);
});

// M18: yazdırılan "Destek kayıt listesi" A4 yatayda sağ sütunları (Durum, Sınıf, Girildi, Karar, Gerekçe) kesiyordu:
// 20 sütun, ekrandaki white-space:nowrap ile 2074 px genişliğindeydi (sayfa 1032 px). Chromium'da ölçüldü; bu test
// sığdıran iki kuralı korur: üst birim sütunları baskıda gizlenir, baskıda hücre metni kayar ve küçük yazıyla basılır.
test('M18 kayıt listesi baskıda üst birim sütunlarını gizler ve tablo sayfaya sığacak biçimde kayar', async () => {
  const { readFileSync } = await import('node:fs');
  const { buildReport } = await import('../lib/reports.mjs');
  const s = seed('owner', 'demo@ornek.test', now);
  sampleHistory(s, now);
  const sec = buildReport('liste', s, { from: '2026-11-18', to: '2026-12-15' }).sections[0];
  const hidden = sec.printHide.map(i => sec.columns[i]);
  assert.deepEqual(hidden.sort(), ['Alan direktörlük', 'Alan müdürlük', 'Veren direktörlük', 'Veren müdürlük'].sort());
  assert.ok(sec.columns.length - hidden.length <= 16);
  assert.match(sec.printNote, /Excel/);
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  const print = css.slice(css.indexOf('@media print'));
  assert.match(print, /\.print-root table\{white-space:normal\}/);
  assert.match(print, /\.print-root table\.wide\{font-size:7\.5pt\}/);
  const view = readFileSync(new URL('../app/report-center.tsx', import.meta.url), 'utf8');
  assert.match(view, /<ReportView key=\{r\.kind\} report=\{r\} print \/>/, 'yazdırma görünümü print kipinde çizilmeli');
});

// M21: puantaj şablonu bugünün tarihli ve gerçek sicilli (1001, 1003, 1002) örnek satırlar içeriyordu; değiştirilmeden
// yüklenince Cengiz Bal'ın 07:30–18:30 puantajı "3,5 sa" oldu, Mert "İzinli" oldu. Örnek satırlar artık açıkça
// ÖRNEK sicilli ve içe aktarmada (tarayıcı ve sunucu) reddedilir.
test('M21 şablondaki örnek satırlar gerçek puantajı ezemez', async () => {
  const { readFileSync } = await import('node:fs');
  const imp = await import('../lib/import.mjs');
  const s = seed('owner', 'demo@ornek.test', now);
  const tpl = imp.attendanceTemplate('2026-12-15');
  assert.ok(tpl.length >= 2);
  for (const row of tpl) assert.ok(!s.people.some(p => p.code === row.Sicil), 'şablonda gerçek sicil: ' + row.Sicil);
  const headers = Object.keys(tpl[0]);
  const { rows, errors } = imp.buildRows(tpl, imp.guessMapping(headers, 'attendance'), 'attendance');
  assert.equal(rows.length, 0);
  assert.equal(errors.length, tpl.length);
  assert.ok(errors.every(e => /örnek satır/i.test(e)), errors.join('\n'));
  // Sunucu da (Access, API) örnek sicili kabul etmez; personel tanımında ÖRNEK sicilli biri olsa bile.
  s.people.push({ id: 'px', code: 'ÖRNEK-1', name: 'Örnek', deptId: 'TOP', active: true });
  const before = structuredClone(s.attendance);
  assert.throws(() => applyAction(s, s.users[0], 'import', { kind: 'attendance', rows: [{ code: 'ÖRNEK-1', date: '2026-12-15', status: 'present' }] }, now), /örnek satır/i);
  assert.deepEqual(s.attendance, before);
  // Toplu destek şablonu da gerçek sicil taşımaz.
  const bulk = imp.supportTemplate('2026-12-15', 'A');
  const b = imp.buildSupportRows(bulk, imp.guessMapping(Object.keys(bulk[0]), imp.SUPPORT_FIELDS), s.people, s.shifts);
  assert.equal(b.rows.length, 0);
  assert.ok(b.errors.every(e => /örnek satır/i.test(e)), b.errors.join('\n'));
  // Arayüz şablonu bu işlevlerden indirir.
  assert.match(readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8'), /download\(fileText\('puantaj-sablon\.xlsx','attendance-template\.xlsx'\),attendanceTemplate\(today\(\)\)\)/);
  assert.match(readFileSync(new URL('../app/bulk.tsx', import.meta.url), 'utf8'), /download\(fileText\('toplu-destek-sablon\.xlsx', 'bulk-support-template\.xlsx'\), supportTemplateBook\(supportTemplate\(today\(\), shifts\[0\]\?\.id \?\? ''\), shifts\)\)/);
});

// M30: uyumsuz kayıt reddedilince uyumsuzluk raporu kendisiyle ve dönem özetiyle çelişiyordu: türe göre tablo
// "İşe gelmediği gün 0", liste aynı kaydı "Açık · Reddedildi", dönem özeti "0 / 0" diyordu.
test('M30 reddedilen uyumsuz kayıt raporda, türe göre tabloda ve dönem özetinde aynı ele alınır', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const { mismatches } = await import('../lib/domain.mjs');
  const s = seed('owner', 'demo@ornek.test', now);
  sampleHistory(s, now);
  const r = s.supports.find(x => x.code === 'DST-0003');
  assert.equal(mismatches(s, r)[0].code, 'absent');
  applyAction(s, s.users.find(u => u.id === 'u-sev'), 'decision', { id: r.id, status: 'rejected', reason: 'Kişi izinliydi' }, now);
  const filters = { from: '2026-11-18', to: '2026-12-15' };
  const rep = buildReport('uyumsuz', s, filters);
  const byType = Object.fromEntries(rep.sections[0].rows);
  const list = rep.sections[1].rows;
  assert.ok(!list.some(row => row[0] === 'DST-0003' && /^Açık/.test(row[7])), 'reddedilen kayıt "Açık" listelenmemeli');
  const counted = list.filter(row => !/^İptal/.test(row[7]));
  const fragment = { 'İşe gelmediği gün': 'İşe gelmediği gün', 'Puantaj saatleri dışında': 'puantaj aralığı dışında', 'Çalışma süresini aşan': 'aşıyor', 'Farklı vardiya': 'başka vardiyada' };
  for (const [label, n] of Object.entries(byType)) assert.equal(counted.filter(row => row[6].includes(fragment[label])).length, n, label);
  const ozet = Object.fromEntries(buildReport('ozet', s, filters).sections[0].rows);
  const [open, total] = [ozet['Uyumsuz destek (açık)'], ozet['Uyumsuz destek (toplam)']];
  assert.equal(counted.length, total, 'liste ile dönem özeti toplamı');
  assert.equal(counted.filter(row => /^Açık/.test(row[7])).length, open, 'liste ile dönem özeti açık sayısı');
});

// M85: Birim raporunda "Onay bekleyen / Reddedilen / İptal" bir birimin veren ya da alan olduğu kayıtları sayar
// (bilinçli: her satır o birimi ilgilendiren kayıtlar). Ama üst düzeyde aynı birim içindeki kayıt hem veren hem alan
// tarafta olduğundan aynı hücrede iki kez sayılıyordu. Ayrıca sütun toplamının kayıt sayısı olmadığı söylenmiyordu.
test('M85 birim raporu veren ve alan tarafı ayrı sayar; sütun toplamı kayıt sayısına eşittir', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const { ancestorAt } = await import('../lib/org.mjs');
  const s = seed('owner', 'demo@ornek.test', now);
  const day = s.supports[0].start.slice(0, 10);
  const filters = { from: day, to: day, groupLevel: 2 };
  const sec = buildReport('bolum', s, filters).sections[0];
  const cik = sec.rows.find(r => r[0] === 'Çıkış Operasyonları Müdürlüğü');
  const inDay = s.supports.filter(r => r.start.slice(0, 10) === day);
  const pending = inDay.filter(r => r.status === 'pending' && r.realized);
  for (const [side, key] of [['veren', 'fromDept'], ['alan', 'toDept']]) {
    const col = sec.columns.indexOf('Onay bekleyen (' + side + ')');
    assert.ok(col > 0, side);
    const own = pending.filter(r => ancestorAt(s, r[key], 2) === 'CIK').length;
    assert.ok(cik[col] >= own);
  }
  for (const level of [1, 2]) {
    const x = buildReport('bolum', s, { from: day, to: day, groupLevel: level }).sections[0];
    const sum = name => x.rows.reduce((t, r) => t + r[x.columns.indexOf(name)], 0);
    for (const status of ['Onay bekleyen', 'Reddedilen', 'İptal']) assert.equal(sum(status + ' (veren)'), sum(status + ' (alan)'), status);
    assert.equal(sum('Reddedilen (veren)'), inDay.filter(r => r.status === 'rejected').length);
    assert.match(x.note, /Veren sütunları/);
  }
});

// M5: Excel "Girildi" sütunu kaydın giriş zamanının UTC tarihini yazıyordu (createdAt.slice(0, 10)); Türkiye'de
// 00:00–03:00 arasında girilen kayıt bir önceki güne düşüyordu. Ekrandaki "Giriş" ve giriş gecikmesi Türkiye saatine göre.
test('M5 kayıt listesinin Girildi sütunu ve giriş gecikmesi Türkiye tarihine göre', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const s = seed('owner', 'demo@ornek.test', now);
  s.supports = [{ ...s.supports[0], id: 'm5', code: 'DST-0100', start: '2026-12-14T20:00', end: '2026-12-14T23:00', realized: true,
    createdAt: '2026-12-14T22:30:00.000Z', submittedAt: '2026-12-14T22:30:00.000Z' }]; // 15 Ara 01:30 TR
  const filters = { from: '2026-12-14', to: '2026-12-15' };
  const sec = buildReport('liste', s, filters).sections[0];
  assert.deepEqual(sec.rows[0][sec.columns.indexOf('Girildi')], { type: 'date', value: '2026-12-15' });
  const delay = buildReport('gecikme', s, filters).sections[0].rows;
  assert.equal(delay.find(r => r[0] === 'Ertesi gün')[1], 1, 'desteğin günü 14 Ara, giriş 15 Ara (TR): ertesi gün');
});

// M33: gelecek tarihli planlı destek "Puantaj verisi yok" uyarısı veriyor, geri çekilen kayıt kontrol listesinde
// kalıyor ve başlıktaki "N açık uyarı" satır sayısını tutmuyordu.
test('M33 gün bitmeden puantaj yokluğu uyarı değildir; kontrol listesi geri çekilen kaydı göstermez, sayılar satırları tutar', async () => {
  const { attendanceChecks, issues, addDays, today } = await import('../lib/domain.mjs');
  const s = seed('owner', 'owner@example.com', now);
  const top = s.users.find(x => x.id === 'u-top');
  const t = today(now);
  for (const d of [addDays(t, 1), addDays(t, 7)]) applyAction(s, top, 'support', { fromDept: 'TOP', toDept: 'MAL', personIds: ['p1'], start: d + 'T09:00', end: d + 'T12:00', breakMinutes: 0, realized: false }, now);
  const future = s.supports.filter(r => r.start.slice(0, 10) > t);
  assert.equal(future.length, 2);
  for (const r of future) assert.deepEqual(issues(s, r, null, now), [], 'ileri tarihli kayıtta puantaj uyarısı');
  // Günü geçmiş ve puantajı olmayan kayıtta uyarı yine çıkar.
  const past = { ...future[0], start: addDays(t, -2) + 'T09:00', end: addDays(t, -2) + 'T12:00' };
  assert.deepEqual(issues(s, past, null, now).map(x => x.code), ['missing']);
  // Geri çekilen kayıt listeden düşer; açık + incelenen = satır.
  const withIssue = s.supports.find(r => r.code === 'DST-0003'); // Mert işe gelmedi
  const before = attendanceChecks(s, undefined, now);
  assert.ok(before.rows.some(x => x.request.id === withIssue.id));
  applyAction(s, top, 'cancel', { id: withIssue.id, kind: 'withdraw', reason: 'test' }, now);
  const after = attendanceChecks(s, undefined, now);
  assert.ok(!after.rows.some(x => x.request.id === withIssue.id), 'geri çekilen kayıt kontrol listesinde');
  assert.ok(after.rows.every(x => x.request.status !== 'cancelled' && x.request.status !== 'rejected'));
  assert.equal(after.open.length + after.reviewed, after.rows.length);
});

// M14: onaylı kayıtta "Düzenle" → değişiklik yapmadan "Onaya gönder" kaydı yeniden onaya düşürüyor, Kesinleşen'den
// çıkarıyordu. Değişiklik yoksa sunucu reddeder ve kayıt olduğu gibi kalır; arayüz düğmeyi kapatır.
test('M14 değişiklik yapılmadan onaya gönderme onaylı ve bekleyen kaydı yeniden onaya düşürmez', async () => {
  const { counted, unchangedResubmit } = await import('../lib/domain.mjs');
  const s = seed('owner', 'owner@example.com', now);
  const admin = s.users[0];
  const r0 = () => s.supports.find(r => r.id === 'r0');
  assert.equal(r0().status, 'approved');
  const form = { ...structuredClone(r0()), breakMinutes: String(r0().breakMinutes), personIds: [...r0().personIds].reverse() };
  assert.equal(unchangedResubmit(r0(), form), true);
  assert.throws(() => applyAction(s, admin, 'support', form, now), /değişiklik yok/);
  assert.equal(r0().status, 'approved');
  assert.equal(counted(s, r0()), true);
  // Bekleyen kayıt da değişmeden gönderilince süresi uzamaz.
  const r2 = s.supports.find(r => r.id === 'r2'), sent = r2.submittedAt;
  assert.throws(() => applyAction(s, admin, 'support', structuredClone(r2), now), /değişiklik yok/);
  assert.equal(s.supports.find(r => r.id === 'r2').submittedAt, sent);
  // Bir alan değişince yine yeniden onaya gider.
  applyAction(s, admin, 'support', { ...structuredClone(r0()), note: 'Not değişti' }, now);
  assert.equal(r0().status, 'pending');
  // Geri çekilen kayıt değişmeden yeniden gönderilebilir.
  const top = s.users.find(x => x.id === 'u-top');
  applyAction(s, top, 'cancel', { id: 'r2', kind: 'withdraw' }, now);
  applyAction(s, top, 'support', structuredClone(s.supports.find(r => r.id === 'r2')), now);
  assert.equal(s.supports.find(r => r.id === 'r2').status, 'pending');
  // Arayüz düğmeyi değişiklik olana kadar kapatır.
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8'), /disabled=\{busy\|\|\(modal\.type==='support'&&unchangedResubmit\(modal\.value,form\)\)\}/);
});

// M27: bitişi geçmiş "Planlanan destek" kabul ediliyor, onaylansa da hiçbir zaman kesinleşmiyordu. Kural belgedeki
// "bitişi henüz gelmemiş destek yalnızca planlanan olarak girilir" kuralının simetriği: bitişi geçmiş destek
// planlanan olarak girilemez. Örnek alan da bu kuralı sağlar (hata defteri: örnek veri iş kurallarını sağlar).
test('M27 bitişi geçmiş destek planlanan olarak girilemez; örnek alandaki planlanan kayıtlar gönderildiğinde gelecekteydi', async () => {
  const { addDays, today, instant } = await import('../lib/domain.mjs');
  const s = seed('owner', 'owner@example.com', now);
  const top = s.users.find(x => x.id === 'u-top');
  const d = addDays(today(now), -3);
  const p = { fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: d + 'T09:00', end: d + 'T12:00', breakMinutes: 0 };
  assert.throws(() => applyAction(s, top, 'support', { ...p, realized: false }, now), /planlanan/);
  applyAction(s, top, 'support', { ...p, realized: true }, now);
  // Devam eden destek (başladı, bitmedi) planlanan girilebilir.
  const t = today(now);
  s.supports = s.supports.filter(r => !r.personIds.includes('p2'));
  applyAction(s, top, 'support', { fromDept: 'TOP', toDept: 'MAL', personIds: ['p2'], start: t + 'T12:00', end: t + 'T18:00', breakMinutes: 0, realized: false }, now);
  for (const at of moments) {
    const x = demoState(at);
    for (const r of x.supports) if (!r.realized) assert.ok(instant(r.end) > new Date(r.submittedAt), 'planlanan kayıt geçmişe girilmiş: ' + r.code + ' @ ' + at.toISOString());
  }
});

// M52: "Personel bazında kesinleşen destek" raporu bekleyen kaydın uyumsuzluğunu "Uyumsuz kayıt" sütununda sayıyordu.
test('M52 personel raporunda uyumsuz kayıt sütunu yalnız kesinleşen kayıtları sayar', async () => {
  const { buildReport } = await import('../lib/reports.mjs');
  const { addDays, today } = await import('../lib/domain.mjs');
  const s = seed('owner', 'owner@example.com', now);
  // Mert'in (p2) bugünkü bekleyen kaydı (DST-0003) işe gelmediği güne düşüyor: uyumsuz ama kesinleşmemiş.
  const pending = s.supports.find(r => r.code === 'DST-0003');
  assert.equal(pending.status, 'pending');
  // Mert'in dün kesinleşmiş, puantajla uyumlu bir kaydı da olsun.
  const y = addDays(today(now), -1);
  s.attendance.push({ id: 'p2:' + y, personId: 'p2', date: y, status: 'present', start: y + 'T07:00', end: y + 'T18:00' });
  s.supports.push({ ...structuredClone(s.supports.find(r => r.id === 'r0')), id: 'x1', code: 'DST-0099', personIds: ['p2'], start: y + 'T09:00', end: y + 'T12:00' });
  const sec = buildReport('personel', s, { from: y, to: today(now) }).sections[0];
  const col = sec.columns.indexOf('Uyumsuz kayıt');
  const mert = sec.rows.find(r => r[0] === 'Ebru Yalçın');
  assert.ok(mert, 'Mert kesinleşen kaydıyla raporda');
  assert.equal(mert[3], 1);
  assert.equal(mert[col], 0, 'bekleyen kaydın uyumsuzluğu kesinleşen tablosunda sayıldı');
});

// M23: Excel'e tarih, saat, süre ve yüzde metin olarak yazılıyordu ('2026-12-14 15:30', '7:30', '%13,8'); Dashboard'da
// ret oranı biçimsiz ham sayıydı. Excel'de toplanamıyor, kronolojik sıralanamıyor, tarihle süzülemiyordu.
test('M23 Excel çıktısında tarih, süre ve yüzde gerçek sayı hücresi ve tutarlı biçimle yazılır', async () => {
  const XLSX = await import('xlsx');
  const { workbookOf, FORMATS } = await import('../lib/excel.mjs');
  const { buildReport } = await import('../lib/reports.mjs');
  const { dashboard, dashboardSheets } = await import('../lib/dashboard.mjs');
  const { totalHours } = await import('../lib/domain.mjs');
  const s = demoState(now);
  const filters = { from: '2026-11-18', to: '2026-12-15' };
  const reports = ['liste', 'ozet', 'gecikme'].map(k => buildReport(k, s, filters));
  const sheets = {};
  for (const rep of reports) for (const sec of rep.sections) sheets[sec.sheet] = { columns: sec.columns, rows: sec.rows };
  const d = dashboard(s, filters);
  Object.assign(sheets, Object.fromEntries(Object.entries(dashboardSheets(d, { ...filters, scope: 'Tümü', groupName: 'Bölüm', deptName: x => x })).map(([k, v]) => ['D ' + k, v])));
  const wb = XLSX.read(XLSX.write(workbookOf(XLSX, sheets), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellNF: true });
  const at = (sheet, col, row = 1) => { const ws = wb.Sheets[sheet]; const head = XLSX.utils.sheet_to_json(ws, { header: 1 })[0]; return ws[XLSX.utils.encode_cell({ r: row, c: head.indexOf(col) })]; };
  const serial = t => (Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13) || 0, +t.slice(14, 16) || 0) - Date.UTC(1899, 11, 30)) / 864e5;
  const first = scopeFirst(s, filters);
  const start = at('Kayıt listesi', 'Tarih');
  assert.deepEqual([start.t, start.z, start.v], ['n', FORMATS.date, serial(first.start.slice(0, 10))]);
  // Destek saati sahada yazıldığı gibi ondalık sayıdır (3 ya da 7,5).
  const net = at('Kayıt listesi', 'Toplam saat');
  assert.deepEqual([net.t, net.v], ['n', totalHours(first)]);
  const entered = at('Kayıt listesi', 'Girildi');
  assert.deepEqual([entered.t, entered.z], ['n', FORMATS.date]);
  const ozet = XLSX.utils.sheet_to_json(wb.Sheets['Özet'], { header: 1 });
  const rate = wb.Sheets['Özet']['B' + (ozet.findIndex(r => r[0] === 'Ret oranı') + 1)];
  assert.deepEqual([rate.t, rate.z], ['n', FORMATS.percent]);
  assert.ok(rate.v > 0 && rate.v < 1);
  for (const label of ['Uyumsuz destek (açık)', 'Uyumsuz destek (toplam)']) assert.equal(typeof ozet.find(r => r[0] === label)?.[1], 'number', label);
  assert.equal(at('Günlük', 'Tarih').z, FORMATS.date);
  assert.equal(at('Giriş gecikmesi', 'Pay').z, FORMATS.percent);
  assert.deepEqual([at('D Özet', 'Ret oranı').z, at('D Özet', 'Başlangıç').z, at('D Dönemler', 'Bitiş').z], [FORMATS.percent, FORMATS.date, FORMATS.date]);
  // Ekranda aynı değerler eskisi gibi okunur.
  const { display } = await import('../lib/excel.mjs');
  assert.equal(display({ type: 'duration', value: 7.5 }), '7:30');
  assert.equal(display({ type: 'percent', value: 0.138 }), '%13,8');
  // Ekranda tarih gg.aa.yyyy (ciddiyet 1, M67): ISO yazım listedeki "15 Ara" ile karışıyordu.
  assert.equal(display({ type: 'datetime', value: '2026-12-14T15:30' }), '14.12.2026 15:30');
});
function scopeFirst(s, { from, to }) {
  return s.supports.find(r => r.start.slice(0, 10) >= from && r.start.slice(0, 10) <= to);
}

// M9: İngilizce arayüzde Dashboard Excel'i Türkçe iniyordu: sayfa adları ve başlıklar nesne anahtarıydı ve derleme
// nesne anahtarlarını çevirmiyor. Test lib/dashboard.mjs'i derlemedeki çeviriyle İngilizce derleyip çalıştırır.
test('M9 İngilizce arayüzde Dashboard Excel sayfa adları ve başlıkları İngilizce', async () => {
  const { readFileSync, writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const { donustur } = await import('../ceviri/donustur.mjs');
  const en = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
  const dir = mkdtempSync(path.join(tmpdir(), 'destek-m9-'));
  try {
    const runtime = path.join(dir, 'rt.mjs');
    writeFileSync(runtime, `const D = ${JSON.stringify(en)};\nexport const __t = s => Object.hasOwn(D, s) ? D[s] : s;\nexport const __tt = (k, ...v) => (Object.hasOwn(D, k) ? D[k] : k).replace(/\\{(\\d+)\\}/g, (m, i) => String(v[+i]));\nexport const __tn = (n, s) => __t(s);\nexport const __L = () => 'en-GB';\n`);
    const lib = new URL('../lib/', import.meta.url);
    const code = donustur(readFileSync(new URL('dashboard.mjs', lib), 'utf8'), new Set(Object.keys(en)), pathToFileURL(runtime).href)
      .replace(/from '\.\/([\w-]+\.mjs)'/g, (m, f) => `from '${new URL(f, lib).href}'`);
    const file = path.join(dir, 'dashboard.en.mjs');
    writeFileSync(file, code);
    globalThis.__DIL = 'en';
    const { dashboard, dashboardSheets } = await import(pathToFileURL(file).href);
    const s = demoState(now);
    const d = dashboard(s, { from: '2026-11-18', to: '2026-12-15' });
    const sheets = dashboardSheets(d, { from: '2026-11-18', to: '2026-12-15', scope: 'All', groupName: 'Department', deptName: id => id, mismatch: true });
    assert.deepEqual(Object.keys(sheets), ['Summary', 'Periods', 'Units', 'Support matrix', 'Mismatched support']);
    const TR = /[çğıöşüÇĞİÖŞÜ]|Toplam|Bölüm|Dönem|Kesinle|Başla|Bitiş|Kayıt|Kişi/;
    for (const [name, sh] of Object.entries(sheets)) for (const c of sh.columns.filter(c => !s.departments.some(x => x.id === c))) assert.doesNotMatch(String(c), TR, name + ': ' + c);
    for (const r of sheets.Periods.rows) assert.doesNotMatch(String(r[0]), TR);
  } finally {
    globalThis.__DIL = undefined;
    rmSync(dir, { recursive: true, force: true });
  }
});

// M31: üstünde başlık satırı olan puantaj dosyası eşleştirilemiyordu: sütunlar "__EMPTY", "__EMPTY_1"… diye geliyor,
// başlık satırı veri sayılıyor ("10 satır okundu"), başlık satırı seçilemiyordu.
test('M31 başlık satırı bulunur, seçilebilir; kütüphane yer tutucu adları görünmez', async () => {
  const XLSX = await import('xlsx');
  const { detectHeaderRow, recordsFrom, guessMapping, buildRows } = await import('../lib/import.mjs');
  const aoa = [['Aralık 2026 Puantaj Listesi - İstanbul DM'], ['Sicil No', 'Ad Soyad', 'Tarih', 'Puantaj Kodu', 'Giriş', 'Çıkış', 'Net Saat'],
    ...Array.from({ length: 9 }, (_, i) => ['100' + (i % 6 + 1), 'Kişi ' + i, '2026-12-0' + (i + 1), 'Geldi', '07:30', '16:30', 8])];
  // Dosya gerçekten Excel'den okunuyormuş gibi: yaz, oku, arayüzdeki gibi satır dizisine çevir.
  const ws = XLSX.utils.aoa_to_sheet(aoa), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Puantaj');
  const read = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(read.Sheets[read.SheetNames[0]], { header: 1, raw: true, defval: '' });
  const h = detectHeaderRow(rows);
  assert.equal(h, 1);
  const { headers, records, rowOffset } = recordsFrom(rows, h);
  assert.equal(records.length, 9, 'başlık satırı veri sayılmamalı');
  assert.deepEqual(headers, ['Sicil No', 'Ad Soyad', 'Tarih', 'Puantaj Kodu', 'Giriş', 'Çıkış', 'Net Saat']);
  assert.equal(rowOffset, 3);
  const mapping = guessMapping(headers, 'attendance');
  assert.equal(mapping.code, 'Sicil No');
  assert.equal(mapping.date, 'Tarih');
  // Kullanıcı başka satır seçebilir (ör. ilk satır): boş başlıklar okunur adla gelir, __EMPTY görünmez.
  const first = recordsFrom(rows, 0);
  assert.ok(first.headers.every(x => !/__EMPTY/.test(x)), first.headers.join(', '));
  assert.deepEqual(first.headers.slice(0, 3), ['Aralık 2026 Puantaj Listesi - İstanbul DM', 'Sütun B', 'Sütun C']);
  // Satır numaraları Excel'deki satırlarla aynı: 3. satırdaki hatalı tarih "Satır 3" diye bildirilir.
  const bad = recordsFrom([...rows.slice(0, 2), ['1001', 'X', 'tarih değil', 'Geldi', '', '', ''], ...rows.slice(3)], 1);
  const out = buildRows(bad.records, mapping, 'attendance', { Geldi: 'present' }, bad.rowOffset);
  assert.match(out.errors.join('\n'), /Satır 3\b/);
  // Arayüz bu yolu kullanır ve başlık satırı seçici gösterir.
  const { readFileSync } = await import('node:fs');
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  // Başlık satırı lib/import.mjs → tableFrom'da bulunur (Excel: detectHeaderRow, CSV: ortak paketin tabloOku'su).
  assert.match(ui, /readImport\(/);
  assert.match(ui, /tableFrom\(imp\.src,\{headerRow:h/);
  assert.match(ui, /aria-label="Başlık satırı"/);
  assert.doesNotMatch(ui, /sheet_to_json\(wb\.Sheets\[wb\.SheetNames\[0\]\],\{raw:true/);
});

// M16: geri çekilen kaydın ayrıntısında eski onay ("Karar: Halil Ekinci · Sevkiyat") ve "Son karar zamanı" geçerliymiş gibi
// "Geri çekildi" ile yan yana duruyordu.
test('M16 geri çekilen kaydın karar geçmişi: eski karar önceki karar, son karar zamanı yalnız bekleyende', async () => {
  const { decisionTrail } = await import('../lib/domain.mjs');
  const s = seed('owner', 'owner@example.com', now);
  const admin = s.users[0];
  const kinds = r => decisionTrail(s, r).map(x => x.kind);
  const r2 = s.supports.find(r => r.id === 'r2');
  assert.deepEqual(kinds(r2), ['submitted', 'deadline']);
  const r0 = s.supports.find(r => r.id === 'r0');
  assert.deepEqual(kinds(r0), ['submitted', 'decision']);
  assert.equal(decisionTrail(s, r0)[1].current, true);
  applyAction(s, admin, 'cancel', { id: 'r0', kind: 'withdraw', reason: 'test geri' }, now);
  const trail = decisionTrail(s, s.supports.find(r => r.id === 'r0'));
  assert.deepEqual(trail.map(x => x.kind), ['submitted', 'decision', 'cancelled'], 'son karar zamanı geri çekilen kayıtta gösterilmez');
  assert.deepEqual([trail[1].status, trail[1].current, trail[1].by], ['approved', false, 'Halil Ekinci · Sevkiyat']);
  assert.deepEqual([trail[2].by, trail[2].reason], ['Demo Yönetici', 'test geri']);
  // Arayüz ayrıntıyı bu geçmişten çizer; "Son karar zamanı" artık koşulsuz yazılmaz.
  const { readFileSync } = await import('node:fs');
  const ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /decisionTrail\(s,form\)\.map/);
  assert.doesNotMatch(ui, /<p>Son karar zamanı: <strong>\{dt\(due\(s,form\)/);
});

// M17: ekranların adresi yoktu. Adres biçimi: ekran #/<ad>, süzgeç ve açık kayıt sorgu parametresi.
test('M17 ekran adresi: her ekranın adı var, ayrıştırma ve yazma birbirini tutar, eski ?sayfa=onay çalışır', async () => {
  const { SLUGS, parseRoute, routeHash } = await import('../lib/route.mjs');
  for (const page of Object.keys(SLUGS)) {
    const h = routeHash(page, { ara: 'Kadir Özer', kayit: 'DST-0037', bos: '' });
    assert.deepEqual(parseRoute(h), { page, params: { ara: 'Kadir Özer', kayit: 'DST-0037' } }, h);
  }
  assert.equal(routeHash('reports', { rapor: 'personel', bas: '2026-11-20' }), '#/raporlar?rapor=personel&bas=2026-11-20');
  assert.equal(parseRoute('', '?sayfa=onay').page, 'approvals');
  assert.equal(parseRoute('#/bilinmeyen').page, 'overview');
  assert.equal(new Set(Object.values(SLUGS)).size, Object.keys(SLUGS).length);
  // Dil düğmesi yalnız # değişen adrese location.replace yapsaydı sayfa yeniden yüklenmezdi.
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../app/i18n.js', import.meta.url), 'utf8'), /location\.reload\(\)/);
});

test('CSV: kayan ve yutulan satır atlananlar listesine yazılır, kapanmayan tırnak dosyayı durdurur (29 Aralık 2026)', async () => {
  const { textTable, importErrorText } = await import('../lib/import.mjs');
  const b = m => new TextEncoder().encode(m);
  const t = textTable(b('Tarih;Sicil;Vardiya\n2026-12-01;101;A\n2026-12-01;1;02;A\n2026-12-01;103;A\n'));
  assert.ok(t.problems.some(p => /satır 3/.test(p)), t.problems.join(' | '));
  assert.throws(() => textTable(b('Tarih;Sicil;Vardiya\n2026-12-01;"101;A\n2026-12-01;102;A\n')), e => /Satır 2: .*tırnak/.test(importErrorText(e)));
  const k = textTable(b('Tarih;Sicil;Vardiya;Saat\n2026-12-01;101;A;8\n2026-12-01;102;A\n2026-12-01;103;A;8\n'));
  assert.deepEqual(k.problems, [], 'boş son sütunu yazılmamış satır aktarmayı durdurmaz'); assert.equal(k.notes.length, 1);
});
