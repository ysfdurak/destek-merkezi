// Destek kaydı vardiya + kişi başı saat ile tutulur; 7,5 saati aşan kısım mesaidir (kullanıcı kararı, 16 Aralık 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, seed, scoped, issues, laborWarnings, overtimeIndex, overtimeOf, personHours, totalHours, netHours, hoursRange, sameSupport, keepsApproval } from '../lib/domain.mjs';
import { buildSupportRows, guessMapping, SUPPORT_FIELDS, supportTemplate } from '../lib/import.mjs';
import { buildReport } from '../lib/reports.mjs';
import { accessResponse } from '../server/access-view.mjs';

const now = new Date('2026-11-04T14:30:00Z'); // 17:30 TR
function setup() {
  const s = seed('owner', 'o@example.com', now);
  s.supports = []; s.attendance = [];
  return { s, admin: s.users[0], top: s.users.find(x => x.id === 'u-top'), mal: s.users.find(x => x.id === 'u-mal'), sev: s.users.find(x => x.id === 'u-sev') };
}
const p = (x = {}) => ({ fromDept: 'TOP', toDept: 'SEV', personIds: ['p1', 'p2'], date: '2026-11-03', shiftId: 'A', realized: true, note: '', ...x });

test('saat verilmezse herkese 7,5 yazılır; 3 yazılan 3 kalır, moladan ya da vardiyadan oranlanmaz', () => {
  const { s, top } = setup();
  applyAction(s, top, 'support', p(), now);
  assert.deepEqual(s.supports[0].hours, { p1: 7.5, p2: 7.5 });
  applyAction(s, top, 'support', p({ date: '2026-11-02', hours: { p1: 3, p2: '4,5' } }), now);
  const r = s.supports[0];
  assert.deepEqual(r.hours, { p1: 3, p2: 4.5 });
  assert.equal(totalHours(r), 7.5);
  assert.equal(hoursRange(r), '3–4,5');
  for (const h of [0, -1, 25, '', 'x']) assert.throws(() => applyAction(s, top, 'support', p({ date: '2026-11-01', hours: { p1: h, p2: 3 } }), now), /Kadir Özer için destek saati/);
  // Listede olmayan kişinin saati kayda girmez
  applyAction(s, top, 'support', p({ date: '2026-11-01', personIds: ['p1'], hours: { p1: 3, p9: 5 } }), now);
  assert.deepEqual(s.supports[0].hours, { p1: 3 });
});

test('mesai: gün toplamının 7,5 saati aşan kısmı, son girilen kayda yazılır; reddedilen sayılmaz', () => {
  const { s, top } = setup();
  applyAction(s, top, 'support', p({ personIds: ['p1'], hours: { p1: 9 } }), now);
  assert.equal(overtimeOf(overtimeIndex(s), s.supports[0]), 1.5);
  applyAction(s, top, 'support', p({ personIds: ['p2'], hours: { p2: 5 } }), now);
  applyAction(s, top, 'support', p({ personIds: ['p2'], toDept: 'MAL', hours: { p2: 4 } }), new Date(+now + 60000));
  const [second, first] = s.supports;
  let i = overtimeIndex(s);
  assert.deepEqual([overtimeOf(i, first), overtimeOf(i, second)], [0, 1.5]);
  first.status = 'rejected';
  i = overtimeIndex(s);
  assert.equal(overtimeOf(i, second), 0);
});

test('mesai: alan bölümün yetkilisi kişinin başka bölüme desteğini görmese de aynı mesaiyi görür', () => {
  const { s, top, mal, admin } = setup();
  applyAction(s, top, 'support', p({ personIds: ['p1'], hours: { p1: 6 } }), now);
  applyAction(s, top, 'support', p({ personIds: ['p1'], toDept: 'MAL', hours: { p1: 4 } }), new Date(+now + 60000));
  const id = s.supports[0].id, seen = u => { const v = scoped(s, u); return [v.supports.length, overtimeOf(overtimeIndex(v), v.supports.find(r => r.id === id))]; };
  assert.deepEqual(seen(admin), [2, 2.5]);
  assert.deepEqual(seen(mal), [1, 2.5]);
});

test('çift giriş: aynı gün, vardiya ve bölüme ikinci kayıt girilmez; başka bölüm ya da vardiya girilir', () => {
  const { s, top } = setup();
  applyAction(s, top, 'support', p({ personIds: ['p1'], hours: { p1: 3 } }), now);
  assert.throws(() => applyAction(s, top, 'support', p({ personIds: ['p1'], hours: { p1: 2 } }), now), /zaten girilmiş \(DST-0001\)/);
  applyAction(s, top, 'support', p({ personIds: ['p1'], toDept: 'MAL', hours: { p1: 2 } }), now);
  applyAction(s, top, 'support', p({ personIds: ['p1'], shiftId: 'B', hours: { p1: 2 } }), now);
  // Access istemcisi saat aralığı gönderir: aynı gün aynı bölüme ikinci giriş yine engellenir
  assert.throws(() => applyAction(s, top, 'support', { fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: '2026-11-03T18:00', end: '2026-11-03T20:00', breakMinutes: 0, realized: true }, now), /zaten girilmiş/);
});

test('saati bilinmeyen kayıtta aralık, mola ve dinlenme denetlenmez; 11 saat ve çalışma süresi denetlenir', () => {
  const { s, top, admin } = setup();
  applyAction(s, admin, 'import', { kind: 'attendance', rows: [{ code: '1001', date: '2026-11-03', status: 'present', start: '2026-11-03T09:00', end: '2026-11-03T17:30' }] }, now);
  applyAction(s, top, 'support', p({ personIds: ['p1'], hours: { p1: 3 } }), now);
  assert.deepEqual(issues(s, s.supports[0]), []);
  assert.deepEqual(laborWarnings(s, s.supports[0]), []);
  applyAction(s, top, 'support', { ...s.supports[0], hours: { p1: 12 } }, now);
  assert.deepEqual(issues(s, s.supports[0]).map(x => x.code), ['exceeds']);
  assert.deepEqual(laborWarnings(s, s.supports[0]).map(x => x.code), ['day11']);
});

test('kayıt türü: vardiya sürerken gerçekleşen ya da planlanan girilir; başlamamış vardiya gerçekleşmiş olamaz', () => {
  const { s, top } = setup();
  const at = new Date('2026-11-04T09:00:00Z'); // 12:00 TR, A vardiyası sürüyor
  applyAction(s, top, 'support', p({ personIds: ['p1'], date: '2026-11-04', hours: { p1: 3 } }), at);
  applyAction(s, top, 'support', p({ personIds: ['p2'], date: '2026-11-04', realized: false }), at);
  assert.throws(() => applyAction(s, top, 'support', p({ date: '2026-11-04', shiftId: 'B' }), at), /Henüz başlamamış vardiya/);
  assert.throws(() => applyAction(s, top, 'support', p({ realized: false }), at), /Bitişi geçmiş/);
});

test('eski saat aralıklı kayıt olduğu gibi kalır, süresi aralıktan hesaplanır; saati değişen onaylı kayıt yeniden onaya gider', () => {
  const { s, top } = setup();
  applyAction(s, top, 'support', { fromDept: 'TOP', toDept: 'SEV', personIds: ['p1'], start: '2026-11-03T09:00', end: '2026-11-03T13:00', breakMinutes: 15, realized: true }, now);
  const old = s.supports[0];
  assert.equal(old.hours, null);
  assert.equal(personHours(old, 'p1'), netHours(old));
  assert.equal(sameSupport(old, { ...old, hours: { p1: 3.75 } }), true);
  applyAction(s, top, 'support', { ...old, shiftId: 'A', date: '2026-11-03', hours: { p1: 3.75 } }, now);
  assert.deepEqual([s.supports.length, s.supports[0].shiftId, s.supports[0].hours.p1], [1, 'A', 3.75]);
  const plan = { ...p(), id: 'x', status: 'approved', realized: false, start: 'a', end: 'b', hours: { p1: 7.5, p2: 7.5 } };
  assert.equal(keepsApproval(plan, { ...plan, realized: true }), true);
  assert.equal(keepsApproval(plan, { ...plan, realized: true, hours: { p1: 3, p2: 7.5 } }), false);
});

test('Excel: Saat sütunu 3, 7,5 ve 7:30 okur; boş 7,5 olur; eski şablonun süresi aralıktan hesaplanır', () => {
  const { s } = setup();
  const rows = list => { const m = guessMapping(Object.keys(list[0]), SUPPORT_FIELDS); return buildSupportRows(list, m, s.people, s.shifts); };
  const row = x => ({ Tarih: '03.11.2026', Sicil: '1001', Vardiya: 'A', ...x });
  assert.deepEqual(rows([row({ Saat: 3 }), row({ Saat: '7,5' }), row({ Saat: 0.3125 }), row({ Saat: '' })]).rows.map(x => x.hours), [3, 7.5, 7.5, null]);
  assert.match(rows([row({ Saat: 0.5 })]).errors[0], /Saat belirsiz/);
  assert.match(rows([row({ Saat: 3, Vardiya: '' })]).errors[0], /Vardiya boş/);
  assert.deepEqual(rows([row({ 'Başlangıç': '09:00', 'Bitiş': '12:30', 'Mola (dk)': 30 })]).rows.map(x => x.hours), [3]);
  assert.deepEqual(Object.keys(supportTemplate('2026-11-03', 'A')[0]), ['Tarih', 'Sicil', 'Vardiya', 'Saat']);
});

test('normal süre ayarı: yeni kaydın hazır saati ve mesai sınırı birlikte değişir', () => {
  const { s, top, admin } = setup();
  applyAction(s, admin, 'settings', { ...s.settings, normalHours: '8' }, now);
  applyAction(s, top, 'support', p(), now);
  assert.equal(s.supports[0].hours.p1, 8);
  assert.equal(overtimeIndex(s).size, 0);
  assert.throws(() => applyAction(s, admin, 'settings', { ...s.settings, normalHours: 0 }, now), /Normal destek süresi/);
});

test('raporlar ve Access listesi kişi başı saati ve mesaiyi gösterir', () => {
  const { s, top, sev, admin } = setup();
  applyAction(s, top, 'support', p({ hours: { p1: 3, p2: 9 } }), now);
  applyAction(s, sev, 'decision', { id: s.supports[0].id, status: 'approved' }, now);
  const f = { from: '2026-11-01', to: '2026-11-04' }, rep = k => buildReport(k, s, f);
  const [people, recs] = rep('mesai').sections;
  assert.deepEqual(people.rows, [['Ebru Yalçın', '1002', 'Toplama', 1, 1.5, 1.5]]);
  assert.deepEqual(recs.rows[0].slice(6, 8), [9, 1.5]);
  const liste = rep('liste').sections[0], cell = c => liste.rows[0][liste.columns.indexOf(c)];
  assert.deepEqual([cell('Vardiya'), cell('Toplam saat'), cell('Mesai saati')], ['A', 12, 1.5]);
  assert.deepEqual(liste.printHide.map(i => liste.columns[i]), ['Veren müdürlük', 'Alan müdürlük', 'Veren direktörlük', 'Alan direktörlük']);
  assert.match(accessResponse({ state: s, actor: admin, revision: 1 }, '/x'), /Kadir Özer \(3 sa\), Ebru Yalçın \(9 sa, 1,5 sa mesai\)/);
});

test('Access: vardiya ve saatle gönderilen kayıt; listede vardiyalar, normal süre ve kayıt türü', () => {
  const { s, top, admin } = setup();
  // Access_Form.vba cmdSave'in gönderdiği gövde
  applyAction(s, top, 'support', JSON.parse('{"fromDept":"TOP","toDept":"SEV","personIds":["p1","p2"],"date":"2026-11-03","shiftId":"A","hours":{"p1":3,"p2":3},"realized":true,"note":""}'), now);
  const r = s.supports[0];
  assert.deepEqual([r.shiftId, r.hours, r.start.slice(0, 10)], ['A', { p1: 3, p2: 3 }, '2026-11-03']);
  const satirlar = accessResponse({ state: s, actor: admin, revision: 1 }, '/x').split('\n').map(x => x.split('\t'));
  assert.equal(satirlar[0][7], '7,5');
  assert.ok(satirlar.filter(x => x[0] === 'S').length >= 3);
  const kayit = satirlar.find(x => x[0] === 'R');
  assert.deepEqual(kayit.slice(14), [s.shifts.find(x => x.id === 'A').name, '1']);
});

test('Access: kayıt ayrıntısında mesai yetkili görünümde de doğru (başka bölüme verilen destek sayılır)', () => {
  const { s, top, admin } = setup();
  applyAction(s, top, 'support', JSON.parse('{"fromDept":"TOP","toDept":"SEV","personIds":["p1"],"date":"2026-11-03","shiftId":"A","hours":{"p1":7.5},"realized":true,"note":""}'), now);
  applyAction(s, top, 'support', JSON.parse('{"fromDept":"TOP","toDept":"SEV","personIds":["p1"],"date":"2026-11-03","shiftId":"B","hours":{"p1":3},"realized":true,"note":""}'), now);
  const satir = kod => accessResponse({ state: s, actor: admin, revision: 1 }, '/x').split('\n').map(x => x.split('\t')).find(x => x[0] === 'R' && x[2] === kod)[11];
  const kod = id => s.supports.find(r => r.shiftId === id).code;
  assert.equal(satir(kod('A')), 'Kadir Özer (7,5 sa)');
  assert.equal(satir(kod('B')), 'Kadir Özer (3 sa, 3 sa mesai)');
});

test('Access_Form.vba: kaynak ASCII, Türkçe metin TR() işaretleriyle; yapılan bölüm listesi veren bölümü dışlar', async () => {
  const { readFile } = await import('node:fs/promises');
  const vba = await readFile(new URL('../access/Access_Form.vba', import.meta.url), 'utf8');
  // VBA modülü ANSI kod sayfasında saklanır: kaynaktaki Türkçe harf Türkçe olmayan Windows'ta '?' olur.
  assert.equal(/[^\x00-\x7f]/.test(vba), false);
  for (const m of vba.matchAll(/\{(.)\}/g)) assert.ok('iIsSgGuUoOcC'.includes(m[1]), 'bilinmeyen işaret ' + m[0]);
  for (const lit of vba.match(/"(?:[^"\n]|"")*\{[iIsSgGuUoOcC]\}(?:[^"\n]|"")*"/g) ?? []) if (!/^"\{.\}"$/.test(lit)) assert.ok(vba.includes('TR(' + lit + ')'), 'TR() dışında işaretli metin: ' + lit);
  assert.match(vba, /For Each a In Depts\s+If a\(1\) <> Nz\(Me\.cboFrom\.Value, ""\)/);
  // Liste, ayrıntı kutusuyla aynı ayrımı yapar: vardiyalı kayıtta "2026-12-21 07:00" değil "2026-12-21 A" (22 Aralık 2026 Windows denemesi)
  assert.match(vba, /lstRequests\.AddItem .*Q\(ListeZamani\(a\)\)/);
  const form = await readFile(new URL('../access/Access_Olustur.ps1', import.meta.url), 'utf8');
  assert.match(form, /'lblAddress'.*Enable Content/); // makro kapalıyken form kendi açıklamasını taşır
  assert.match(vba, /Me\.txtDate = Null/); // tarih bilerek boş başlar (21 Aralık 2026 kararı: web ile aynı)
});
