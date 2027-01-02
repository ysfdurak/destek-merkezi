// İngilizce işlem geçmişi (2 Ocak 2027): "Gül Işık · yeni: Bölüm yetkilisi" Türkçe kalıyor, "Toplama" adlı tanım "Picking" oluyordu.
// Ayrıntılar elle yazılmaz: applyAction'ın gerçekten ürettiği kayıt denenir; adların hepsi sözlükte karşılığı olan sözlerdir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction, addDays, seed, today } from '../lib/domain.mjs';
import { gecmisAyrintisi } from '../lib/i18n/gecmis.mjs';
import { translateText } from '../lib/i18n/translate.mjs';

const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8'));
const now = new Date('2026-12-15T10:00:00Z'), gun = n => addDays(today(now), -n);
const TR = /[çğışöüÇĞİŞÖÜ]|\b(?:kapsam|yeni|pasif|Toplama|Taslak|Kapat|kayıt|satır)\b/;
function kur() {
  const s = seed('o', 'o@f.test', now), u = s.users.find(x => x.id === 'o');
  const yap = (action, p) => { const once = s.events.length; applyAction(s, u, action, p, now); return s.events.slice(0, s.events.length - once).filter(e => e.userId === 'o').at(0); };
  const goster = (action, p) => { const e = yap(action, p); return { ...e, en: gecmisAyrintisi(EN, e.action, e.detail), tr: gecmisAyrintisi(null, e.action, e.detail) }; };
  return { s, u, goster };
}

test('tanım kayıtları: ad ve kapsam yazıldığı gibi, geri kalanı İngilizce', () => {
  const { s, goster } = kur(), t = (kind, value) => goster('definition', { kind, value }), lok = s.locations[0].id;
  for (const ad of ['Toplama', 'Onaylandı', 'Kapat', 'Destek onaylandı', 'Bilinmeyen sicil: 5', 'Hatırlatma zamanı (saat)']) {
    assert.equal(t('locations', { name: ad, code: 'L' + ad.length + ad[0].replace(/\W/, 'X'), active: true }).en, ad);
    assert.equal(t('people', { name: ad, code: 'S-' + ad, deptId: 'TOP', active: true }).en, ad);
  }
  t('departments', { name: 'Taslak', code: 'TSL', locationId: lok, active: true });
  const u1 = t('users', { id: 'n1', name: 'Kapat', email: 'n1@f.test', role: 'manager', deptIds: ['TSL', 'TOP'], active: true });
  const top = s.departments.find(x => x.id === 'TOP').name;
  assert.equal(u1.en, `Kapat · new: Department manager · scope: Taslak, ${top}`);
  t('departments', { name: 'Kapat · Onaylandı', code: 'AYR', locationId: lok, active: true });
  assert.equal(t('users', { id: 'n2', name: 'Sevgi Kara · Toplama', email: 'n2@f.test', role: 'manager', deptIds: ['AYR'], active: true }).en, 'Sevgi Kara · Toplama · new: Department manager · scope: Kapat · Onaylandı');
  const g = x => ({ ...s.users.find(v => v.id === 'n1'), ...x });
  assert.equal(t('users', g({})).en, 'Kapat · permissions unchanged');
  assert.equal(t('users', g({ deptIds: ['TSL'] })).en, `Kapat · scope: Taslak, ${top} → Taslak`);
  assert.equal(t('users', g({ role: 'auditor' })).en, 'Kapat · Department manager → Report viewer');
  assert.equal(t('users', g({ active: false })).en, 'Kapat · Report viewer → Report viewer (inactive)');
  assert.equal(t('users', g({ active: true, role: 'admin', deptIds: [] })).en, 'Kapat · Report viewer (inactive) → System admin · scope: Taslak → —');
  const p = () => s.people.find(x => x.name === 'Onaylandı');
  assert.equal(t('people', { ...p(), deptId: 'TSL', deptFrom: today(now) }).en, 'Onaylandı · department changed: TOP → TSL');
  assert.equal(t('people', { ...p(), leaveDate: gun(1) }).en, 'Onaylandı · leaving date: — → 14.12.2026');
  const r = s.supports.find(x => ['pending', 'approved'].includes(x.status)), kisi = s.people.find(x => x.id === r.personIds[0]);
  const ay = t('people', { ...kisi, leaveDate: addDays(r.start.slice(0, 10), -1) });
  assert.match(ay.detail, /ayrılıştan sonraki kayıtlar: /);
  assert.match(ay.en, / · leaving date: — → [\d.]+ · records after leaving: DST-/);
});

test('puantaj, parametre, talep, destek, ret ve dönem kayıtları: gerekçe yazıldığı gibi', () => {
  const { s, u, goster } = kur(), code = s.people[0].code;
  const im = goster('import', { kind: 'attendance', rows: [{ code, date: gun(3), status: 'present', hours: 8 }, { code: s.people[1].code, date: gun(3), status: 'present', start: gun(3) + 'T08:00', end: gun(3) + 'T17:00', hours: 3 }] });
  assert.match(im.en, /^Timesheet · 2 rows/); assert.doesNotMatch(im.en, TR); assert.match(im.tr, /^Puantaj · 2 satır/);
  assert.equal(gecmisAyrintisi(EN, 'Excel/CSV içe aktarıldı', 'attendance · 5 satır · 2 incelenmiş kayıt yeniden kontrole alındı · 3 satırda süre farkı · yazımı farklı sicille eşleşenler: Taslak (Ö1)'),
    'Timesheet · 5 rows · 2 reviewed records sent back for checking · time difference in 3 rows · matched by a differently spelled staff ID: Taslak (Ö1)');
  for (const gerekce of ['Destek onaylandı', 'Hatırlatma zamanı (saat)', 'önceki durum: approved']) {
    const r = s.supports.find(x => x.status === 'pending'); if (!r) break;
    assert.equal(goster('decision', { id: r.id, status: 'rejected', reason: gerekce }).en, `${r.code} · ${gerekce}`);
    const geri = goster('undoDecision', { id: r.id });
    assert.ok(geri.en.startsWith(`${r.code} · previous status: Rejected`) && geri.en.endsWith(gerekce), geri.en);
    assert.match(geri.tr, /önceki durum: Reddedildi/);
  }
  const w = goster('window', { dateFrom: gun(40), dateTo: gun(35), validFrom: gun(0) + 'T00:00', validUntil: addDays(gun(0), 2) + 'T00:00', scope: 'all', locationIds: [], deptIds: [], userIds: [], reason: 'Onaylandı' });
  assert.ok(w.en.endsWith(' · Onaylandı'), w.en);
  const q = goster('request', { toDept: 'SEV', fromDepts: ['TOP'], date: addDays(gun(0), 1), shiftId: 'A', count: 3, note: 'Toplama' });
  assert.doesNotMatch(q.en, TR); assert.match(q.en, /3 people$/);
  assert.doesNotMatch(goster('rules', {}).en, TR);
  assert.doesNotMatch(goster('settings', { ...s.settings }).en, TR);
  void u;
});

test('e-posta gönderim hataları geçmişte ve bildirim penceresinde İngilizce', () => {
  const kod = readFileSync(new URL('../server/mail.mjs', import.meta.url), 'utf8');
  const hata = [...kod.matchAll(/(?:failure\(|notice\.error = (?:error\.kind \? error\.message : )?)(['`])(.+?)\1/g)].map(m => m[2].replace(/\$\{[^}]+\}/g, '503'));
  assert.ok(hata.length >= 12, String(hata.length));
  for (const h of hata) {
    const pencere = translateText(EN, h), en = gecmisAyrintisi(EN, 'E-posta gönderim durumu', 'Destek onayı için son gün · DST-0001 · ' + h);
    assert.notEqual(pencere, h); assert.doesNotMatch(pencere, TR);
    assert.equal(en, 'Last day for support approval · DST-0001 · ' + pencere);
  }
  assert.doesNotMatch(translateText(EN, 'DST-0001 numaralı destek kaydı için son onay veya ret zamanı 15.12.2026 10:00:00.\n\nOnay kutusu: https://destek.test/?sayfa=onay'), /numaralı|Onay kutusu/);
  assert.match(readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8'), /\{tMessage\(form\.error\)\|\|/);
});

test('kayıt üreten her eylemin ayrıntısı İngilizce gösterimde ele alınmış', () => {
  // Yeni eylem eklenince karar verilsin: ayrıntısı bizim sözümüz mü, kullanıcının yazdığı mı?
  const ham = new Set(['Otomatik onay', 'Destek gerçekleşti olarak işaretlendi; onay korundu', 'Destek onaya gönderildi', 'Hiyerarşi düzeyleri güncellendi', 'Hiyerarşi birimi silindi', 'Destek onaylandı', 'Destek reddedildi', 'Puantaj uyuşmazlığı incelendi', 'Geçmiş dönem açıldı', 'Dönem kapatıldı', 'Parola değiştirildi']);
  const gecmis = readFileSync(new URL('../lib/i18n/gecmis.mjs', import.meta.url), 'utf8');
  let n = 0;
  for (const f of ['lib/domain.mjs', 'lib/talep.mjs', 'server/main.mjs', 'server/mail.mjs']) {
    const kod = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const m of kod.matchAll(/\brecord\([^,\n]+, ?[^,\n]+, ?((?:[^'\n]*(?:'[a-z]+' )?\? )?'[^'\n]+'(?: : '[^'\n]+')?)/g)) for (const a of m[1].matchAll(/'([^']{6,})'/g)) {
      if (a[1] === 'withdraw' || a[1] === 'approved') continue;
      n++; assert.ok(ham.has(a[1]) || gecmis.includes(`'${a[1]}'`), a[1]);
      assert.ok(EN[a[1]], a[1] + ' sözlükte yok');
    }
  }
  assert.ok(n >= 26, String(n));
  // Derleme sabit metni çevirir: e.user==='Sistem' karşılaştırması İngilizcede tutmuyordu, sistem kaydı Türkçe kalıyordu
  assert.doesNotMatch(readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8'), /e\.user===/);
});
