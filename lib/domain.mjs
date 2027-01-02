// Destek Merkezi iş kuralları çekirdeği.
// Tarayıcı ve sunucu bütün değişiklikleri buradaki applyAction üzerinden yapar.
// Sunucu her istekte durumu (s) veritabanından okur, applyAction ile değiştirir ve geri yazar.

import { gonderilen, talepDenetle, talepGorur, talepIslemi } from './talep.mjs';
import { MAX_LEVELS, deptsUnder, levels } from './org.mjs';
import { ornekSatirMi } from './ice-aktarma.mjs';
import { adAnahtari, ara, katla } from './ortak-metin.mjs';
import { gunEkle } from './ortak-zaman.mjs';
import { kurulumAni, kurulumGunu, kurulumSaati, saatDilimi } from './saat-dilimi.mjs';

export const uid = () => crypto.randomUUID();
// Gün ve saat kurumun saat dilimindedir (DESTEK_SAAT_DILIMI ya da ayarlar.json → saatDilimi; boşsa Türkiye).
export const today = (now = new Date()) => kurulumGunu(now);
// 'YYYY-AA-GGTSS:DD' biçimindeki yerel saati Date nesnesine çevirir.
export const instant = s => new Date(s.length === 16 ? kurulumAni(s) : s);
export const addDays = gunEkle;

export const SETTINGS_DEFAULTS = {
  days: 7, reminderHours: 24, normalHours: 7.5, shiftOvertimeHours: 3,
  entryBackDays: 7, weeklyClose: false, weeklyCloseDay: 1, weeklyCloseHour: 12,
  autoApprove: true, attendanceCheck: true, blockIssues: false, holdIssues: true, excludeIssues: false
};
const BOOLEAN_SETTINGS = ['autoApprove', 'attendanceCheck', 'blockIssues', 'holdIssues', 'excludeIssues', 'weeklyClose'];
// Vardiya yalnız desteğin hangi vardiyada verildiğini söyler; kaç saat verildiği kişi başına ayrı yazılır (r.hours).
export const shiftBreak = sh => Number(sh?.mealMinutes ?? 0) + Number(sh?.teaMinutes ?? 0);
export function shiftTimes(sh, date) {
  const endDate = sh.end <= sh.start ? addDays(date, 1) : date;
  return { start: date + 'T' + sh.start, end: endDate + 'T' + sh.end, breakMinutes: shiftBreak(sh) };
}
export const durationText = hours => { const m = Math.round(hours * 60); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
// Kişinin okuduğu tarih ve sayı tek biçimde: Türkçede 15.12.2026 ve 1,9; İngilizce arayüzde 15 Dec 2026 ve 1.9
// (İngilizcede ay adıyla: 02/03/2026'yı ABD'li okur 3 Şubat, İngiliz 2 Mart okur; 22 Aralık 2026).
// Liste ve raporlarda ISO (2026-12-15), notlarda noktalı ondalık (1.9 gün) karışıyordu (M41, M64, M67).
const en = () => globalThis.__DIL === 'en';
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateText = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d ?? '')); return m ? (en() ? +m[3] + ' ' + EN_MONTHS[m[2] - 1] + ' ' + m[1] : m[3] + '.' + m[2] + '.' + m[1]) : String(d ?? ''); };
/** 'YYYY-AA-GGTSS:DD' → 15.12.2026 07:30 */
export const dateTimeText = d => { const v = String(d ?? ''); return v.length >= 16 ? dateText(v) + ' ' + v.slice(11, 16) : dateText(v); };
export const numText = (x, digits = 1) => x == null || !Number.isFinite(+x) ? '—' : new Intl.NumberFormat(en() ? 'en-GB' : 'tr' + '-TR', { maximumFractionDigits: digits }).format(+x);
const setting = (s, key) => s.settings?.[key] ?? SETTINGS_DEFAULTS[key];

// Arama için katlama: büyük/küçük harf ve Türkçe harf farkı yok ("okan tas" → "Okan Taş", "KADIR" → "Kadir").
// Kayıt araması sicil numarasını da tarar (M76).
export const fold = katla;

/** Destek formundaki personel listesi (DST-08): seçilenler aramadan etkilenmez ve üstte durur, gerisi ad ya da sicille süzülür. */
export function secimListesi(people, selectedIds, sorgu = '') {
  const secilen = new Set(selectedIds);
  return { secili: people.filter(p => secilen.has(p.id)), diger: people.filter(p => !secilen.has(p.id) && ara(sorgu, p.name, p.code)) };
}

// ---------- Hesaplar ----------
// Eksi mola net süreyi artırmaz: formdaki canlı özet "kişi başı 1:01" (1 saatlik aralık) gösteriyordu (M45). Sunucu eksi molayı zaten reddeder.
export const netHours = r => Math.max(0, (instant(r.end) - instant(r.start)) / 3600000 - Math.max(0, Number(r.breakMinutes || 0)) / 60);
// Destek süresi (kullanıcı kararı, 16 Aralık 2026): sahada "kaçtan kaça" bilgisi yoktur; hangi vardiyada kaç saat destek
// verildiği yazılır. r.hours = { personelId: saat }, net süredir; moladan ya da vardiya oranından hesaplanmaz.
// hours olmayan kayıt eski saat aralıklı kayıttır (timed): süresi aralık − mola ile hesaplanmaya devam eder.
export const timed = r => !r.hours;
export const personHours = (r, id) => r.hours ? Number(r.hours[id]) || 0 : netHours(r);
export const totalHours = r => (r.personIds ?? []).reduce((sum, id) => sum + personHours(r, id), 0);
/** Vardiyada verilen destek: start/end yalnız vardiyanın penceresidir; gün ve dönem hesabında kullanılır. */
export const whenText = r => timed(r) ? r.start.slice(11) + '–' + r.end.slice(11) + (r.end.slice(0, 10) !== r.start.slice(0, 10) ? ' (+1 gün)' : '') : '';
/** Kişilerin saati: hepsi aynıysa tek sayı, değilse en az–en çok. */
export const hoursRange = r => {
  const list = (r.personIds ?? []).map(id => personHours(r, id));
  if (!list.length) return '—';
  const lo = Math.min(...list), hi = Math.max(...list);
  return lo === hi ? numText(lo, 2) : numText(lo, 2) + '–' + numText(hi, 2);
};
export const parseHours = v => v === '' || v == null ? NaN : Number(String(v).trim().replace(',', '.'));

// ---------- Mesaili destek ----------
// Bir kişinin aynı günkü etkin desteklerinin toplamı normal süreyi (varsayılan 7,5 saat) aşınca aşan kısım mesaidir.
// Aşım, günün son girilen kaydına yazılır: 5 + 4 saatte ikinci kaydın 1,5 saati mesai olur.
export const normalHours = s => Number(setting(s, 'normalHours'));
export function overtimeIndex(s) {
  const limit = normalHours(s), days = new Map(), out = new Map();
  const list = s.supports.filter(isActive).sort((a, b) => { const x = (a.createdAt ?? '') + a.code, y = (b.createdAt ?? '') + b.code; return x < y ? -1 : x > y ? 1 : 0; });
  for (const r of list) for (const id of r.personIds) {
    const key = id + ':' + r.start.slice(0, 10), before = days.get(key) ?? 0, after = before + personHours(r, id);
    days.set(key, after);
    // r.overtime sunucudan gelir: bölüm yetkilisi kişinin başka bölüme verdiği desteği görmez, toplamı eksik hesaplardı (scoped).
    const over = r.overtime ? Number(r.overtime[id]) || 0 : Math.max(0, after - limit) - Math.max(0, before - limit);
    if (over > 1e-9) out.set(r.id + ':' + id, Math.round(over * 100) / 100);
  }
  return out;
}
export const overtimeOf = (index, r) => (r.personIds ?? []).reduce((sum, id) => sum + (index.get(r.id + ':' + id) ?? 0), 0);
/** Kişinin o günkü diğer etkin destek saatleri (formdaki canlı mesai bilgisi için). */
export const otherHours = (s, r, id) => s.supports.filter(x => x.id !== r.id && isActive(x) && r.start && x.start.slice(0, 10) === r.start.slice(0, 10) && x.personIds.includes(id)).reduce((sum, x) => sum + personHours(x, id), 0);

export const due = (s, r) => new Date(new Date(r.submittedAt).getTime() + setting(s, 'days') * 86400000);

// ---------- Yetki ----------
// Yetki tablosu (18 Aralık 2026, kullanıcı kararı):
// - Sistem yöneticisi her şeyi görür ve yönetir.
// - Bölüm yetkilisi kendi bölümlerinin verdiği/aldığı destekleri görür; yetkisi bölüm bölüm ya da bir hiyerarşi
//   biriminden (müdürlük, direktörlük) verilir. Birimden verilen yetki altındaki bütün bölümleri, sonradan eklenenler
//   dahil, kapsar (scopeDepts).
// - Rapor izleyicisi destekleri ve raporları okur; kullanıcı listesi, başkalarının işlem kaydı ve bildirimler kapalı.
// - Kişi bazlı sıralama (en çok destek veren personel, Personel raporu): yönetici herkesi, bölüm yetkilisi yalnız kendi
//   bölümlerinin personelini görür; rapor izleyicisi görmez (rankablePeople).
/** Silinen birim kullanıcı yetkilerinden de çıkar. Kalırsa kullanıcı bir daha kaydedilemez ve aynı kodla açılan yeni birime
 *  kendiliğinden yetkili olur. */
function dropUnitScope(s, id) {
  s.users = s.users.map(x => (x.orgUnitIds?.includes(id) ? { ...x, orgUnitIds: x.orgUnitIds.filter(o => o !== id) } : x));
}
export function scopeDepts(s, u) {
  const own = u.deptIds ?? [];
  if (!u.orgUnitIds?.length) return own;
  const units = (s.orgUnits ?? []).filter(x => u.orgUnitIds.includes(x.id));
  return [...new Set([...own, ...units.flatMap(x => deptsUnder(s, x.level, [x.id]))])];
}
// Oturumdaki kullanıcıya etkin bölüm kapsamı yazılır; kural fonksiyonları (access, writable, canDecide) değişmeden çalışır.
export const withScope = (s, u) => (u && u.role === 'manager' && u.orgUnitIds?.length ? { ...u, deptIds: scopeDepts(s, u) } : u);
// Kişi bazlı sıralamada kimin görüneceği: null = herkes (yönetici), boş küme = kimse (rapor izleyicisi).
export function rankablePeople(s, u) {
  if (u.role === 'admin') return null;
  if (u.role !== 'manager') return new Set();
  const depts = new Set(u.deptIds);
  return new Set(s.people.filter(p => depts.has(p.deptId)).map(p => p.id));
}
export const access = (u, dept) => u.role === 'admin' || u.role === 'auditor' || u.deptIds.includes(dept);
export const writable = (u, dept) => u.role === 'admin' || (u.role === 'manager' && u.deptIds.includes(dept));
// Kaydı oluşturan da, son düzenleyip onaya gönderen de karar veremez.
export const isAuthor = (u, r) => r.createdBy === u.id || (r.submittedBy ?? r.createdBy) === u.id;
// Reddedilen ve iptal edilen (geri çekilen) kayıtlar hiçbir hesaba ve çakışma kontrolüne girmez.
export const isActive = r => r.status !== 'rejected' && r.status !== 'cancelled';
export const canDecide = (u, r) => r.status === 'pending' && writable(u, r.toDept) && !isAuthor(u, r);

// ---------- Kararı geri alma (DST-07) ----------
// Tek tıkla verilen onay ya da ret yanlışsa düzeltmek üç adım ve ikinci bir kişi istiyordu. Kararı veren kişi kısa süre içinde
// kararını geri alır, kayıt yeniden onay bekler. Sistem onayı ve başkasının kararı geri alınamaz.
export const GERI_ALMA_DAKIKA = 10;
const benimKararim = (u, r) => ['approved', 'rejected'].includes(r.status) && r.source === 'manual' && !!r.decidedById && r.decidedById === u.id && writable(u, r.toDept);
const geriAlmaSuresi = (r, now) => now - new Date(r.decidedAt) <= GERI_ALMA_DAKIKA * 60000;
// Otomatik onayın süresi dolduysa beklemeye dönen kaydı sistem hemen onaylardı: geri alma bir işe yaramaz, ret ise onaya dönerdi.
const sistemOnaylar = (s, r, now) => setting(s, 'autoApprove') && due(s, r) <= now;
export const canUndoDecision = (s, u, r, now = new Date()) => benimKararim(u, r) && geriAlmaSuresi(r, now) && !sistemOnaylar(s, r, now);

// ---------- Kayıt listesi sıralaması ----------
// Liste "DESTEK / TARİH" sütunuyla açılır ama giriş sırasıyla geliyordu; haftalar birbirine karışıyordu (M24).
// Varsayılan: destek başlangıcına göre yeniden eskiye. Eşitlikte kayıt numarası.
export const SORTS = { 'date-desc': 'Destek tarihi (yeniden eskiye)', 'date-asc': 'Destek tarihi (eskiden yeniye)', 'entered-desc': 'Giriş zamanı (yeniden eskiye)' };
export function sortSupports(list, mode = 'date-desc') {
  const key = mode === 'entered-desc' ? r => r.createdAt ?? '' : r => r.start;
  const dir = mode === 'date-asc' ? 1 : -1;
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...list].sort((a, b) => dir * (cmp(key(a), key(b)) || cmp(a.code, b.code)));
}

// ---------- Personel ve bölüm geçmişi ----------
// deptHistory: [{deptId, until}] = kişi 'until' tarihinden önce bu bölümdeydi (until hariç).
export function deptOn(person, date) {
  if (person.startDate && date < person.startDate) return null;
  for (const h of person.deptHistory ?? []) if (date < h.until) return h.deptId;
  return person.deptId;
}
// Ayrılış tarihi (kullanıcı kararı, 18 Aralık 2026): kişinin son çalışma günüdür. O güne kadar (dahil) destek girilebilir;
// sonraki günler girilemez. Pasife alınan kişinin ayrılmadan önceki günleri de böylece girilebilir kalır: yalnız
// "aktif" bayrağı tarihsizdi, pasife almak geçmişi kilitliyor, ileri tarihli bekleyen kaydı ise hiç göstermiyordu.
export const leftOn = (person, date) => !!person?.leaveDate && date > person.leaveDate;
export const availableOn = (person, date) => !!person && (person.leaveDate ? date <= person.leaveDate : person.active !== false)
  && !(person.startDate && date < person.startDate);
/** Kişinin ayrılış tarihinden sonraki etkin (bekleyen ya da onaylı) destek kayıtları. */
export const afterLeave = (s, person) => !person?.leaveDate ? [] : s.supports.filter(r => isActive(r) && r.personIds.includes(person.id) && leftOn(person, r.start.slice(0, 10)));
/** Kayıttaki, desteğin gününde ayrılmış kişiler: onayda uyarı; sistem onayı bu kayıtları vermez (runRules). */
export function leaveWarnings(s, r) {
  const date = r.start?.slice(0, 10);
  if (!date) return [];
  return (r.personIds ?? []).map(id => s.people.find(x => x.id === id)).filter(p => leftOn(p, date))
    .map(p => ({ personId: p.id, name: p.name, code: 'left', message: `${dateText(p.leaveDate)} tarihinde ayrıldı; destek günü ayrılış tarihinden sonra` }));
}

// ---------- Puantaj kontrolü ----------
// Aynı rapor içinde binlerce kez arama yapmamak için sicil+tarih dizini.
export function attendanceIndex(s) {
  const index = new Map();
  for (const a of s.attendance) index.set(a.personId + ':' + a.date, a);
  return index;
}
// Kişi+gün → o günün destek kayıtları. Günlük toplam için her kişi-günde bütün kayıtlar süzülüyordu: bir yıllık 12.000
// destekte Dönem özeti 11 sn sürüyor, süre kaydın karesiyle büyüyordu (1 Ocak 2027). Dizin puantaj diziniyle yaşar ve
// kayıt listesine bağlıdır (süzülmüş listenin dizini ayrıdır); durum ve saat okunurken kayıttan alınır.
const destekDizinleri = new WeakMap();
function gununDestekleri(s, index, personId, date) {
  if (!index) return s.supports;
  let listeler = destekDizinleri.get(index);
  if (!listeler) destekDizinleri.set(index, listeler = new WeakMap());
  let d = listeler.get(s.supports);
  if (!d) {
    d = new Map();
    for (const r of s.supports) for (const id of new Set(r.personIds)) {
      const k = id + ':' + r.start.slice(0, 10), l = d.get(k);
      if (l) l.push(r); else d.set(k, [r]);
    }
    listeler.set(s.supports, d);
  }
  return d.get(personId + ':' + date) ?? [];
}
// Kişi kartındaki puantaj etiketi (kullanıcı kararı, 18 Aralık 2026). Puantaj sonradan girilebildiği için bilgi amaçlıdır,
// kaydı engellemez; puantaj yoksa "izinli değil" denmez, "henüz girilmedi" denir. Puantaj kontrolü kapalıysa etiket yok.
export function attendanceNote(s, personId, date) {
  if (!date || !setting(s, 'attendanceCheck')) return null;
  const a = s.attendance.find(x => x.personId === personId && x.date === date);
  if (!a) return { code: 'none', text: 'Puantaj henüz girilmedi' };
  return a.status === 'absent' ? { code: 'absent', text: 'İzinli (puantaja göre)' } : null;
}
// Destek günü bitmeden (bugün ya da ileri tarih) puantaj yüklenmemiş olması uyarı değildir: puantaj gün bittikten
// sonra gelir. Planlanan gelecek tarihli kayıtlar "Puantaj verisi yok" diye kontrol listesini şişiriyordu (M33).
export function issues(s, r, index = null, now = new Date()) {
  if (!setting(s, 'attendanceCheck')) return [];
  const out = [];
  const date = r.start.slice(0, 10);
  const dayOver = date < today(now);
  for (const id of r.personIds) {
    const p = s.people.find(x => x.id === id);
    const name = p?.name || id;
    const a = index ? index.get(id + ':' + date) : s.attendance.find(x => x.personId === id && x.date === date);
    if (!a) { if (dayOver) out.push({ personId: id, name, code: 'missing', message: 'Puantaj verisi yok' }); continue; }
    if (a.status === 'absent') { out.push({ personId: id, name, code: 'absent', message: 'İşe gelmediği gün destek kaydı' + (a.label ? ' (' + a.label + ')' : '') }); continue; }
    if (a.shiftId && r.shiftId && a.shiftId !== r.shiftId) {
      const shiftName = id => s.shifts?.find(x => x.id === id)?.name ?? id;
      out.push({ personId: id, name, code: 'shift', message: 'Puantajda başka vardiyada (' + shiftName(a.shiftId) + '), destek ' + shiftName(r.shiftId) + ' vardiyasında' });
    }
    // Saati bilinmeyen (vardiya + saat) kayıtta aralık karşılaştırılamaz; yalnız eski saat aralıklı kayıtta bakılır.
    if (timed(r) && a.start && a.end && (instant(r.start) < instant(a.start) || instant(r.end) > instant(a.end))) {
      out.push({ personId: id, name, code: 'outside', message: 'Destek saatleri puantaj aralığı dışında' });
    }
    // Puantajda çalışma süresi varsa: kişinin o günkü reddedilmemiş desteklerinin toplamı bu süreyi aşamaz.
    if (a.status === 'present' && Number.isFinite(a.hours)) {
      const total = personHours(r, id) + gununDestekleri(s, index, id, date)
        .filter(x => x.id !== r.id && isActive(x) && x.start.slice(0, 10) === date && x.personIds.includes(id))
        .reduce((sum, x) => sum + personHours(x, id), 0);
      if (total > a.hours + 1e-9) out.push({ personId: id, name, code: 'exceeds', message: 'Günlük destek süresi (' + hoursText(total) + ') puantajdaki çalışma süresini (' + hoursText(a.hours) + ') aşıyor' });
    }
  }
  return out;
}
// ---------- Çalışma süresi uyarıları (kullanıcı kararı, 15 Aralık 2026: yalnız uyarı, kayıt engellenmez) ----------
// İş Kanunu md. 63 (günde en çok 11 saat), md. 68 (ara dinlenmesi) ve vardiyalar arası 11 saat dinlenme esas alındı.
// Hukuki değerlendirme değildir; kurumun İK ya da hukuk birimi doğrular. 4 saate kadar olan destekte ara dinlenmesi
// aranmaz: günün kalanında verilmiş olabilir ve destek kaydı bunu bilmez.
// Gece çalışması (md. 69): gece 20.00–06.00'dır; süresinin yarısından çoğu geceye rastlayan çalışma gece sayılır ve 7,5 saati
// geçemez. Turizm, özel güvenlik ve sağlık işlerinde yazılı onayla aşılabilir; bu yüzden de yalnız uyarıdır.
export const DAILY_LIMIT = 11, REST_LIMIT = 11, DAY_HOURS = 24, NIGHT_LIMIT = 7.5;
/** Aralığın yarısından çoğu 20.00–06.00 arasında mı. start/end: 'YYYY-AA-GGTSS:DD' (yerel saat). */
export function isNightWork(start, end) {
  // Duvar saatiyle bakılır (saatin değiştiği gece de 20.00–06.00'dır)
  const duvar = v => Date.parse(v + 'Z'), a = duvar(start), b = duvar(end), first = duvar(start.slice(0, 10) + 'T00:00'), H = 3600000;
  if (!(b > a)) return false;
  let night = 0;
  for (let day = first - 24 * H; day < b; day += 24 * H) night += Math.max(0, Math.min(b, day + 30 * H) - Math.max(a, day + 20 * H));
  return night > (b - a) / 2;
}
export const requiredBreak = hours => hours > 7.5 ? 60 : hours > 4 ? 30 : 15;
export function laborWarnings(s, r, index = null) {
  if (!r.start || !r.end || !(instant(r.end) > instant(r.start))) return [];
  const out = [], date = r.start.slice(0, 10);
  const attendanceOf = (id, day) => index ? index.get(id + ':' + day) : s.attendance.find(x => x.personId === id && x.date === day);
  for (const id of r.personIds ?? []) {
    const name = s.people.find(x => x.id === id)?.name || id, own = personHours(r, id);
    const others = s.supports.filter(x => x.id !== r.id && isActive(x) && x.personIds.includes(id));
    const total = others.filter(x => x.start.slice(0, 10) === date).reduce((sum, x) => sum + personHours(x, id), own);
    const a = attendanceOf(id, date);
    const day = Math.max(total, a?.status === 'present' && Number.isFinite(a.hours) ? a.hours : 0);
    if (day > DAILY_LIMIT + 1e-9) out.push({ personId: id, name, code: 'day11', message: `Günlük çalışma ${durationText(day)} saat; 11 saat sınırını aşıyor` });
    else if (day > NIGHT_LIMIT + 1e-9 && isNightWork(r.start, r.end)) out.push({ personId: id, name, code: 'night', message: `Gece çalışması ${durationText(day)} saat; 7,5 saat sınırını aşıyor` });
    // Mola ve iki gün arası dinlenme ancak saat aralığı biliniyorsa denetlenir.
    if (!timed(r)) continue;
    if (own > 4 && Number(r.breakMinutes || 0) < requiredBreak(own)) out.push({ personId: id, name, code: 'break', message: `Mola ${Number(r.breakMinutes || 0)} dk; bu süre için en az ${requiredBreak(own)} dk ara dinlenmesi gerekir` });
    // Önceki ve sonraki günün çalışması: destek kayıtları ve saatli puantaj. Aynı gün içindeki parçalar tek iş günüdür.
    const blocks = day => [...others.filter(x => timed(x) && x.start.slice(0, 10) === day), ...[attendanceOf(id, day)].filter(x => x?.status === 'present' && x.start && x.end)];
    const gaps = [...blocks(addDays(date, -1)).map(x => (instant(r.start) - instant(x.end)) / 3600000), ...blocks(addDays(date, 1)).map(x => (instant(x.start) - instant(r.end)) / 3600000)];
    const rest = Math.min(...gaps.filter(x => x >= 0), Infinity);
    if (rest < REST_LIMIT - 1e-9) out.push({ personId: id, name, code: 'rest', message: `İki çalışma günü arasında ${durationText(rest)} saat dinlenme var; en az 11 saat olmalı` });
  }
  return out;
}
// ---------- Vardiya toplamı ve çakışma uyarısı (kullanıcı kararı, 18 Aralık 2026: yalnız uyarı, engel yok) ----------
// Bir kişinin aynı gün aynı vardiyadaki desteklerinin toplamı "vardiyanın net süresi + mesai payı"nı aşarsa uyarılır
// (A vardiyasında 7,5 + 7,5 saat iki bölüme). Saat aralıklı (eski) kayıt, başka bölüme verilmiş vardiya
// kaydının penceresiyle çakışıyorsa da uyarılır: iki kayıt aynı saatleri iki kez sayıyor olabilir.
export const shiftOvertimeHours = s => Number(setting(s, 'shiftOvertimeHours'));
export const shiftNetHours = sh => { const t = shiftTimes(sh, '2000-01-01'); return Math.max(0, (instant(t.end) - instant(t.start)) / 3600000 - shiftBreak(sh) / 60); };
export function shiftWarnings(s, r) {
  if (!r.start || !r.end || !(instant(r.end) > instant(r.start))) return [];
  const out = [], date = r.start.slice(0, 10), sh = r.shiftId ? s.shifts?.find(x => x.id === r.shiftId) : null;
  for (const id of r.personIds ?? []) {
    const name = s.people.find(x => x.id === id)?.name || id;
    const others = s.supports.filter(x => x.id !== r.id && isActive(x) && x.personIds.includes(id));
    if (sh && !timed(r)) {
      const total = others.filter(x => x.shiftId === r.shiftId && !timed(x) && x.start.slice(0, 10) === date).reduce((sum, x) => sum + personHours(x, id), personHours(r, id));
      const limit = shiftNetHours(sh) + shiftOvertimeHours(s);
      if (total > limit + 1e-9) out.push({ personId: id, name, code: 'shiftTotal', message: `${sh.name} vardiyasında toplam ${durationText(total)} saat destek; vardiya süresi ve mesai payı (${durationText(limit)}) aşılıyor` });
    }
    // Saat aralıklı kayıt ile vardiya kaydı: biri saatli, öteki vardiyalı olan ve pencereleri kesişen kayıtlar.
    const clash = others.find(x => timed(x) !== timed(r) && instant(x.start) < instant(r.end) && instant(x.end) > instant(r.start));
    if (clash) out.push({ personId: id, name, code: 'overlap', message: `Aynı saatlerde başka bir destek kaydıyla çakışıyor (${clash.code})` });
  }
  return out;
}
/** Formda, onay kutusunda ve kayıt ayrıntısında gösterilen bütün uyarılar (hiçbiri kaydı engellemez). */
export const warnings = (s, r, index = null) => [...leaveWarnings(s, r), ...laborWarnings(s, r, index), ...shiftWarnings(s, r)];
const hoursText = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' sa'; };
// Uyumsuz destek: işe gelmeme, puantaj aralığı dışı veya çalışma süresini aşma. Eksik puantaj yalnızca veri uyarısıdır.
export const mismatches = (s, r, index) => issues(s, r, index).filter(x => x.code !== 'missing');
export const blockedIssues = (s, r, index) => mismatches(s, r, index).length > 0 && !r.issueResolved;
// Puantaj kontrol listesi: yalnız etkin (reddedilmemiş, geri çekilmemiş) kayıtların uyarıları. Başlıktaki açık
// sayı ile incelenen sayının toplamı satır sayısına eşittir (M33).
export function attendanceChecks(s, index = attendanceIndex(s), now = new Date()) {
  const rows = s.supports.filter(isActive).flatMap(r => issues(s, r, index, now).map(v => ({ ...v, request: r })));
  const open = rows.filter(x => !x.request.issueResolved);
  return { rows, open, reviewed: rows.length - open.length };
}
// Geri çekme: kaydı giren bölüm. Uyumsuzluk nedeniyle iptal: iki bölümden biri. Yönetici her ikisini yapabilir.
export const canWithdraw = (u, r) => isActive(r) && writable(u, r.fromDept);
export const canCancelMismatch = (s, u, r, index) => isActive(r) && (writable(u, r.fromDept) || writable(u, r.toDept)) && mismatches(s, r, index).length > 0;
// Kaydın karar geçmişi, olduğu sırayla. Son karar zamanı yalnız bekleyen kayıtta anlamlıdır; geri çekilen ya da
// iptal edilen kaydın eski kararı "geçerli" gibi değil, önceki karar olarak verilir (M16).
export function decisionTrail(s, r) {
  const out = [{ kind: 'submitted', at: r.submittedAt }];
  if (r.status === 'pending') out.push({ kind: 'deadline', at: due(s, r).toISOString() });
  const was = r.status === 'cancelled' ? r.cancelledFrom : r.status;
  if (r.decidedAt && ['approved', 'rejected'].includes(was)) out.push({ kind: 'decision', status: was, by: r.decidedBy, at: r.decidedAt, auto: r.source === 'auto', current: r.status !== 'cancelled' });
  if (r.status === 'cancelled') out.push({ kind: 'cancelled', cancelKind: r.cancelKind, by: r.cancelledBy, at: r.cancelledAt, reason: r.cancelReason || '' });
  return out;
}
// Aynı kişinin, saatleri [start, end) ile çakışan etkin kaydı (yalnız saat aralıklı kayıtlar arasında).
export const overlapping = (s, personId, start, end, exceptId = null) => s.supports.find(r => r.id !== exceptId && isActive(r) && timed(r)
  && r.personIds.includes(personId) && instant(start) < instant(r.end) && instant(end) > instant(r.start));
// Vardiya + saat kaydında çift giriş: aynı kişi, aynı gün, aynı vardiya ve aynı alan bölüm. Aynı vardiyada iki ayrı bölüme
// destek ya da mesaiye kalıp başka vardiyada devam etmek ayrı kayıttır, engellenmez. Vardiyası olmayan eski kayıt (ya da
// saat aralıklı kayıt) ile karşılaştırmada gün ve alan bölüm yeter.
export const duplicateOf = (s, personId, { date, shiftId, toDept }, exceptId = null) => s.supports.find(r => r.id !== exceptId && isActive(r)
  && r.personIds.includes(personId) && r.start.slice(0, 10) === date && (r.shiftId === shiftId || !r.shiftId || !shiftId) && r.toDept === toDept);
export const counted = (s, r, index) => r.status === 'approved' && r.realized && !(setting(s, 'excludeIssues') && blockedIssues(s, r, index));

// ---------- İşlem geçmişi ----------
// Demoda sahip başka kullanıcıyı seçerek işlem yaparsa (yetki akışını dene) geçmişe gerçek kişi yazılır:
// "Demo Yönetici (Derya olarak)" (kullanıcı kararı, 18 Aralık 2026). u.asBy sunucuda (context) konur.
// İngilizce açılmış demo alanında veri İngilizce yazıldığı için ek de İngilizcedir (u.asEn).
export const actorName = u => !u.asBy ? u.name : u.asEn ? `${u.asBy} (as ${String(u.name).split(' · ')[0]})` : `${u.asBy} (${String(u.name).split(' · ')[0]} olarak)`;
export function record(s, u, action, detail, now = new Date()) {
  s.events.unshift({ id: uid(), time: now.toISOString(), user: actorName(u), userId: u.id ?? null, ...(u.asById ? { realUserId: u.asById } : {}), action, detail });
}

// ---------- Geçmiş tarih kontrolü ----------
// Destekler genelde ertesi gün veya ertesi hafta girilir. Bu yüzden son 'entryBackDays' gün serbesttir.
// Haftalık kapanış açıksa, kapanış anı geçtiğinde önceki haftalar kilitlenir. Kilitli tarihler için yöneticinin açtığı pencere gerekir.
export function entryFloor(s, now = new Date()) {
  const t = today(now);
  let floor = addDays(t, -Number(setting(s, 'entryBackDays')));
  if (setting(s, 'weeklyClose')) {
    const monday = addDays(t, -((new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7));
    const closeDay = addDays(monday, Number(setting(s, 'weeklyCloseDay')) - 1);
    const hour = kurulumSaati(now);
    const passed = t > closeDay || (t === closeDay && hour >= Number(setting(s, 'weeklyCloseHour')));
    const lockedBefore = passed ? monday : addDays(monday, -7);
    if (lockedBefore > floor) floor = lockedBefore;
  }
  return floor;
}
export function periodOpen(s, u, r, now = new Date()) {
  if (r.start.slice(0, 10) >= entryFloor(s, now)) return true;
  const dept = s.departments.find(d => d.id === r.fromDept);
  const t = now.getTime();
  return s.windows.some(w => !w.closed
    && w.dateFrom <= r.start.slice(0, 10) && w.dateTo >= r.end.slice(0, 10)
    && instant(w.validFrom).getTime() <= t && instant(w.validUntil).getTime() >= t
    && (w.scope === 'all'
      || (w.scope === 'location' && w.locationIds.includes(dept?.locationId))
      || (w.scope === 'department' && w.deptIds.includes(r.fromDept))
      || (w.scope === 'combined' && w.locationIds.includes(dept?.locationId) && w.deptIds.includes(r.fromDept)))
    && (!w.userIds?.length || w.userIds.includes(u.id)));
}

export const ensure = (condition, message) => { if (!condition) throw new Error(message); };

// ---------- Arka plan kuralları: otomatik onay ve son gün hatırlatması ----------
// Otomatik onayı kimse vermez: kuralları kim tetiklerse tetiklesin (zamanlayıcı, demo alanının okunması,
// yöneticinin "Kuralları çalıştır" düğmesi) işlem geçmişinde ve kararda aktör Sistemdir.
export const SYSTEM = Object.freeze({ id: null, name: 'Sistem' });
export function runRules(s, u, now = new Date()) {
  let approved = 0, queued = 0;
  const index = attendanceIndex(s);
  for (const r of s.supports) {
    if (r.status !== 'pending') continue;
    const deadline = due(s, r), remaining = deadline - now;
    // Ayrılış tarihinden sonraki desteği sistem onaylamaz: uyarıyı bir yetkili görüp karar verir (18 Aralık 2026).
    if (setting(s, 'autoApprove') && remaining <= 0 && (!setting(s, 'holdIssues') || !blockedIssues(s, r, index)) && !leaveWarnings(s, r).length) {
      Object.assign(r, { status: 'approved', source: 'auto', decidedAt: now.toISOString(), decidedBy: 'Sistem' });
      record(s, SYSTEM, 'Otomatik onay', r.code, now);
      approved++;
      continue;
    }
    if (setting(s, 'autoApprove') && remaining > 0 && remaining <= setting(s, 'reminderHours') * 3600000) {
      const key = r.id + ':' + r.submittedAt;
      if (s.notifications.some(n => n.key === key)) continue;
      const recipients = s.users.filter(a => a.active && a.role === 'manager' && scopeDepts(s, a).includes(r.toDept) && !isAuthor(a, r)).map(a => a.email).filter(Boolean);
      s.notifications.unshift({
        id: uid(), key, requestId: r.id, time: now.toISOString(), deadline: deadline.toISOString(), recipients,
        subject: 'Destek onayı için son gün · ' + r.code,
        body: r.code + ' numaralı destek kaydı için son onay/ret zamanı: ' + deadline.toLocaleString('tr-TR', { timeZone: saatDilimi() }) + '. Destek Merkezi / Onay kutusu ekranından inceleyebilirsiniz.',
        status: 'draft'
      });
      queued++;
    }
  }
  return { approved, queued };
}

// ---------- Destek kaydı değişiklik özeti ----------
const SUPPORT_FIELDS = ['fromDept', 'toDept', 'personIds', 'start', 'end', 'breakMinutes', 'realized', 'note', 'shiftId', 'hours'];
const FIELD_LABELS = { fromDept: 'veren bölüm', toDept: 'alan bölüm', personIds: 'personel', start: 'başlangıç', end: 'bitiş', breakMinutes: 'mola', realized: 'kayıt türü', note: 'açıklama', shiftId: 'vardiya', hours: 'destek saati' };
function changedFields(old, r) {
  return SUPPORT_FIELDS.filter(k => JSON.stringify(old[k]) !== JSON.stringify(r[k])).map(k => FIELD_LABELS[k]);
}
// Formdan gelen değerlerle kayıt aynı mı? (sayı/metin, kişi sırası ve boş vardiya farkı değişiklik sayılmaz)
const supportShape = x => ({ fromDept: x.fromDept, toDept: x.toDept, personIds: [...(x.personIds ?? [])].sort(), start: x.start, end: x.end,
  breakMinutes: Number(x.breakMinutes), realized: !!x.realized, note: String(x.note || '').slice(0, 1000), shiftId: x.shiftId || null,
  hours: [...(x.personIds ?? [])].sort().map(id => Math.round((x.hours ? parseHours(x.hours[id]) : netHours(x)) * 100) / 100) });
export const sameSupport = (old, p) => !!old && JSON.stringify(supportShape(old)) === JSON.stringify(supportShape(p));
// Değişiklik yapılmadan "Onaya gönder" bekleyen ya da onaylı kaydı yeniden onaya düşürmez, süresini de uzatmaz (M14).
// Reddedilen ve iptal edilen kayıt değişmeden yeniden gönderilebilir (yeniden onaya sunma).
export const NO_CHANGE = 'Kayıtta değişiklik yok; kayıt olduğu gibi kaldı.';
export const unchangedResubmit = (old, p) => !!old && ['pending', 'approved'].includes(old.status) && sameSupport(old, p);

// Onaylı planlanan destek saatleri, kişileri ve bölümleri aynı kalarak "gerçekleşti" yapılırsa onayı korunur: karşı
// bölüm aynı desteği ikinci kez onaylamaz. Açıklama değişikliği de onayı bozmaz (kullanıcı kararı, 15 Aralık 2026).
export const keepsApproval = (old, p) => !!old && old.status === 'approved' && !old.realized && !!p.realized
  && JSON.stringify({ ...supportShape(old), realized: 0, note: 0 }) === JSON.stringify({ ...supportShape(p), realized: 0, note: 0 });
// Metnin görünen hâli: yapıştırılan sıfır genişlikli boşluk (U+200B) ve benzeri görünmez karakter zorunlu alanı doldurmaz.
export const gorunenMetin = v => typeof v === 'string' ? v.replace(/\p{DI}/gu, '').normalize('NFC').trim() : '';   // NFC: Mac'teki ayrışık "ö" iki karakter sayılmaz
// Sicile göre kişi. Birebir yazım kişinin kendisidir. Yalnız benzeyen (görünmez karakter, ayrışık harf) sicil sessizce yazmaz:
// aynı görünen tek kayıt varsa { kisi, benzer: true } döner ve çağıran bunu ekranda ya da işlem kaydında söyler; birden çoksa
// (pasif olan ve sunucunun başka bölümde gördüğü sicilIkizi dahil) kişi seçilmez, { ikizler } döner. Görünen sicil boşsa benzer
// aranmaz. Dizin bir kez kurulur: dosyada on bin satır olabilir.
export function sicilDizini(people) {
  const birebir = new Map(), benzer = new Map();
  for (const p of people) {
    if (!birebir.has(p.code)) birebir.set(p.code, p);
    const k = gorunenMetin(p.code);
    if (benzer.has(k)) benzer.get(k).push(p); else benzer.set(k, [p]);
  }
  return code => {
    const c = String(code ?? '').trim(), k = gorunenMetin(c);
    if (c && birebir.has(c)) return { kisi: birebir.get(c) };
    const adaylar = (k && benzer.get(k)) || [];
    if (adaylar.length === 1 && !adaylar[0].sicilIkizi) return { kisi: adaylar[0], benzer: true };
    return adaylar.length ? { ikizler: adaylar } : {};
  };
}
// İletide iki nokta yok: "Satır 2: …" içinde çeviri kalıbı son iki noktadan bölünür, kalanı Türkçe kalırdı.
export const ikizIletisi = (code, ikizler) => ikizler.length < 2
  ? `Sicil ${kisa(code)} belirsiz. ${ikizler[0].name} ile aynı görünen sicil başka bölümde de var, yazımları farklı. Satır alınmadı; yönetici Tanımlar'dan birinin sicilini düzeltmeli.`
  : `Sicil ${kisa(code)} belirsiz. Yazımı farklı ama aynı görünen kayıtlar var (${ikizler.slice(0, 10).map(p => p.name).join(', ') + (ikizler.length > 10 ? ' …' : '')}). Satır alınmadı; yönetici Tanımlar'dan birinin sicilini düzeltmeli.`;
export const benzerIletisi = (code, kisi) => `Sicil ${kisa(code)} kayıttakiyle aynı görünüyor ama yazımı farklı; ${kisi.name} sayıldı.`;
// Aynı görünen sicili olan kişiler. İkiz ancak birinin sicili görünen hâlinden farklıysa olur; olağan veride ilk süzgeçte biter.
function sicilIkizleri(people) {
  const supheli = new Set(people.filter(p => !/^[\x20-\x7e]*$/.test(p.code)).map(p => gorunenMetin(p.code)).filter(Boolean));
  if (!supheli.size) return new Set();
  const say = new Map();
  for (const p of people) { const k = gorunenMetin(p.code); if (supheli.has(k)) say.set(k, [...(say.get(k) ?? []), p.id]); }
  return new Set([...say.values()].filter(x => x.length > 1).flat());
}
export const REASON_MIN = 10;   // ret gerekçesinin en az uzunluğu
export const FUTURE_DAYS = 365; // destek en çok bu kadar ileri tarihe girilir
// Giriş ve çıkış saatlerinden net çalışma süresi: aralık − mola. Mola vardiyadan, vardiya yoksa yasal ara dinlenmesinden.
export function workedHours(start, end, shift = null) {
  const span = (instant(end) - instant(start)) / 3600000;
  const rest = shift ? shiftBreak(shift) : span > 8 ? 60 : span > 4.25 ? 30 : 15;
  return Math.round(Math.max(0, span * 60 - rest)) / 60;
}
// Aynı kişi ve günün kayıtlı puantajı yeni satırdan farklı mı? Aktarım zamanı ve dosya süresi sayılmaz.
const puantajDegeri = x => JSON.stringify([x.status, x.label || null, x.start || null, x.end || null, x.hours == null ? null : Math.round(x.hours * 100) / 100, x.shiftId || null]);
export const puantajFarkli = (eski, yeni) => puantajDegeri(eski) !== puantajDegeri(yeni);
/** Dosya satırından saklanacak değerler (denetlenmiş satır). Saatler varsa süre saatlerden hesaplanır; dosyadaki süre silinmez (fileHours, M49). */
export function puantajSatiri(raw, shifts) {
  const key = raw.shift ? adAnahtari(raw.shift) : '', shift = key ? (shifts ?? []).find(x => adAnahtari(x.id) === key || adAnahtari(x.name) === key) : null;
  const hasTimes = raw.start || raw.end, present = raw.status === 'present', hasHours = raw.hours !== undefined && raw.hours !== null && raw.hours !== '';
  const fileHours = hasHours && present ? +raw.hours : null, hours = hasTimes && present ? workedHours(raw.start, raw.end, shift) : fileHours;
  return { status: raw.status, label: raw.label ? String(raw.label).slice(0, 40) : null, start: hasTimes ? raw.start : null, end: hasTimes ? raw.end : null, hours, ...(hasTimes && fileHours !== null ? { fileHours } : {}), shiftId: shift?.id ?? null };
}
/** İçe aktarma kontrol adımı: üzerine farklı değer yazılacak kayıtlar. A'nın eski dosyası, B'nin düzeltmesini uyarısız siliyordu (2 Ocak 2027). */
export function ezilecekPuantaj(s, rows, sicilden = sicilDizini(s.people)) {
  const kayitli = new Map(s.attendance.map(x => [x.id, x]));
  return rows.flatMap(raw => {
    const kisi = sicilden(raw.code).kisi, eski = kisi && kayitli.get(kisi.id + ':' + raw.date);
    if (!eski) return [];
    const yeni = puantajSatiri(raw, s.shifts);
    return puantajFarkli(eski, yeni) ? [{ satir: raw._row, ad: kisi.name, date: raw.date, eski, yeni }] : [];
  });
}
/** Kontrol adımında gösterilen ezilecek kayıtların izi: sunucu kaydederken aynı izi bulamazsa arada puantaj değişmiştir. */
export function ezilecekIzi(ezilecek) {
  let h = 5381;
  for (const c of JSON.stringify(ezilecek.map(x => [x.eski.id, puantajDegeri(x.eski)]))) h = (h * 33 + c.codePointAt(0)) % 9007199254740;
  return ezilecek.length + ':' + h;
}
export const HOURS_TOLERANCE = 0.5; // dosyadaki süre bundan fazla sapıyorsa uyarı gösterilir (saat)

// ---------- Excel aktarımı yardımcıları ----------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** İletiye konan değer kısaltılır, tek satıra iner: dosyadan gelen uzun metin iletiyi büyütmesin, sunucuyu oyalamasın. */
export const kisa = v => {
  const s = String(v).trimStart(), m = s.slice(0, 200).replace(/\s+/g, ' ').trim();
  if (m.length <= 60 && s.trimEnd().length <= 200) return m;
  // Görünen karakter bütün kalır: emoji (aile, ten rengi) ve harf + işaret ortasından kesilmez. Tek başına 60'ı aşan karakterde yarım çift atılır.
  let n = 0;
  for (const { index, segment } of new Intl.Segmenter('tr').segment(m)) { if (index + segment.length > 60) break; n = index + segment.length; }
  return m.slice(0, n || 60).replace(/[\ud800-\udbff]$/, '') + '…';
};
const satirNo = (raw, yoksa) => Number.isSafeInteger(raw?._row) ? raw._row : yoksa;
const SICIL_EN_FAZLA = 60;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const validDate = d => DATE.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().startsWith(d);
const validTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const MAX_IMPORT_ROWS = 10000;
const CODE = /^[A-Za-z0-9_-]{2,16}$/;

/**
 * Kayıttaki kişiler o gün bu bölümden destek verebilir mi: ayrılış, bölüm, çift giriş, çakışma, günde 24 saat. Kayıt girilirken
 * ve geri alınan ret kaydı yeniden etkinleştirirken (undoDecision) aynı denetim çalışır.
 */
function kisiDenetle(s, p) {
  for (const id of p.personIds) {
    // Bölüm, desteğin günündeki bölümdür (deptOn): bölüm değiştiren kişinin eski bölümündeki desteği eski bölüm girer,
    // yeni bölüm başlamadan önceki günü yazamaz. Önceden bugünkü bölüme bakılıyordu (ön test, 18 Aralık 2026).
    const person = s.people.find(x => x.id === id), day = p.start.slice(0, 10);
    ensure(!leftOn(person, day), `${person?.name ?? 'Personel'} ${dateText(person?.leaveDate)} tarihinde ayrıldı; sonraki günlere destek girilemez.`);
    ensure(person && availableOn(person, day) && deptOn(person, day) === p.fromDept, 'Personelin bağlı bölümü veya aktifliği uygun değil.');
    // Aynı gün ikinci destek girilebilir (M12 kararı). Saati bilinmeyen kayıtta yalnız çift giriş engellenir.
    const twin = duplicateOf(s, id, { date: p.start.slice(0, 10), shiftId: p.shiftId || null, toDept: p.toDept }, p.id);
    if (p.hours || (twin && !timed(twin))) {
      ensure(!twin, `${s.people.find(x => x.id === id)?.name ?? 'Personel'} için bu gün, bu vardiyada aynı bölüme destek zaten girilmiş (${twin?.code}). Saati değişecekse o kaydı düzenleyin.`);
      continue;
    }
    const clash = overlapping(s, id, p.start, p.end, p.id);
    ensure(!clash, `${s.people.find(x => x.id === id)?.name ?? 'Personel'} için aynı saatlerde başka bir destek kaydı var (${clash?.code}).`);
  }
  // Bir günde 24 saatten fazla destek olamaz: aynı vardiyada iki bölüme 7,5 + 7,5 + 24 saat (39 saat) kabul ediliyordu.
  // Mesai ve aynı vardiyada bölünmüş destek serbest kalır; yalnız fiziksel olarak imkânsız toplam engellenir (ön test, 18 Aralık 2026).
  for (const id of p.personIds) {
    const day = otherHours(s, { id: p.id, start: p.start }, id) + personHours(p, id);
    ensure(day <= DAY_HOURS + 1e-9, `${s.people.find(x => x.id === id)?.name ?? 'Personel'} için bu güne toplam ${numText(day, 2)} saat destek yazılıyor; bir günde en çok ${DAY_HOURS} saat olabilir.`);
  }
}

export function applyAction(s, u, action, p, now = new Date()) {
  ensure(u.active, 'Kullanıcı hesabı pasif.');
  s.settings = { ...SETTINGS_DEFAULTS, ...s.settings };

  if (action === 'support') {
    if (p.shiftId) {
      // start/end vardiyanın penceresidir (sunucuda hesaplanır). Destek saati kişi başına yazılır; verilmezse normal süre.
      const sh = s.shifts?.find(x => x.id === p.shiftId);
      ensure(sh && sh.active !== false, 'Vardiya seçimi geçersiz.');
      const date = String(p.date || p.start || '').slice(0, 10);
      // Takvimde olmayan gün (31 Şubat, 29 Şubat 2027) API'den geliyordu; sunucu ertesi aya kaydırıp kabul ediyordu (tur 2, 19 Aralık 2026).
      ensure(validDate(date), 'Tarih seçin (takvimde olmayan bir gün yazılmış olabilir).');
      const ids = Array.isArray(p.personIds) ? p.personIds : [], given = p.hours && typeof p.hours === 'object' ? p.hours : {};
      const hours = Object.fromEntries(ids.map(id => [id, Object.hasOwn(given, id) ? Math.round(parseHours(given[id]) * 100) / 100 : normalHours(s)]));
      for (const id of ids) ensure(hours[id] > 0 && hours[id] <= 24, `${s.people.find(x => x.id === id)?.name ?? 'Personel'} için destek saati 0'dan büyük, en çok 24 olmalı.`);
      p = { ...p, ...shiftTimes(sh, date), hours };
    } else p = { ...p, hours: null };
    const old = p.id ? s.supports.find(r => r.id === p.id) : null;
    ensure(!p.id || old, 'Kayıt bulunamadı.');
    ensure(!unchangedResubmit(old, p), NO_CHANGE);
    ensure(writable(u, p.fromDept), 'Destek veren bölüm için kayıt yetkiniz yok.');
    ensure(!old || writable(u, old.fromDept), 'Mevcut kayıt için yetkiniz yok.');
    ensure(s.departments.some(d => d.id === p.fromDept) && s.departments.some(d => d.id === p.toDept), 'Bölüm seçimi geçersiz.');
    ensure(p.fromDept !== p.toDept, 'Destek veren ve alan bölüm farklı olmalı.');
    ensure(DATETIME.test(p.start) && DATETIME.test(p.end), 'Başlangıç ve bitiş YYYY-AA-GG SS:DD biçiminde olmalı.');
    ensure(validDate(p.start.slice(0, 10)) && validDate(p.end.slice(0, 10)) && validTime(p.start.slice(11)) && validTime(p.end.slice(11)), 'Başlangıç veya bitiş takvimde olmayan bir gün ya da saat.');
    const start = instant(p.start), end = instant(p.end);
    ensure(Number.isFinite(+start) && Number.isFinite(+end) && end > start, 'Başlangıç ve bitiş saatlerini kontrol edin.');
    ensure(p.start.slice(0, 10) <= addDays(today(now), FUTURE_DAYS), 'Destek en çok 1 yıl ileri tarihe girilebilir.');
    ensure((end - start) <= 36 * 3600000, 'Tek destek kaydı en fazla 36 saat olabilir.');
    ensure(Number.isFinite(+p.breakMinutes) && +p.breakMinutes >= 0 && +p.breakMinutes < (end - start) / 60000, 'Mola süresi çalışma aralığından kısa olmalı.');
    // Saat bilinmediği için vardiya sürerken kaydın türünü kullanıcı seçer; başlamamış vardiya gerçekleşmiş olamaz.
    if (p.hours) ensure(!p.realized || start <= now, 'Henüz başlamamış vardiyadaki destek "gerçekleşen" olarak girilemez. Planlanan olarak kaydedin.');
    else ensure(!p.realized || end <= now, 'Bitişi henüz gelmemiş destek "gerçekleşen" olarak girilemez. Planlanan olarak kaydedin.');
    // Simetrik kural: bitişi geçmiş destek planlanan olarak girilemez. Geçmiş tarihli planlanan kayıt onaylansa da
    // hiçbir zaman kesinleşmiyordu (M27). Böylece kaydın türü gönderildiği anda saatlerinden belli olur.
    ensure(p.realized || end > now, 'Bitişi geçmiş destek "planlanan" olarak girilemez. Gerçekleşen olarak kaydedin.');
    ensure(Array.isArray(p.personIds) && p.personIds.length > 0, 'En az bir personel seçin.');
    ensure(new Set(p.personIds).size === p.personIds.length, 'Aynı personel iki kez seçilemez.');
    kisiDenetle(s, p);
    if (p.shiftId) {
      const shift = s.shifts?.find(x => x.id === p.shiftId);
      const loc = s.departments.find(d => d.id === p.fromDept)?.locationId;
      ensure(shift && shift.active !== false && (!shift.locationId || shift.locationId === loc), 'Vardiya seçimi geçersiz.');
    }
    // Yöneticiye "Adminin dönem açması gerekiyor" demek yerine ne yapacağı söylenir (M61).
    ensure(periodOpen(s, u, p, now), u.role === 'admin' ? 'Bu tarih için giriş kapalı (geriye dönük süre veya haftalık kapanış). Önce Dönem yönetiminden bu tarih için giriş penceresi açın.' : 'Bu tarih için giriş kapalı (geriye dönük süre veya haftalık kapanış). Adminin dönem açması gerekiyor.');
    if (old) ensure(periodOpen(s, u, old, now), 'Mevcut kaydın dönemi kapalı.');
    // Talebe bağlı kayıt düzenlenince bağ korunur; sayı ve kapsam yeniden denetlenir (lib/talep.mjs).
    p.requestId = old ? old.requestId ?? null : p.requestId ?? null;
    talepDenetle(s, p, p.start.slice(0, 10));
    const keep = keepsApproval(old, p);
    const r = {
      id: old?.id || uid(),
      code: old?.code || nextCode(s),
      fromDept: p.fromDept, toDept: p.toDept, personIds: p.personIds, start: p.start, end: p.end,
      breakMinutes: +p.breakMinutes, realized: !!p.realized, note: String(p.note || '').slice(0, 1000),
      shiftId: p.shiftId || null, hours: p.hours, ...(p.requestId ? { requestId: p.requestId } : {}),
      status: 'pending', source: null, reason: '',
      submittedAt: now.toISOString(), submittedBy: u.id,
      createdAt: old?.createdAt || now.toISOString(), createdBy: old?.createdBy || u.id,
      issueResolved: false, issueHistory: old?.issueHistory ?? [],
      // Önceki her sürüm, verdiği kararla birlikte saklanır.
      history: old ? [...(old.history ?? []), {
        ...Object.fromEntries([...SUPPORT_FIELDS, 'status', 'source', 'reason', 'decidedAt', 'decidedBy', 'submittedAt', 'submittedBy', 'cancelKind', 'cancelReason', 'cancelledAt', 'cancelledBy'].map(k => [k, old[k] ?? null])),
        replacedAt: now.toISOString(), replacedBy: u.id
      }] : []
    };
    if (keep) Object.assign(r, Object.fromEntries(['status', 'source', 'reason', 'decidedAt', 'decidedBy', 'decidedById', 'submittedAt', 'submittedBy', 'issueResolved', 'issueNote', 'issueResolvedAt', 'issueResolvedBy'].filter(k => old[k] !== undefined).map(k => [k, old[k]])));
    ensure(!setting(s, 'blockIssues') || !blockedIssues(s, r), 'Puantaj uyuşmazlığı nedeniyle kayıt engellendi.');
    if (old) s.supports = s.supports.map(x => x.id === old.id ? r : x); else s.supports.unshift(r);
    const changes = old ? changedFields(old, r) : [];
    if (keep) record(s, u, 'Destek gerçekleşti olarak işaretlendi; onay korundu', r.code);
    else record(s, u, old ? 'Kayıt güncellendi; yeniden onaya gönderildi' : 'Destek onaya gönderildi',
      r.code + (old ? ' · önceki durum: ' + old.status + (changes.length ? ' · değişen: ' + changes.join(', ') : '') : ''));

  } else if (action === 'orgLevels') {
    // Hiyerarşi düzeyleri: en alttan üste adlar. Derinliği ve isimlendirmeyi kullanıcı belirler.
    ensure(u.role === 'admin', 'Hiyerarşi yetkisi yalnızca adminde.');
    const names = (p.levels ?? []).map(x => String(x ?? '').trim());
    ensure(names.length >= 1 && names.length <= MAX_LEVELS, 'Hiyerarşi 1–' + MAX_LEVELS + ' düzey olmalı.');
    ensure(names.every(x => (gorunenMetin(x).length >= 2 && x.length <= 40) || (x && levels(s).includes(x))), 'Düzey adları 2–40 karakter olmalı.');
    ensure(new Set(names.map(x => x.toLocaleLowerCase('tr'))).size === names.length, 'Düzey adları farklı olmalı.');
    const deepest = Math.max(1, ...(s.orgUnits ?? []).map(x => x.level));
    ensure(deepest <= names.length, 'Kaldırılan düzeyde tanımlı birimler var. Önce o birimleri silin veya düzeyi koruyun.');
    s.settings = { ...s.settings, orgLevels: names };
    record(s, u, 'Hiyerarşi düzeyleri güncellendi', names.join(' → '));

  } else if (action === 'deleteOrgUnit') {
    ensure(u.role === 'admin', 'Yetkiniz yok.');
    const unit = (s.orgUnits ?? []).find(x => x.id === p.id);
    ensure(unit, 'Birim bulunamadı.');
    ensure(!s.orgUnits.some(x => x.parentId === unit.id) && !s.departments.some(d => d.parentId === unit.id), 'Bu birime bağlı alt birimler var. Önce onları başka birime bağlayın.');
    s.orgUnits = s.orgUnits.filter(x => x.id !== unit.id);
    dropUnitScope(s, unit.id);
    record(s, u, 'Hiyerarşi birimi silindi', unit.name);

  } else if (action === 'decision') {
    const r = s.supports.find(r => r.id === p.id);
    ensure(r, 'Kayıt bulunamadı.');
    ensure(writable(u, r.toDept), 'Karşı bölüm onay yetkiniz yok.');
    ensure(!isAuthor(u, r), 'Kaydı oluşturan veya son düzenleyen kişi karar veremez. Farklı yetkili seçin.');
    ensure(r.status === 'pending', 'Yalnızca bekleyen kayıtlar sonuçlandırılabilir.');
    ensure(['approved', 'rejected'].includes(p.status), 'Geçersiz karar.');
    ensure(p.status !== 'rejected' || gorunenMetin(p.reason), 'Ret gerekçesi zorunlu.');
    ensure(p.status !== 'rejected' || gorunenMetin(p.reason).length >= REASON_MIN, `Ret gerekçesi en az ${REASON_MIN} karakter olmalı.`);
    Object.assign(r, { status: p.status, reason: String(p.reason || '').slice(0, 1000), source: 'manual', decidedAt: now.toISOString(), decidedBy: actorName(u), decidedById: u.id });
    record(s, u, p.status === 'approved' ? 'Destek onaylandı' : 'Destek reddedildi', r.code + (r.reason ? ' · ' + r.reason : ''));

  } else if (action === 'undoDecision') {
    const r = s.supports.find(r => r.id === p.id);
    ensure(r, 'Kayıt bulunamadı.');
    ensure(['approved', 'rejected'].includes(r.status), 'Geri alınacak bir karar yok.');
    ensure(benimKararim(u, r), 'Kararı yalnız veren kişi geri alabilir.');
    ensure(geriAlmaSuresi(r, now), `Karar ancak ilk ${GERI_ALMA_DAKIKA} dakika içinde geri alınabilir. Sonrasında kaydı veren bölüm geri çekip yeniden gönderir.`);
    ensure(!sistemOnaylar(s, r, now), 'Onay süresi doldu; kayıt beklemeye dönerse sistem onu hemen onaylar. Karar geri alınamaz.');
    const onceki = r.status, gerekce = r.reason;
    // Reddedilen kayıt sayılmıyordu; yeri bu arada dolmuş olabilir (aynı kişiye başka kayıt, talebe başka gönderim).
    if (onceki === 'rejected') { kisiDenetle(s, r); talepDenetle(s, r, r.start.slice(0, 10)); }
    Object.assign(r, { status: 'pending', source: null, reason: '', decidedAt: null, decidedBy: null, decidedById: null });
    record(s, u, 'Karar geri alındı', r.code + ' · önceki durum: ' + onceki + (gerekce ? ' · ' + gerekce : ''));

  } else if (action === 'supportBatch') {
    // Toplu giriş: kayıtlar önce bir kopya üzerinde denenir; tek hata varsa hiçbiri kaydedilmez.
    ensure(Array.isArray(p.items) && p.items.length >= 1 && p.items.length <= 300, 'Toplu girişte 1–300 kayıt olmalı.');
    const trial = structuredClone(s), errors = [];
    p.items.forEach((item, i) => {
      ensure(!item.id, 'Toplu giriş yalnızca yeni kayıt açar.');
      try { applyAction(trial, u, 'support', item, now); } catch (e) { errors.push('Satır ' + satirNo(item, i + 1) + ': ' + e.message); }
    });
    if (errors.length) throw new Error(errors.length + ' kayıtta hata var, hiçbir kayıt açılmadı.\n' + errors.slice(0, 25).join('\n'));
    Object.assign(s, trial);
    record(s, u, 'Toplu destek girişi', p.items.length + ' kayıt onaya gönderildi');

  } else if (action === 'cancel') {
    // Kayıt silinmez: durum 'cancelled' olur, gerekçe ve önceki durum saklanır. Düzenlenip yeniden onaya gönderilebilir.
    const r = s.supports.find(r => r.id === p.id);
    ensure(r, 'Kayıt bulunamadı.');
    ensure(['withdraw', 'mismatch'].includes(p.kind), 'İptal türü geçersiz.');
    ensure(isActive(r), 'Bu kayıt zaten reddedilmiş veya iptal edilmiş.');
    if (p.kind === 'withdraw') ensure(canWithdraw(u, r), 'Kaydı yalnızca destek veren bölümün yetkilisi geri çekebilir.');
    else ensure(canCancelMismatch(s, u, r), 'Bu kayıtta açık bir puantaj uyuşmazlığı yok veya iptal yetkiniz yok.');
    // Yönetici de önce dönem açar: kapanmış dönemin kesinleşen sayısı iz bırakmadan değişmesin (M13 kararı).
    ensure(periodOpen(s, u, r, now), u.role === 'admin' ? 'Kaydın dönemi kapalı. Önce Dönem yönetiminden bu tarih için giriş penceresi açın.' : 'Kaydın dönemi kapalı. Geri çekmek için adminin dönem açması gerekiyor.');
    ensure(r.status === 'pending' || gorunenMetin(p.reason), 'Onaylanmış kaydı geri çekmek için gerekçe zorunlu.');
    ensure(p.kind === 'withdraw' || gorunenMetin(p.reason), 'İptal gerekçesi zorunlu.');
    Object.assign(r, {
      cancelledFrom: r.status, status: 'cancelled', cancelKind: p.kind, cancelReason: String(p.reason || '').slice(0, 1000),
      cancelledAt: now.toISOString(), cancelledBy: actorName(u), cancelledById: u.id
    });
    record(s, u, p.kind === 'withdraw' ? 'Destek geri çekildi' : 'Uyumsuz destek iptal edildi',
      r.code + ' · önceki durum: ' + r.cancelledFrom + (r.cancelReason ? ' · ' + r.cancelReason : ''));

  } else if (action === 'resolve') {
    const r = s.supports.find(r => r.id === p.id);
    ensure(r && writable(u, r.toDept), 'İnceleme yetkiniz yok.');
    // İnceleme, sistem onayının önündeki bekletmeyi kaldırır: kaydı giren kendi uyuşmazlığını kapatırsa kaydı dolaylı
    // olarak kendisi onaylamış olur (iki bölümün yetkilisi olan kullanıcıda açıktı; ön test, 18 Aralık 2026).
    ensure(!isAuthor(u, r), 'Kaydı oluşturan veya son düzenleyen kişi uyuşmazlığı inceleyemez. Farklı yetkili seçin.');
    ensure(gorunenMetin(p.reason), 'İnceleme açıklaması zorunlu.');
    Object.assign(r, { issueResolved: true, issueNote: String(p.reason).slice(0, 1000), issueResolvedAt: now.toISOString(), issueResolvedBy: actorName(u) });
    record(s, u, 'Puantaj uyuşmazlığı incelendi', r.code + ' · ' + r.issueNote);

  } else if (action === 'window') {
    ensure(u.role === 'admin', 'Dönem açma yetkisi yalnızca adminde.');
    ensure(validDate(p.dateFrom) && validDate(p.dateTo) && p.dateFrom <= p.dateTo, 'Tarih aralığı geçersiz.');
    ensure(instant(p.validUntil) > instant(p.validFrom), 'İzin bitişi başlangıçtan sonra olmalı.');
    ensure(gorunenMetin(p.reason), 'Açılış gerekçesi zorunlu.');
    ensure(String(p.reason).length <= 1000, 'Açılış gerekçesi en çok 1000 karakter olabilir.');
    ensure(['all', 'location', 'department', 'combined'].includes(p.scope), 'Kapsam geçersiz.');
    ensure(!['location', 'combined'].includes(p.scope) || p.locationIds?.length, 'Lokasyon seçin.');
    ensure(!['department', 'combined'].includes(p.scope) || p.deptIds?.length, 'Bölüm seçin.');
    s.windows.unshift({ ...p, id: uid(), closed: false, createdBy: u.name });
    record(s, u, 'Geçmiş dönem açıldı', p.dateFrom + ' / ' + p.dateTo + ' · ' + p.reason);

  } else if (action === 'closeWindow') {
    ensure(u.role === 'admin', 'Yetkiniz yok.');
    const w = s.windows.find(x => x.id === p.id);
    ensure(w, 'Dönem bulunamadı.');
    w.closed = true;
    record(s, u, 'Dönem kapatıldı', w.dateFrom + ' / ' + w.dateTo);

  } else if (action === 'settings') {
    ensure(u.role === 'admin', 'Parametre yetkiniz yok.');
    const num = (key, min, max, label) => {
      const v = Number(p[key] ?? setting(s, key));
      ensure(Number.isInteger(v) && v >= min && v <= max, label + ' ' + min + '–' + max + ' arasında olmalı.');
      return v;
    };
    const days = num('days', 1, 90, 'Onay süresi (gün)');
    const reminderHours = num('reminderHours', 1, days * 24, 'Hatırlatma zamanı (saat)');
    const normal = Math.round(parseHours(p.normalHours ?? setting(s, 'normalHours')) * 100) / 100;
    ensure(normal >= 1 && normal <= 12, 'Normal destek süresi 1–12 saat arasında olmalı.');
    const shiftOver = Math.round(parseHours(p.shiftOvertimeHours ?? setting(s, 'shiftOvertimeHours')) * 100) / 100;
    ensure(shiftOver >= 0 && shiftOver <= 12, 'Vardiyada mesai payı 0–12 saat arasında olmalı.');
    const entryBackDays = num('entryBackDays', 0, 60, 'Geriye dönük giriş süresi (gün)');
    const weeklyCloseDay = num('weeklyCloseDay', 1, 7, 'Haftalık kapanış günü');
    const weeklyCloseHour = num('weeklyCloseHour', 0, 23, 'Haftalık kapanış saati');
    const flags = {};
    for (const key of BOOLEAN_SETTINGS) {
      if (p[key] === undefined) continue;
      ensure(typeof p[key] === 'boolean', 'Parametre değeri geçersiz: ' + key);
      flags[key] = p[key];
    }
    s.settings = { ...s.settings, ...flags, days, reminderHours, normalHours: normal, shiftOvertimeHours: shiftOver, entryBackDays, weeklyCloseDay, weeklyCloseHour };
    delete s.settings.entryGraceHours;
    record(s, u, 'Parametreler güncellendi', days + ' gün otomatik onay · ' + entryBackDays + ' gün geriye dönük giriş' + (s.settings.weeklyClose ? ' · haftalık kapanış açık' : ''));

  } else if (action === 'definition') {
    ensure(u.role === 'admin', 'Tanım yetkiniz yok.');
    const { kind, value } = p;
    ensure(['locations', 'departments', 'people', 'users', 'shifts', 'orgUnits'].includes(kind), 'Tanım geçersiz.');
    s.shifts ??= [];
    s.orgUnits ??= [];
    const old = value?.id ? s[kind].find(x => x.id === value.id) : null;
    // Eskiden görünmez karakterle kaydedilmiş ad ve sicil, dokunulmadıkça düzenlemeyi ve pasife almayı engellemez
    ensure(gorunenMetin(value?.name) || (old?.name && value.name === old.name), 'Ad zorunlu.');
    ensure(!value.id || old || kind === 'users', 'Tanım bulunamadı.');
    let id = value.id;
    if (['locations', 'departments', 'shifts', 'orgUnits'].includes(kind) && !old) {
      // Bölüm ve lokasyonun kodu, Excel dosyalarında kullanılacak kısa ve kalıcı kimliğidir.
      const code = String(value.code ?? '').trim().toLocaleUpperCase('tr');
      // Vardiya kodu tek harf olabilir (A, B, C); bölüm ve lokasyon kodu en az 2 karakter.
      ensure((kind === 'shifts' ? /^[A-Za-z0-9_-]{1,16}$/ : CODE).test(code), kind === 'shifts' ? 'Vardiya kodu 1–16 karakter olmalı (ör. A).' : 'Kod 2–16 karakter olmalı; harf, rakam, - ve _ kullanılabilir.');
      ensure(!s[kind].some(x => x.id.toLocaleUpperCase('tr') === code), 'Bu kod zaten kullanılıyor.');
      // Hiyerarşide departman ve üst birim kodları birbirinden de farklı olmalı.
      if (kind === 'departments' || kind === 'orgUnits') ensure(![...s.departments, ...s.orgUnits].some(x => x.id.toLocaleUpperCase('tr') === code), 'Bu kod hiyerarşide başka bir birimde kullanılıyor.');
      id = code;
    }
    if (kind === 'departments') ensure(s.locations.some(x => x.id === value.locationId), 'Lokasyon seçin.');
    // Her tanım türü yalnızca kendi alanlarını saklar (formdan gelen ilgisiz alanlar atılır).
    const v = { id: id || uid(), name: value.name.trim().slice(0, 120), active: value.active !== false };
    if (kind === 'departments') {
      v.locationId = value.locationId;
      if (value.parentId) {
        ensure(levels(s).length > 1 && s.orgUnits.some(u => u.id === value.parentId && u.level === 2), 'Üst birim geçersiz.');
        v.parentId = value.parentId;
      }
    }
    if (kind === 'orgUnits') {
      const depth = levels(s).length, level = Number(old?.level ?? value.level);
      ensure(Number.isInteger(level) && level >= 2 && level <= depth, 'Düzey geçersiz.');
      v.level = level;
      if (value.parentId) {
        ensure(s.orgUnits.some(u => u.id === value.parentId && u.level === level + 1), 'Üst birim bir üst düzeyden seçilmeli.');
        v.parentId = value.parentId;
      }
      if (!old) dropUnitScope(s, v.id); // aynı kodlu eski birimden kalan yetki yeni birime geçmesin
    }
    if (kind === 'shifts') {
      ensure(validTime(value.start) && validTime(value.end) && value.start !== value.end, 'Vardiya başlangıç ve bitiş saatini SS:DD biçiminde girin.');
      ensure(!value.locationId || s.locations.some(x => x.id === value.locationId), 'Lokasyon geçersiz.');
      const meal = Number(value.mealMinutes ?? 0), tea = Number(value.teaMinutes ?? 0);
      ensure(Number.isInteger(meal) && meal >= 0 && meal <= 180 && Number.isInteger(tea) && tea >= 0 && tea <= 120, 'Yemek molası 0–180, çay molası 0–120 dakika olmalı.');
      const length = ((+value.end.slice(0, 2) * 60 + +value.end.slice(3)) - (+value.start.slice(0, 2) * 60 + +value.start.slice(3)) + 1440) % 1440;
      ensure(meal + tea < length, 'Molalar vardiya süresinden kısa olmalı.');
      Object.assign(v, { start: value.start, end: value.end, mealMinutes: meal, teaMinutes: tea, locationId: value.locationId || null });
    }
    if (kind === 'people') {
      ensure(s.departments.some(x => x.id === value.deptId), 'Bölüm seçin.');
      const code = String(value.code ?? '').trim();
      ensure((gorunenMetin(code) || (code && code === old?.code)) && !s.people.some(x => x.id !== value.id && (x.code === code || (code !== old?.code && gorunenMetin(x.code) === gorunenMetin(code)))), 'Sicil boş veya başka personele ait.');
      ensure(code.length <= SICIL_EN_FAZLA || code === old?.code, `Sicil en çok ${SICIL_EN_FAZLA} karakter olabilir.`);
      v.code = code;
      v.deptId = value.deptId;
      ensure(!value.startDate || validDate(value.startDate), 'İşe giriş tarihi geçersiz.');
      if (value.startDate) v.startDate = value.startDate;
      ensure(!value.leaveDate || validDate(value.leaveDate), 'Ayrılış tarihi geçersiz.');
      ensure(!value.leaveDate || !value.startDate || value.leaveDate >= value.startDate, 'Ayrılış tarihi işe giriş tarihinden önce olamaz.');
      if (value.leaveDate) v.leaveDate = value.leaveDate;
      v.deptHistory = old?.deptHistory ?? [];
      if (old && old.deptId !== value.deptId) {
        const from = value.deptFrom || today(now);
        ensure(validDate(from), 'Bölüm değişikliği tarihi geçersiz.');
        ensure(!v.deptHistory.length || from >= v.deptHistory.at(-1).until, 'Bölüm değişikliği tarihi önceki değişiklikten önce olamaz.');
        v.deptHistory = [...v.deptHistory, { deptId: old.deptId, until: from }];
      }
    }
    if (kind === 'users') {
      ensure(['admin', 'manager', 'auditor'].includes(value.role), 'Rol geçersiz.');
      // Değişmeyen eski e-posta yeniden denetlenmez: sınırdan önce yazılmış uzun adres hesabı düzenlenemez, pasife alınamaz yapmasın
      ensure(typeof value.email === 'string' && ((old && value.email === old.email) || (value.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))), 'Geçerli e-posta girin.');
      ensure(!s.users.some(x => x.id !== value.id && x.email.toLowerCase() === value.email.toLowerCase()), 'E-posta başka kullanıcıya ait.');
      ensure((value.deptIds ?? []).every(id => s.departments.some(d => d.id === id)), 'Bölüm yetkisi geçersiz.');
      // Eski sürümde silinmiş birimden kalan yetki düşer; yeni verilen geçersiz birim yine reddedilir
      const orgUnitIds = (value.orgUnitIds ?? []).filter(id => (s.orgUnits ?? []).some(x => x.id === id) || !old?.orgUnitIds?.includes(id));
      ensure(orgUnitIds.every(id => (s.orgUnits ?? []).some(x => x.id === id)), 'Hiyerarşi yetkisi geçersiz.');
      Object.assign(v, { email: value.email.trim(), role: value.role, deptIds: value.deptIds ?? [], orgUnitIds: value.role === 'manager' ? orgUnitIds : [] });
      ensure(!(value.id === u.id && (value.active === false || value.role !== 'admin')), 'Kendi yönetici yetkinizi kaldıramazsınız.');
    }
    const idx = s[kind].findIndex(x => x.id === v.id);
    if (idx < 0) s[kind].push(v); else s[kind][idx] = v;
    const later = kind === 'people' && v.leaveDate && v.leaveDate !== old?.leaveDate ? afterLeave(s, v) : [];
    record(s, u, 'Tanım kaydedildi', v.name + (kind === 'people' && old && old.deptId !== v.deptId ? ' · bölüm değişti: ' + old.deptId + ' → ' + v.deptId : '')
      + (kind === 'people' && (v.leaveDate ?? null) !== (old?.leaveDate ?? null) ? ' · ayrılış: ' + (old?.leaveDate ? dateText(old.leaveDate) : '—') + ' → ' + (v.leaveDate ? dateText(v.leaveDate) : '—') : '')
      + (later.length ? ' · ayrılıştan sonraki kayıtlar: ' + later.map(r => r.code).join(', ') : '')
      + (kind === 'users' ? ' · ' + userChange(s, old, v) : ''));

  } else if (action === 'import') {
    ensure(u.role === 'admin', 'İçe aktarma yetkisi yalnızca adminde.');
    ensure(p.kind === 'attendance' && Array.isArray(p.rows) && p.rows.length && p.rows.length <= MAX_IMPORT_ROWS, 'Dosya 1–' + MAX_IMPORT_ROWS + ' satır içermeli.');
    const rows = [], keys = new Set(), errors = [], benzerler = new Map(), sicildenKisi = sicilDizini(s.people);
    let differing = 0;
    const fail = (raw, i, message) => errors.push('Satır ' + satirNo(raw, i + 2) + ': ' + message);
    p.rows.forEach((raw, i) => {
      if (!raw || typeof raw !== 'object') return fail(raw, i, 'Satır okunamadı.');
      if (!validDate(raw.date)) return fail(raw, i, 'Tarih geçersiz (' + kisa(raw.date ?? 'boş') + ').');
      if (p.kind === 'attendance') {
        // Şablonun örnek satırı (ÖRNEK-1…) gerçek puantajı ezmesin (M21); kural ortak içe aktarma paketinde (ornekSatirMi).
        if (ornekSatirMi([String(raw.code ?? '')])) return fail(raw, i, 'Şablondaki örnek satır. Silin ya da kendi verinizle değiştirin.');
        const { kisi: person, benzer, ikizler } = sicildenKisi(raw.code);
        if (ikizler) return fail(raw, i, ikizIletisi(raw.code, ikizler));
        if (!person) return fail(raw, i, 'Bilinmeyen sicil: ' + kisa(raw.code ?? 'boş'));
        if (!['present', 'absent'].includes(raw.status)) return fail(raw, i, 'Durum present veya absent olmalı.');
        const hasTimes = raw.start || raw.end;
        if (hasTimes && !(DATETIME.test(raw.start ?? '') && DATETIME.test(raw.end ?? '') && instant(raw.end) > instant(raw.start))) return fail(raw, i, 'Giriş/çıkış birlikte ve doğru sırada olmalı.');
        if (hasTimes && instant(raw.end) - instant(raw.start) > 24 * 3600000) return fail(raw, i, 'Giriş–çıkış 24 saati aşamaz.');
        if (benzer) benzerler.set(person.id, person.name);
        const id = person.id + ':' + raw.date;
        if (keys.has(id)) return fail(raw, i, 'Aynı sicil ve tarih dosyada tekrar ediyor.');
        keys.add(id);
        if (raw.shift) {
          const key = adAnahtari(raw.shift);
          if (!(s.shifts ?? []).some(x => adAnahtari(x.id) === key || adAnahtari(x.name) === key)) return fail(raw, i, 'Bilinmeyen vardiya: ' + kisa(raw.shift));
        }
        const hasHours = raw.hours !== undefined && raw.hours !== null && raw.hours !== '';
        if (hasHours && !(Number.isFinite(+raw.hours) && +raw.hours >= 0 && +raw.hours <= 24)) return fail(raw, i, 'Çalışma süresi 0–24 saat olmalı.');
        if (hasHours && hasTimes && +raw.hours > (instant(raw.end) - instant(raw.start)) / 3600000 + 1e-9) return fail(raw, i, 'Çalışma süresi giriş–çıkış aralığından uzun olamaz.');
        const deger = puantajSatiri(raw, s.shifts);
        if (deger.fileHours !== undefined && Math.abs(deger.fileHours - deger.hours) > HOURS_TOLERANCE + 1e-9) differing++;   // fark büyükse ekranda uyarılır (M49)
        rows.push({ id, personId: person.id, date: raw.date, ...deger, importedAt: now.toISOString(), importId: null });
      }
    });
    // Hatalı satır varsa hiçbir kayıt değişmez; bütün hatalar birlikte bildirilir.
    if (errors.length) throw new Error(errors.length + ' satırda hata var, hiçbir kayıt değiştirilmedi.\n' + errors.slice(0, 25).join('\n') + (errors.length > 25 ? '\n… ve ' + (errors.length - 25) + ' hata daha.' : ''));
    // Kişi kontrol adımına bakarken başkası aynı günü düzelttiyse kaydetmeden yeniden sorulur. Alanı göndermeyen betik eskisi gibi yazar.
    if (p.ezilecek !== undefined && p.ezilecek !== ezilecekIzi(ezilecekPuantaj(s, p.rows, sicildenKisi))) throw Object.assign(new Error('Kontrol adımından sonra kayıtlı puantaj değişti; hiçbir kayıt yazılmadı. Yenilenen kontrol sonucuna bakıp yeniden kaydet.'), { kod: 'puantaj_degisti' });
    const importId = uid();
    // Dizin: her satırda bütün puantajı aramak 10.000 satırlık dosyada, bir yıllık puantajda dakikalar sürüyordu
    const place = new Map(s[p.kind].map((x, i) => [x.id, i]));
    let ezilen = 0;
    for (const row of rows) {
      if (p.kind === 'attendance') row.importId = importId;
      const idx = place.get(row.id);
      if (idx === undefined) { place.set(row.id, s[p.kind].length); s[p.kind].push(row); } else { if (puantajFarkli(s[p.kind][idx], row)) ezilen++; s[p.kind][idx] = row; }
    }
    let rechecked = 0;
    if (p.kind === 'attendance') {
      // Sadece puantajı değişen kişi-günlere ait destek kayıtları yeniden incelemeye düşer; eski not saklanır.
      for (const r of s.supports) {
        if (!r.personIds.some(id => keys.has(id + ':' + r.start.slice(0, 10)))) continue;
        if (r.issueResolved) {
          r.issueHistory = [...(r.issueHistory ?? []), { note: r.issueNote, resolvedAt: r.issueResolvedAt ?? null, resolvedBy: r.issueResolvedBy ?? null, clearedAt: now.toISOString(), clearedBy: 'Puantaj güncellemesi · ' + importId.slice(0, 8) }];
          rechecked++;
        }
        r.issueResolved = false;
        r.issueNote = null;
      }
      s.imports = [{ id: importId, time: now.toISOString(), user: u.name, rows: rows.length, fileName: String(p.fileName ?? '').slice(0, 120) }, ...(s.imports ?? [])].slice(0, 100);
    }
    record(s, u, 'Excel/CSV içe aktarıldı', p.kind + ' · ' + rows.length + ' satır' + (rechecked ? ' · ' + rechecked + ' incelenmiş kayıt yeniden kontrole alındı' : '') + (ezilen ? ' · ' + ezilen + ' kaydın üzerine farklı değer yazıldı' : '') + (differing ? ' · ' + differing + ' satırda süre farkı' : '')
      + (benzerler.size ? ' · yazımı farklı sicille eşleşenler: ' + [...benzerler.values()].slice(0, 20).join(', ') + (benzerler.size > 20 ? ' …' : '') : ''));

  } else if (action === 'request' || action === 'closeRequest') {
    talepIslemi(s, u, action, p, now);

  } else if (action === 'rules') {
    ensure(u.role === 'admin', 'Kural çalıştırma yetkiniz yok.');
    const result = runRules(s, u, now);
    record(s, u, 'Kurallar çalıştırıldı', result.approved + ' otomatik onay, ' + result.queued + ' bildirim taslağı');

  } else throw new Error('İşlem tanınmadı.');
  return s;
}

// Kod, en büyük mevcut numaranın bir fazlasıdır; ileride silme eklenirse de çakışmaz.
function nextCode(s) {
  const max = s.supports.reduce((m, r) => Math.max(m, Number(/^DST-(\d+)$/.exec(r.code)?.[1] ?? 0)), 0);
  return 'DST-' + String(max + 1).padStart(4, '0');
}

export function seed(ownerId, email, now = new Date()) {
  const date = today(now);
  const old = new Date(now - 8 * 86400000).toISOString(), near = new Date(now - 6.5 * 86400000).toISOString();
  const s = {
    locations: [{ id: 'IST', name: 'Gebze Ana Dağıtım Merkezi' }, { id: 'BUR', name: 'Tuzla Aktarma Deposu' }],
    departments: [{ id: 'TOP', name: 'Toplama', locationId: 'IST', parentId: 'CIK' }, { id: 'SEV', name: 'Sevkiyat', locationId: 'IST', parentId: 'CIK' }, { id: 'MAL', name: 'Mal Kabul', locationId: 'IST', parentId: 'GIR' }, { id: 'STK', name: 'Aktarma', locationId: 'BUR', parentId: 'GIR' }],
    orgUnits: [{ id: 'CIK', name: 'Çıkış Operasyonları Müdürlüğü', level: 2, parentId: 'LOJ', active: true }, { id: 'GIR', name: 'Giriş ve Stok Müdürlüğü', level: 2, parentId: 'LOJ', active: true }, { id: 'LOJ', name: 'Operasyon Direktörlüğü', level: 3, parentId: null, active: true }],
    people: [{ id: 'p1', code: '1001', name: 'Kadir Özer', deptId: 'TOP', active: true }, { id: 'p2', code: '1002', name: 'Ebru Yalçın', deptId: 'TOP', active: true }, { id: 'p3', code: '1003', name: 'Cengiz Bal', deptId: 'SEV', active: true }, { id: 'p4', code: '1004', name: 'Hüseyin Arı', deptId: 'MAL', active: true }, { id: 'p5', code: '1005', name: 'Yusuf Kaplan', deptId: 'STK', active: true }, { id: 'p6', code: '1006', name: 'Okan Taş', deptId: 'MAL', active: true }],
    users: [{ id: ownerId, name: 'Demo Yönetici', email: email || 'admin@example.com', role: 'admin', deptIds: [], active: true }, { id: 'u-top', name: 'Sevgi Kara · Toplama', email: 'toplama@example.com', role: 'manager', deptIds: ['TOP'], active: true }, { id: 'u-sev', name: 'Halil Ekinci · Sevkiyat', email: 'sevkiyat@example.com', role: 'manager', deptIds: ['SEV'], active: true }, { id: 'u-mal', name: 'Erkan Tunç · Mal Kabul', email: 'malkabul@example.com', role: 'manager', deptIds: ['MAL'], active: true }, { id: 'u-stk', name: 'Ahmet Doğan · Aktarma', email: 'stok@example.com', role: 'manager', deptIds: ['STK'], active: true }, { id: 'u-read', name: 'Rapor İzleyicisi', email: 'rapor@example.com', role: 'auditor', deptIds: [], active: true }],
    shifts: [
      { id: 'A', name: 'A', start: '07:00', end: '15:30', mealMinutes: 30, teaMinutes: 30, locationId: null, active: true },
      { id: 'B', name: 'B', start: '15:30', end: '00:00', mealMinutes: 30, teaMinutes: 30, locationId: null, active: true },
      { id: 'C', name: 'C', start: '23:30', end: '08:00', mealMinutes: 30, teaMinutes: 30, locationId: null, active: true }],
    supports: [], attendance: [], volumes: [], windows: [], events: [], notifications: [], imports: [],
    settings: { ...SETTINGS_DEFAULTS, orgLevels: ['Bölüm', 'Müdürlük', 'Direktörlük'] }, isDemo: true
  };
  const items = [['TOP', 'SEV', ['p1'], 8, 12, 'approved', 'u-top', true], ['MAL', 'TOP', ['p4'], 9, 13, 'approved', 'u-mal', true], ['TOP', 'SEV', ['p2'], 13, 17, 'pending', 'u-top', true], ['SEV', 'MAL', ['p3'], 8, 11, 'pending', 'u-sev', true], ['MAL', 'SEV', ['p4'], 14, 17, 'rejected', 'u-mal', true], ['STK', 'TOP', ['p5'], 9, 15, 'pending', 'u-stk', false], ['MAL', 'SEV', ['p6'], 14, 18, 'pending', 'u-mal', true]];
  const notes = ['Yükleme dalgası için destek', 'Sabah iş yükü dengesi', 'Öğleden sonra sevkiyat desteği', 'İade kabul desteği', 'Plan değişikliği nedeniyle reddedildi', 'Sayım öncesi planlanan destek', 'Dönem sonu operasyon desteği'];
  // Her karar karar verenle ve zamanıyla saklanır; kayıt girilmeden onaya gönderilemez (çok gözlü tarama M3, M4).
  const iso = ms => new Date(ms).toISOString();
  const managerOf = dept => s.users.find(x => x.role === 'manager' && x.deptIds.includes(dept));
  items.forEach((x, i) => {
    const decided = x[5] !== 'pending';
    // Planlanan örnek kayıt (x[7] false) bitişi geçmişse ertesi güne alınır: planlanan kayıt geçmişe girilemez (M27).
    const day = !x[7] && instant(date + 'T' + String(x[4]).padStart(2, '0') + ':00') <= now ? addDays(date, 1) : date;
    const end = day + 'T' + String(x[4]).padStart(2, '0') + ':00';
    // Karar verilmiş kayıtlar en geç iki saat önce (gerçekleşense bitişinden sonra) girilip sonra sonuçlandı.
    // Bekleyenlerden ikisi günler önce planlanan olarak girildi: biri otomatik onay süresini doldurmuş, biri son güne girmiş örnek.
    const realized = x[7] && instant(end) <= (decided ? now : new Date(i === 6 ? old : i === 3 ? near : now));
    const entered = decided ? iso(realized ? Math.max(instant(end).getTime(), now - 2 * 3600000) : now - 2 * 3600000) : i === 6 ? old : i === 3 ? near : now.toISOString();
    const decider = decided ? managerOf(x[1]) : null;
    // Demo kaydı da vardiya + saat ile tutulur; x[3]–x[4] yalnız örneğin giriş/karar zamanlarını kurmak içindir.
    const win = shiftTimes(s.shifts[0], day);
    s.supports.push({
      id: 'r' + i, code: 'DST-' + String(i + 1).padStart(4, '0'), fromDept: x[0], toDept: x[1], personIds: x[2],
      ...win, hours: Object.fromEntries(x[2].map(id => [id, i === 1 ? 7.5 : x[4] - x[3]])),
      status: x[5], createdBy: x[6], submittedBy: x[6],
      // Örnek veride de kural geçerli: girildiği anda bitişi gelmemiş destek planlanan sayılır.
      realized,
      submittedAt: entered, createdAt: entered, note: notes[i],
      shiftId: 'A',
      source: decided ? 'manual' : null, reason: i === 4 ? 'İhtiyaç iptal edildi.' : '', issueResolved: false, issueHistory: [], history: [],
      ...(decided ? { decidedAt: iso((Date.parse(entered) + now.getTime()) / 2), decidedBy: decider.name, decidedById: decider.id } : {})
    });
  });
  // Bugünün puantajı gün bitmeden gelmez: gece 01:40'ta açılan alanda herkes 18:30'a kadar "İşe geldi" görünüyordu (M50).
  // Bugün için yalnız önceden bilinen yıllık izin var (DST-0003'ün uyumsuzluk örneği).
  s.attendance.push({ id: 'p2:' + date, personId: 'p2', date, status: 'absent', label: 'Yıllık izin', start: null, end: null, importedAt: now.toISOString() });
  seedEvents(s, s.supports);
  record(s, s.users[0], 'Örnek çalışma alanı hazırlandı', 'Tüm kayıtlar sentetiktir.', now);
  return s;
}

// Örnek kayıtların işlem geçmişi: gönderim, karar (sistem onayı dahil) ve geri çekme kendi zamanıyla. İşlem geçmişinde
// tek satır vardı ("Örnek çalışma alanı hazırlandı"); 36 örnek karar izlenemiyordu (M26).
function seedEvents(s, list) {
  const userName = id => s.users.find(x => x.id === id)?.name ?? id;
  const userId = name => s.users.find(x => x.name === name)?.id ?? null;
  const add = (time, user, id, action, detail) => time && s.events.push({ id: uid(), time, user, userId: id, action, detail });
  for (const r of list) {
    add(r.submittedAt, userName(r.submittedBy), r.submittedBy, 'Destek onaya gönderildi', r.code);
    const decided = r.status === 'cancelled' ? r.cancelledFrom : r.status;
    if (r.decidedAt && ['approved', 'rejected'].includes(decided)) {
      if (r.source === 'auto') add(r.decidedAt, SYSTEM.name, null, 'Otomatik onay', r.code);
      else add(r.decidedAt, r.decidedBy, r.decidedById ?? userId(r.decidedBy), decided === 'approved' ? 'Destek onaylandı' : 'Destek reddedildi', r.code + (decided === 'rejected' && r.reason ? ' · ' + r.reason : ''));
    }
    if (r.status === 'cancelled') add(r.cancelledAt, r.cancelledBy, r.cancelledById ?? userId(r.cancelledBy), r.cancelKind === 'withdraw' ? 'Destek geri çekildi' : 'Uyumsuz destek iptal edildi',
      r.code + ' · önceki durum: ' + r.cancelledFrom + (r.cancelReason ? ' · ' + r.cancelReason : ''));
  }
  s.events.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}

// Yetki geçmişi: kullanıcı tanımında rol, durum ve kapsam "eski → yeni" yazılır (kim kime ne verdi tek satırda okunur).
const ROLE_NAMES = { admin: 'Sistem yöneticisi', manager: 'Bölüm yetkilisi', auditor: 'Rapor izleyicisi' };
function userChange(s, old, v) {
  const role = x => (ROLE_NAMES[x.role] ?? x.role) + (x.active === false ? ' (pasif)' : '');
  const scope = x => [...(x.deptIds ?? []).map(id => s.departments.find(d => d.id === id)?.name ?? id),
    ...(x.orgUnitIds ?? []).map(id => (s.orgUnits ?? []).find(o => o.id === id)?.name ?? id)].join(', ') || '—';
  if (!old) return 'yeni: ' + role(v) + ' · kapsam: ' + scope(v);
  const parts = [];
  if (role(old) !== role(v)) parts.push(role(old) + ' → ' + role(v));
  if (scope(old) !== scope(v)) parts.push('kapsam: ' + scope(old) + ' → ' + scope(v));
  return parts.join(' · ') || 'yetki değişmedi';
}

// Kullanıcının yetkisi dışındaki verileri tarayıcıya göndermeden önce ayıklar.
export function scoped(s, u) {
  if (u.role === 'admin') return s;
  // Sığ kopya: her dizi aşağıda süzülerek yeniden kurulur, değişen satır kopyalanır. Bütün durumu kopyalamak bir yıllık
  // veride her bölüm yetkilisi isteğinde ~0,2 sn sürüyordu (DST-02).
  const v = { ...s };
  // Mesai, kişinin o günkü bütün desteklerinden hesaplanır; görünmeyen kayıtlar da sayılsın diye sonuç kayda yazılır.
  v.supports = v.supports.filter(r => access(u, r.fromDept) || access(u, r.toDept));
  // Yalnız ekranda görünecek kişilerin kayıtları hesaba girer: 12 bin kaydın hepsi her istekte sıralanıyordu (DST-06 yük testi).
  const gorunen = new Set(v.supports.flatMap(r => r.personIds));
  const over = overtimeIndex({ ...s, supports: s.supports.filter(r => r.personIds.some(id => gorunen.has(id))) });
  v.supports = v.supports.map(r => ({ ...r, overtime: Object.fromEntries(r.personIds.filter(id => over.has(r.id + ':' + id)).map(id => [id, over.get(r.id + ':' + id)])) }));
  v.imports = [];
  // Talebi isteyen ve gönderebilecek bölümler görür; gönderim sayısı görünmeyen destekleri de içerir (yalnız sayı).
  v.requests = (s.requests ?? []).filter(q => talepGorur(s, u, q)).map(q => ({ ...q, sent: gonderilen(s, q) }));
  // Puantaj gizliliği (M32 kararı): yönetici dışındaki roller yalnız kendi bölümünün puantajını görür ve izin/rapor
  // kodunu (sağlık verisi olabilir) görmez. Başka bölümden gelen destek personelinin yalnız destek günü kalır; uyumsuzluk
  // kontrolü bunsuz "Puantaj verisi yok" derdi. Bu satırlar puantaj ekranında listelenmez (limited).
  const needed = new Set(v.supports.flatMap(r => r.personIds.map(id => id + ':' + r.start.slice(0, 10))));
  const own = new Set(v.people.filter(p => u.deptIds.includes(p.deptId)).map(p => p.id));
  v.attendance = v.attendance.filter(a => own.has(a.personId) || (gorunen.has(a.personId) && needed.has(a.personId + ':' + a.date)))
    .map(a => ({ ...a, label: a.status === 'absent' ? null : a.label, ...(own.has(a.personId) ? {} : { limited: true }) }));
  // Kullanıcı listesi, başkalarının işlem kaydı ve bildirimler yalnız yöneticide (rapor izleyicisi dahil, 18 Ara kararı)
  v.users = v.users.filter(x => x.id === u.id);
  v.events = v.events.filter(x => x.userId ? x.userId === u.id : x.user === u.name);
  v.notifications = [];
  // Aynı görünen sicilin ötekisi yetkilinin göremediği bölümde olabilir; istemci süzülmüş listeden bunu bilemez
  const ikiz = sicilIkizleri(s.people);
  if (ikiz.size) v.people = v.people.map(p => ikiz.has(p.id) ? { ...p, sicilIkizi: true } : p);
  if (u.role !== 'auditor') {
    const ids = new Set(v.supports.flatMap(r => r.personIds));
    // Bölüm değiştiren kişi eski bölümünde de görünür: eski bölüm, kişinin o bölümdeki günleri için destek girer.
    v.people = v.people.filter(p => access(u, p.deptId) || ids.has(p.id) || (p.deptHistory ?? []).some(h => access(u, h.deptId)));
    v.windows = v.windows.filter(w => w.scope === 'all' || w.deptIds?.some(d => access(u, d)) || w.locationIds?.some(l => s.departments.some(d => d.locationId === l && access(u, d.id))));
  }
  return v;
}

// Örnek çalışma alanı için son günlerin sentetik geçmişi (puantaj ve destek). Sabit tohumla hep aynı veri üretilir.
export function sampleHistory(s, now = new Date(), days = 28) {
  let seedValue = 20261111;
  const rand = () => { seedValue = (seedValue * 1664525 + 1013904223) % 4294967296; return seedValue / 4294967296; };
  const pick = list => list[Math.floor(rand() * list.length)];
  const managers = { TOP: 'Sevgi Kara · Toplama', SEV: 'Halil Ekinci · Sevkiyat', MAL: 'Erkan Tunç · Mal Kabul', STK: 'Ahmet Doğan · Aktarma' };
  const creators = { TOP: 'u-top', SEV: 'u-sev', MAL: 'u-mal', STK: 'u-stk' };
  const pairs = [['TOP', 'SEV'], ['MAL', 'TOP'], ['SEV', 'MAL'], ['TOP', 'MAL'], ['MAL', 'SEV'], ['SEV', 'TOP'], ['STK', 'TOP']];
  const created = [];
  for (let back = days - 1; back >= 1; back--) {
    const date = addDays(today(now), -back);
    if (new Date(date + 'T00:00:00Z').getUTCDay() === 0) continue; // pazar
    const present = new Set();
    for (const p of s.people) {
      const absent = rand() < 0.06;
      if (!absent) present.add(p.id);
      s.attendance.push({ id: p.id + ':' + date, personId: p.id, date, status: absent ? 'absent' : 'present', label: absent ? pick(['İzinli', 'Raporlu']) : 'Geldi',
        start: absent ? null : date + 'T07:30', end: absent ? null : date + 'T' + pick(['16:30', '17:30', '18:30']), hours: null, importedAt: now.toISOString() });
    }
    const used = new Set();
    const count = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < count; k++) {
      const [from, to] = pick(pairs);
      const candidates = s.people.filter(p => p.deptId === from && !used.has(p.id));
      if (!candidates.length) continue;
      // Ara sıra işe gelmeyen kişiye de destek girilmiş olsun (uyumsuz destek örneği).
      const pool = rand() < 0.08 ? candidates : candidates.filter(p => present.has(p.id));
      if (!pool.length) continue;
      const person = pick(pool);
      used.add(person.id);
      // Destekler çoğunlukla tam vardiya (7,5 saat); ara sıra 2–4 saat, A vardiyasında bazen 2 saat mesaili.
      const full = pick(['A', 'A', 'A', 'B', 'B', 'C', null]), shiftId = full ?? 'A';
      const sh = s.shifts.find(x => x.id === shiftId);
      const [h1, h2] = pick([[9, 13], [13, 15], [10, 12]]);
      const times = shiftTimes(sh, date), over = full === 'A' && back % 5 === 0;
      const hours = { [person.id]: full ? normalHours(s) + (over ? 2 : 0) : h2 - h1 };
      // Kişinin o günkü puantajı da aynı vardiyadadır (sentetik verinin tutarlı olması için).
      const att = s.attendance.find(a => a.id === person.id + ':' + date);
      if (att && att.status === 'present' && sh) Object.assign(att, { start: times.start, end: over ? date + 'T17:30' : times.end, shiftId });
      const roll = rand();
      const status = roll < 0.85 ? 'approved' : roll < 0.93 ? 'rejected' : 'cancelled';
      const at = times.start;
      const delay = pick([0, 0, 1, 1, 1, 2, 3, 6]);
      const enteredDate = new Date(Math.min(instant(addDays(date, delay) + 'T' + (delay ? '09:30' : '18:00')).getTime(), now.getTime()));
      const entered = enteredDate.toISOString();
      let decided = new Date(Math.min(enteredDate.getTime() + (2 + rand() * 60) * 3600000, now.getTime())).toISOString();
      // Sistem onayı yalnız otomatik onay süresi dolduğunda ve o anda verilir; süresi dolmamışsa kayıt elle onaylanmıştır (M2).
      const deadline = enteredDate.getTime() + Number(setting(s, 'days')) * 86400000;
      let source = status === 'approved' ? (rand() < 0.2 ? 'auto' : 'manual') : status === 'rejected' ? 'manual' : null;
      if (source === 'auto') { if (deadline <= now.getTime()) decided = new Date(deadline).toISOString(); else source = 'manual'; }
      created.push({
        id: 'h' + date.replaceAll('-', '') + k, fromDept: from, toDept: to, personIds: [person.id], start: times.start, end: times.end,
        breakMinutes: times.breakMinutes, realized: instant(times.end) <= now, status, note: 'Örnek geçmiş kayıt', shiftId, hours,
        source,
        decidedBy: status === 'cancelled' ? null : source === 'auto' ? 'Sistem' : managers[to], decidedAt: status === 'cancelled' ? null : decided,
        ...(source === 'manual' ? { decidedById: creators[to] } : {}),
        reason: status === 'rejected' ? 'İhtiyaç kalmadı.' : '',
        ...(status === 'cancelled' ? { cancelKind: 'withdraw', cancelReason: 'Plan değişti.', cancelledBy: managers[from], cancelledAt: decided, cancelledFrom: 'approved' } : {}),
        // Kayıtlar genelde aynı gün akşam, ertesi gün veya ertesi hafta girilir.
        createdBy: creators[from], submittedBy: creators[from], submittedAt: entered, createdAt: entered,
        issueResolved: false, issueHistory: [], history: []
      });
    }
  }
  let n = s.supports.length;
  for (const r of created) r.code = 'DST-' + String(++n).padStart(4, '0');
  s.supports.push(...created.reverse());
  seedEvents(s, created);
  // Karşılanmayı bekleyen iki talep: biri herkese, biri tek bölüme açık (lib/talep.mjs).
  let day = addDays(today(now), 1);
  if (new Date(day + 'T00:00:00Z').getUTCDay() === 0) day = addDays(day, 1);
  s.requests = [['TLP-0002', 'SEV', 3, [], 'Kampanya sevkiyatı, hat başında paletleme'], ['TLP-0001', 'MAL', 2, ['TOP'], 'Konteyner boşaltma']].map(([code, toDept, count, fromDepts, note]) => ({
    id: 'h-' + code, code, toDept, date: day, shiftId: 'A', count, fromDepts, note, closed: false, createdAt: now.toISOString(), createdBy: creators[toDept]
  }));
  return s;
}
