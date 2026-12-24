// Sayıyla destek talebi (kullanıcı kararı, 24 Aralık 2026): ihtiyacı olan bölüm kişi seçmeden "5 kişi lazım" der; bir ya da
// birkaç bölüm kendi personelinden gönderir. Gönderilenlerin toplamı talebi aşamaz.
//
// Gönderim ayrı bir kayıt türü değildir: requestId taşıyan olağan destek kaydıdır. Onay, puantaj ve raporlar aynen işler.
// Reddedilen ya da geri çekilen gönderim sayılmaz, yerine başkası gönderilebilir.
import { access, addDays, dateText, ensure, isActive, record, today, uid, validDate, writable } from './domain.mjs';

export const TALEP_EN_FAZLA = 200;
/** Talebe gönderilen kişi sayısı. Bölüm yetkilisi başka bölümün gönderimini görmez; onda sunucunun yazdığı sayı okunur (scoped). */
export const gonderilen = (s, q, haric = null) => q.sent !== undefined && !haric
  ? q.sent
  : (q.sent !== undefined ? q.sent - (s.supports.find(r => r.id === haric && r.requestId === q.id && isActive(r))?.personIds.length ?? 0)
    : s.supports.filter(r => r.requestId === q.id && r.id !== haric && isActive(r)).reduce((n, r) => n + r.personIds.length, 0));
export const kalan = (s, q, haric = null) => Math.max(0, q.count - gonderilen(s, q, haric));
/** acik | karsilandi | gecti (günü geçti, eksik kaldı) | kapandi */
export const talepDurumu = (s, q, now = new Date()) => q.closed ? 'kapandi' : kalan(s, q) === 0 ? 'karsilandi' : q.date < today(now) ? 'gecti' : 'acik';
/** Talep herkese ya da seçilen bölümlere açıktır; talep eden bölüm kendine gönderemez. */
export const gonderebilir = (q, dept) => dept !== q.toDept && (!q.fromDepts?.length || q.fromDepts.includes(dept));
export const talepGorur = (s, u, q) => access(u, q.toDept) || s.departments.some(d => access(u, d.id) && gonderebilir(q, d.id));

/** Talebe bağlı desteğin denetimi (applyAction 'support' içinden). */
export function talepDenetle(s, p, date) {
  if (!p.requestId) return;
  const q = (s.requests ?? []).find(x => x.id === p.requestId);
  ensure(q, 'Talep bulunamadı.');
  const eski = p.id && s.supports.find(r => r.id === p.id && r.requestId === q.id && isActive(r));
  ensure(!q.closed || eski, `${q.code} kapatıldı; yeni gönderim yapılamaz.`);
  ensure(p.toDept === q.toDept && date === q.date && p.shiftId === q.shiftId, `${q.code} talebinin bölümü, tarihi ve vardiyası değiştirilemez.`);
  ensure(gonderebilir(q, p.fromDept), `${q.code} bu bölümden istenmedi.`);
  const yer = kalan(s, q, p.id ?? null);
  ensure(p.personIds.length <= yer, yer ? `${q.code} için ${q.count} kişi istendi; en çok ${yer} kişi daha gönderilebilir.` : `${q.code} karşılandı; başka kişi gönderilemez.`);
}

export function talepIslemi(s, u, action, p, now) {
  s.requests ??= [];
  const old = p.id ? s.requests.find(q => q.id === p.id) : null;
  ensure(!p.id || old, 'Talep bulunamadı.');
  if (action === 'closeRequest') {
    ensure(old && writable(u, old.toDept), 'Talebi yalnız isteyen bölümün yetkilisi kapatabilir.');
    ensure(!old.closed, 'Bu talep zaten kapalı.');
    Object.assign(old, { closed: true, closedAt: now.toISOString(), closedBy: u.name });
    record(s, u, 'Destek talebi kapatıldı', `${old.code} · ${gonderilen(s, old)} / ${old.count} kişi`);
    return;
  }
  ensure(writable(u, p.toDept) && (!old || writable(u, old.toDept)), 'Yalnız yetkili olduğun bölüm için talep açabilirsin.');
  ensure(!old?.closed, 'Kapatılmış talep değiştirilemez.');
  ensure(s.departments.some(d => d.id === p.toDept && d.active !== false), 'Bölüm seçimi geçersiz.');
  const date = String(p.date ?? '');
  ensure(validDate(date), 'Tarih seçin (takvimde olmayan bir gün yazılmış olabilir).');
  ensure(date >= today(now) || (old && old.date === date), 'Geçmiş güne talep açılamaz. Yapılmış desteği "Yeni destek" ile girin.');
  ensure(date <= addDays(today(now), 60), 'Talep en çok 60 gün ileriye açılabilir.');
  ensure(s.shifts?.some(x => x.id === p.shiftId && x.active !== false), 'Vardiya seçin.');
  const count = Number(p.count);
  ensure(Number.isInteger(count) && count >= 1 && count <= TALEP_EN_FAZLA, `Kişi sayısı 1–${TALEP_EN_FAZLA} arasında tam sayı olmalı.`);
  const fromDepts = [...new Set(Array.isArray(p.fromDepts) ? p.fromDepts.map(String) : [])];
  ensure(fromDepts.every(id => id !== p.toDept && s.departments.some(d => d.id === id)), 'Destek istenen bölüm geçersiz.');
  const gelen = old ? gonderilen(s, old) : 0;
  ensure(count >= gelen, `Bu talebe ${gelen} kişi gönderildi; sayı bundan az olamaz. Fazlaysa önce gönderim geri çekilmeli.`);
  if (gelen) ensure(p.toDept === old.toDept && date === old.date && p.shiftId === old.shiftId, 'Gönderim yapılmış talebin bölümü, tarihi ve vardiyası değiştirilemez.');
  const q = {
    id: old?.id ?? uid(),
    code: old?.code ?? 'TLP-' + String(s.requests.reduce((m, x) => Math.max(m, Number(x.code.slice(4)) || 0), 0) + 1).padStart(4, '0'),
    toDept: p.toDept, date, shiftId: p.shiftId, count, fromDepts, note: String(p.note ?? '').trim().slice(0, 500), closed: false,
    createdAt: old?.createdAt ?? now.toISOString(), createdBy: old?.createdBy ?? u.id
  };
  if (old) s.requests = s.requests.map(x => x.id === old.id ? q : x); else s.requests.unshift(q);
  record(s, u, old ? 'Destek talebi güncellendi' : 'Destek talebi açıldı', `${q.code} · ${dateText(date)} · ${count} kişi`);
}
