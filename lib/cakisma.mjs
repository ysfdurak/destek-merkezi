// Aynı kaydı iki kişi değiştirince: uyarı neyin değiştiğini "eski → yeni" söyler, kararı verene kaydın güncel hâlini gösterir ve
// kişinin kendi kaydına "başka biri" demez (2 Ocak 2027). Uyarı yalnız "değişti" diyordu: yine de kaydeden, ötekinin neyini
// sildiğini görmüyordu; ret ve geri çekme pencerelerinde kayıt hiç görünmüyordu.
import { SETTINGS_DEFAULTS, applyAction, dateText, dateTimeText, durationText, numText, personHours } from './domain.mjs';
import { levels } from './org.mjs';
import { gorulenKayit } from './kayit-surumu.mjs';

const DURUM = { pending: 'Onay bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
const ROL = { admin: 'Sistem yöneticisi', manager: 'Bölüm yetkilisi', auditor: 'Rapor izleyicisi' };
const GUN = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const ad = (liste, id) => id ? liste?.find(x => x.id === id)?.name ?? String(id) : '';
const adlar = (liste, ids) => (ids ?? []).map(id => ad(liste, id)).join(', ');
const evet = x => x ? 'Evet' : 'Hayır';
const gun = x => x ? dateText(x) : '';
const kisiler = (r, s) => r.personIds.map(id => ad(s.people, id) + ' ' + numText(personHours(r, id), 2)).join(', ');
const ETKIN = ['Durum', r => r.active === false ? 'Pasif' : 'Aktif'], AD = ['Ad / tanım', r => r.name];

// Her alan: [etiket, okuma(kayıt, veri)]. Yeni alan eklenince tests/cakisma.test.mjs burada da ister.
export const ALANLAR = {
  supports: [
    ['Durum', r => DURUM[r.status]], ['Destek veren bölüm', (r, s) => ad(s.departments, r.fromDept)], ['Destek alan bölüm', (r, s) => ad(s.departments, r.toDept)],
    ['Tarih', r => gun(r.start)], ['Vardiya', (r, s) => ad(s.shifts, r.shiftId)],
    ['Başlangıç', r => r.shiftId ? '' : dateTimeText(r.start)], ['Bitiş', r => r.shiftId ? '' : dateTimeText(r.end)], ['Mola (dk)', r => r.shiftId ? '' : String(r.breakMinutes)],
    ['Personel', (r, s) => adlar(s.people, r.personIds)],
    ['Destek saati', kisiler],
    ['Kayıt türü', r => r.realized ? 'Gerçekleşen' : 'Planlanan'], ['Açıklama', r => r.note],
    ['Ret gerekçesi', r => r.reason], ['İptal gerekçesi', r => r.cancelReason], ['İnceleme açıklaması', r => r.issueNote]],
  requests: [
    ['Durum', r => r.closed ? 'Kapatıldı' : 'Açık'], ['Destek alan bölüm', (r, s) => ad(s.departments, r.toDept)], ['Destek veren bölüm', (r, s) => adlar(s.departments, r.fromDepts)],
    ['Tarih', r => gun(r.date)], ['Vardiya', (r, s) => ad(s.shifts, r.shiftId)], ['Kişi sayısı', r => String(r.count)], ['Açıklama', r => r.note]],
  windows: [['Durum', r => r.closed ? 'Kapatıldı' : 'Girişe açık']],
  locations: [AD, ETKIN],
  departments: [AD, ['Lokasyon', (r, s) => ad(s.locations, r.locationId)], ['Bağlı olduğu birim', (r, s) => ad(s.orgUnits, r.parentId)], ETKIN],
  orgUnits: [AD, ['Bağlı olduğu birim', (r, s) => ad(s.orgUnits, r.parentId)], ETKIN],
  shifts: [AD, ['Başlangıç', r => r.start], ['Bitiş', r => r.end], ['Yemek molası (dk)', r => String(r.mealMinutes ?? 0)], ['Çay molası (dk)', r => String(r.teaMinutes ?? 0)],
    ['Lokasyon', (r, s) => r.locationId ? ad(s.locations, r.locationId) : 'Tüm lokasyonlar'], ETKIN],
  people: [AD, ['Sicil', r => r.code], ['Bölüm', (r, s) => ad(s.departments, r.deptId)], ['İşe giriş tarihi', r => gun(r.startDate)], ['Ayrılış tarihi', r => gun(r.leaveDate)], ETKIN],
  users: [AD, ['E-posta', r => r.email], ['Rol', r => ROL[r.role]], ['Yetkili bölümler', (r, s) => adlar(s.departments, r.deptIds)], ['Yetkili üst birimler', (r, s) => adlar(s.orgUnits, r.orgUnitIds)], ETKIN],
  settings: [
    ['Otomatik onay süresi (gün)', r => String(r.days)], ['Son gün hatırlatma eşiği (saat)', r => String(r.reminderHours)],
    ['Normal destek süresi (saat)', r => numText(r.normalHours ?? 7.5, 2)], ['Vardiyada mesai payı (saat)', r => numText(r.shiftOvertimeHours ?? 3, 2)],
    ['Geriye dönük giriş (gün)', r => String(r.entryBackDays ?? 7)], ['Haftalık kapanış', r => evet(r.weeklyClose)], ['Kapanış günü', r => GUN[(r.weeklyCloseDay ?? 1) - 1]], ['Kapanış saati', r => (r.weeklyCloseHour ?? 12) + ':00'],
    ['Süre sonunda otomatik onay', r => evet(r.autoApprove)], ['Puantaj devam kontrolü', r => evet(r.attendanceCheck)], ['Puantaj ihlalinde girişi engelle', r => evet(r.blockIssues)],
    ['İhlalli kayıtlarda otomatik onayı beklet', r => evet(r.holdIssues)], ['Çözümlenmemiş uyumsuzlukları kesinleşen saymama', r => evet(r.excludeIssues)],
    ['Hiyerarşi düzeyleri', (r, s) => levels(s).join(' → ')]]
};
const TABLO = { support: 'supports', decision: 'supports', undoDecision: 'supports', cancel: 'supports', resolve: 'supports', closeWindow: 'windows', deleteOrgUnit: 'orgUnits', request: 'requests', closeRequest: 'requests', settings: 'settings', orgLevels: 'settings' };
const tablosu = (a, p) => a === 'definition' ? p?.kind : TABLO[a];
const kaydi = (s, a, p) => tablosu(a, p) === 'settings' ? s.settings : gorulenKayit(s, a, p);

const duz = x => String(x ?? '').replace(/\s+/g, ' ').trim();
/** Uzun metinde farkın olduğu yer görünür: ortak baş kısaltılır, sonu kesilir. */
function kirp(x, bas) {
  const h = [...x], b = h.length > 120 && bas > 40 ? bas - 20 : 0;
  return (b ? '…' : '') + h.slice(b, b + 120).join('') + (h.length > b + 120 ? '…' : '');
}
/** Kişinin gördüğü kayıtla şimdiki arasında değişen alanlar: [{ alan, eski, yeni }]. */
export function degisenler(eskiVeri, yeniVeri, a, p) {
  const eski = kaydi(eskiVeri, a, p), yeni = kaydi(yeniVeri, a, p);
  if (!eski || !yeni) return [];
  return (ALANLAR[tablosu(a, p)] ?? []).flatMap(([alan, oku]) => {
    const e = duz(oku(eski, eskiVeri)), y = duz(oku(yeni, yeniVeri));
    if (e === y) return [];
    const E = [...e], Y = [...y];
    let n = 0;
    while (n < E.length && E[n] === Y[n]) n++;
    return [{ alan, eski: kirp(e, n) || '—', yeni: kirp(y, n) || '—' }];
  });
}
/** Uyarının altına eklenen satırlar; değişen alan yoksa boş. */
export function farkMetni(eskiVeri, yeniVeri, a, p) {
  const l = degisenler(eskiVeri, yeniVeri, a, p), kalan = l.length - 8;
  if (!l.length) return '';
  const baslik = 'Arada değişen:';
  return '\n' + [baslik, ...l.slice(0, 8).map(x => x.alan + ': ' + x.eski + ' → ' + x.yeni), ...(kalan > 0 ? [`… ve ${kalan} alan daha.`] : [])].join('\n');
}
/** Kaydı göstermeyen pencerede (ret, geri çekme, inceleme, onay sorusu) kararın verildiği kaydın güncel hâli. */
export function kayitOzeti(s, a, p) {
  const r = tablosu(a, p) === 'supports' && gorulenKayit(s, a, p);
  if (!r) return '';
  const baslik = 'Kaydın güncel hâli:', durum = DURUM[r.status], not = 'Açıklama';
  return '\n' + baslik + ' ' + [durum, ad(s.departments, r.fromDept) + ' → ' + ad(s.departments, r.toDept), gun(r.start), ad(s.shifts, r.shiftId), kisiler(r, s)].filter(Boolean).join(' · ') + (r.note ? '\n' + not + ': ' + kirp(duz(r.note), 0) : '');
}

// Sürüm, zaman ve geçmiş işlem anında üretilir; kişi adları (submittedBy, decidedById…) karşılaştırmada kalır ki başkasının kararı kendi sanılmasın.
const ANLIK = new Set(['rev', 'submittedAt', 'createdAt', 'decidedAt', 'cancelledAt', 'issueResolvedAt', 'closedAt', 'history', 'issueHistory']);
const bicim = r => JSON.stringify(Object.keys(r).filter(k => !ANLIK.has(k) && r[k] != null && r[k] !== '').sort().map(k => [k, r[k]]));
// Karşılaştırılabilen alanlar: sunucunun geri verdiği ya da sonucu kayıttan okunanlar. Listede olmayan dolu alan (parola: sunucu hiç
// geri vermez) gönderildiyse "zaten kayıtlı" denmez; "Tanım kaydedildi" yazıp parola değişmemiş kalıyordu (2 Ocak 2027).
const ORTAK = ['id', 'name', 'active', 'rev'];
const TANIM = {
  locations: [], departments: ['locationId', 'parentId'], orgUnits: ['level', 'parentId'],
  shifts: ['start', 'end', 'mealMinutes', 'teaMinutes', 'locationId'],
  people: ['code', 'deptId', 'deptFrom', 'startDate', 'leaveDate', 'deptHistory'],
  users: ['email', 'role', 'deptIds', 'orgUnitIds']
};
const DESTEK = ['id', 'rev', 'code', 'fromDept', 'toDept', 'personIds', 'date', 'start', 'end', 'breakMinutes', 'realized', 'note', 'shiftId', 'hours', 'requestId', 'status', 'source', 'reason',
  'submittedAt', 'submittedBy', 'createdAt', 'createdBy', 'decidedAt', 'decidedBy', 'decidedById', 'cancelledFrom', 'cancelKind', 'cancelReason', 'cancelledAt', 'cancelledBy', 'cancelledById',
  'issueResolved', 'issueNote', 'issueResolvedAt', 'issueResolvedBy', 'issueHistory', 'history'];
const BILINEN = {
  support: DESTEK, decision: ['id', 'status', 'reason'], undoDecision: ['id'], cancel: ['id', 'kind', 'reason'], resolve: ['id', 'reason', 'status'],
  closeWindow: ['id'], closeRequest: ['id'], orgLevels: ['levels'],
  request: ['id', 'rev', 'code', 'toDept', 'fromDepts', 'date', 'shiftId', 'count', 'note', 'closed', 'closedAt', 'closedBy', 'createdAt', 'createdBy'],
  settings: [...Object.keys(SETTINGS_DEFAULTS), 'orgLevels', 'rev']
};
const dolu = x => x != null && x !== '';
function karsilastirilabilir(a, p) {
  const icinde = (o, liste) => Boolean(liste) && Object.keys(o ?? {}).every(k => liste.includes(k) || !dolu(o[k]));
  return a === 'definition' ? icinde(p, ['kind', 'value']) && icinde(p.value, TANIM[p.kind] && [...ORTAK, ...TANIM[p.kind]]) : icinde(p, BILINEN[a]);
}
/** Gönderilen işlem zaten kaydedilmiş mi? (yanıtı kaybolan istek yeniden gönderilince). İşlem, görülen veride denenip sonucu karşılaştırılır. */
export function zatenKayitli(eskiVeri, yeniVeri, kisi, a, p) {
  const simdi = kaydi(yeniVeri, a, p);
  if (!simdi || !kaydi(eskiVeri, a, p) || !karsilastirilabilir(a, p)) return false;
  try {
    const s = structuredClone(eskiVeri);
    applyAction(s, kisi, a, structuredClone(p));
    return bicim(kaydi(s, a, p)) === bicim(simdi);
  } catch { return false; }   // gördüğü veride geçmeyen işlem kaydedilmiş olamaz
}

/** Puantaj satırının değeri, kontrol adımındaki "eski → yeni" için. */
export function puantajYazisi(v, shifts) {
  const durum = v.status === 'present' ? 'İşe geldi' : 'İşte değil';
  return [durum + (v.label ? ' (' + v.label + ')' : ''), v.start ? v.start.slice(11) + '–' + v.end.slice(11) : '', v.hours != null ? durationText(v.hours) : '', ad(shifts, v.shiftId)].filter(Boolean).join(' · ');
}
