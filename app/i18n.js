// Arayüz dili: tr (varsayılan) ya da en. Seçim sırası: adresteki ?lang=, "destek_dil" çerezi, Türkçe.
// Seçim çereze yazılır; sunucu da (giriş ve hata sayfaları, demo verisi) aynı çerezi okur.
// Metinler kaynakta Türkçe durur; derlemede ceviri/derle.mjs onları __t / __tt çağrılarına çevirir.
import en from '../lib/i18n/en.json';
import { translateText, fill, singularize } from '../lib/i18n/translate.mjs';

function pick() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'tr' || q === 'en') {
      document.cookie = `destek_dil=${q}; Path=/; Max-Age=31536000; SameSite=Lax`;
      return q;
    }
    const m = document.cookie.match(/(?:^|;\s*)destek_dil=(tr|en)/);
    if (m) return m[1];
  } catch {}
  return 'tr';
}

// Derlemede (ceviri/derle.mjs, giriş kartının hazır HTML'i) belge yoktur; dil __DERLEME_DIL ile verilir.
export const LANG = typeof document === 'undefined' ? (globalThis.__DERLEME_DIL === 'en' ? 'en' : 'tr') : pick();
const D = LANG === 'en' ? en : null;
export const SOZLUK = D;
if (typeof document !== 'undefined') document.documentElement.lang = LANG;
// lib/org.mjs çoğul ve küçük harf kurallarını dile göre seçer
globalThis.__DIL = LANG;

/** Sabit metin */
export const __t = (s) => (D && Object.prototype.hasOwnProperty.call(D, s) ? D[s] : s);
/** Şablon: anahtar "a {0} b", değerler sırayla */
export const __tt = (key, ...v) => {
  if (D && Object.prototype.hasOwnProperty.call(D, key)) return fill(D[key], v);
  return key.replace(/\{(\d+)\}/g, (m, i) => (v[+i] === undefined ? m : String(v[+i])));
};
/** Bir sayının hemen ardındaki JSX metni ({n} görev): İngilizcede n = 1 ise çoğul isim tekile döner */
export const __tn = (n, s) => {
  const t = __t(s);
  return D && String(n).trim() === '1' ? singularize(t) : t;
};
/** Tarih/sayı biçimi için yerel ayar */
export const __L = () => (LANG === 'en' ? 'en-GB' : 'tr-TR');
/** Sunucudan gelen hazır Türkçe iletileri (hata vb.) çevirir */
export const tMessage = (s) => (D ? translateText(D, s) : s);
// Kullanıcı verisinde saklanan ama sözlükte karşılığı olan metinler (hiyerarşi düzey adları, işlem geçmişi) ekranda
// arayüzün diliyle gösterilir: Türkçe açılan alan İngilizceye geçince Türkçe kalıyordu (M7, M8). lib/org.mjs kullanır.
globalThis.__tVeri = tMessage;
// Sekme başlığı arayüz diliyle (sunucunun gönderdiği başlık Türkçedir; M7). app/ui.tsx ekran adını ekler.
if (typeof document !== 'undefined' && D) document.title = __t('Destek Merkezi · Bölümler arası işgücü desteği takibi');

/** Dili değiştirip sayfayı yeniden yükler */
export function setLang(l) {
  document.cookie = `destek_dil=${l}; Path=/; Max-Age=31536000; SameSite=Lax`;
  // Adres yalnız #'ten sonra değişeceği için location.replace sayfayı yeniden yüklemezdi: ekran (#/raporlar…) korunarak
  // yeniden yüklenir (M17). ?lang= varsa o kaldırılarak gidilir.
  const u = new URL(location.href);
  if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); location.replace(u.toString()); } else location.reload();
}
