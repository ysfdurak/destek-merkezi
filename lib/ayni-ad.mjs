// Personel kaydı ile kullanıcı hesabı arasında bağ yok: kişi ayrılınca hesabı açık kalabiliyordu, hesabı kapatılınca aynı adlı
// ikinci hesabı da. Kapatmıyoruz, söylüyoruz: aynı adlı başka biri olabilir. Yalnız hesap yöneten (admin) görür.
import { dateText, gorunenMetin, today } from './domain.mjs';

// ı ve i bir sayılır: büyük harfle yazılmış "ADMIN" ya da "VELI" küçültülünce ı verir
const anahtar = ad => gorunenMetin(ad).replace(/\s+/g, ' ').toLocaleLowerCase('tr').replace(/ı/g, 'i');
/** Aynı adı taşıyan etkin hesaplar; haric: kapatılan hesabın kendisi. */
export function adasHesaplar(s, ad, haric) {
  const k = anahtar(ad);
  return k ? (s.users ?? []).filter(x => x.active !== false && x.id !== haric && anahtar(x.name) === k) : [];
}
/** Ayrılış tarihi kişinin son çalışma günüdür: o gün hesap hâlâ gerekir, ertesi gün kişi ayrılmıştır. Tarih yoksa pasif kayıt ayrılmış sayılır. */
export const ayrilmis = (kisi, gun = today()) => kisi.leaveDate ? gun > kisi.leaveDate : kisi.active === false;
const yaz = l => l.map(x => x.name + ' (' + x.email + ')').join(', ');

/** Tanım formunda, kaydetmeden önce: ayrılan personelin ya da kapatılan hesabın adaşı. Yoksa ''. */
export function adasIletisi(s, kind, value, gun = today()) {
  if (kind === 'people' && (value.leaveDate || value.active === false)) {
    const l = adasHesaplar(s, value.name);
    if (!l.length) return '';
    return ayrilmis(value, gun)
      ? `Aynı adlı etkin kullanıcı hesabı var: ${yaz(l)}. Aynı kişiyse hesabı Kullanıcı ve yetkiler sekmesinden pasife al.`
      : `Aynı adlı etkin kullanıcı hesabı var: ${yaz(l)}. Aynı kişiyse hesap son çalışma gününe (${dateText(value.leaveDate)}) kadar açık kalabilir; ertesi gün bu ekranda hatırlatılır.`;
  }
  if (kind === 'users' && value.active === false) {
    const l = adasHesaplar(s, value.name, value.id);
    if (l.length) return `Aynı adlı başka etkin hesap var: ${yaz(l)}. Aynı kişiyse onu da pasife al.`;
  }
  return '';
}
/** Tanımlar ekranındaki hatırlatma: ayrılmış ama adaşı etkin hesap taşıyan personel. İleri tarihli ayrılış, tarihi geçince kendiliğinden girer. */
export function ayrilanHesaplar(s, gun = today()) {
  const etkin = new Map();
  for (const x of s.users ?? []) if (x.active !== false) etkin.set(anahtar(x.name), [...(etkin.get(anahtar(x.name)) ?? []), x]);
  return (s.people ?? []).filter(p => ayrilmis(p, gun) && etkin.has(anahtar(p.name)))
    .map(p => ({ id: p.id, metin: `${p.name} (sicil ${p.code}) ayrıldı; aynı adlı etkin hesap: ${yaz(etkin.get(anahtar(p.name)))}` }));
}
