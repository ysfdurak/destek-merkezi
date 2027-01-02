// İşlem geçmişi ayrıntısı İngilizcede: kayıt Türkçe saklanır ve kullanıcının yazdığı ad, gerekçe, dosya değeri taşır. Ayrıntı eyleme
// göre bölünür, yalnız bizim sözümüz çevrilir; gerisi yazıldığı gibi kalır ("Toplama" adlı bölüm "Picking" olmaz). Burada adı
// geçmeyen eylemin ayrıntısı çevrilmez. Bu klasör derlemede sözlükten geçmez: Türkçe parçalar anahtar olarak kalır.
import { translateText } from './translate.mjs';

const DURUM = { pending: 'Onay bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
const ROL = '(?:Sistem yöneticisi|Bölüm yetkilisi|Rapor izleyicisi)(?: \\(pasif\\))?';
// Adın bittiği yer: ada eklediğimiz ilk parça. Kapsam bölüm adı taşır, ondan sonrası çevrilmez.
const TANIM_EKI = new RegExp(` · (?:bölüm değişti: |ayrılış: |ayrılıştan sonraki kayıtlar: |yeni: ${ROL} · kapsam: |kapsam: |yetki değişmedi$|${ROL} → ${ROL}(?: · kapsam: |$))`);
// Yalnız kendi ürettiğimiz sayı ve tarihten oluşan ayrıntılar
const KENDI = new Set(['Toplu destek girişi', 'Parametreler güncellendi', 'Kurallar çalıştırıldı', 'Örnek çalışma alanı hazırlandı', 'Destek talebi açıldı', 'Destek talebi güncellendi', 'Destek talebi kapatıldı', 'E-posta gönderimi kabul edildi']);
// "DST-1 · önceki durum: approved · değişen: …" ya da " · gerekçe"
const DURUMLU = new Set(['Kayıt güncellendi; yeniden onaya gönderildi', 'Karar geri alındı', 'Destek geri çekildi', 'Uyumsuz destek iptal edildi']);

/** alan: değişen alan adını gösterildiği dile çevirir. dict yoksa (Türkçe arayüz) yalnız iç kodlar adına döner. */
export function gecmisAyrintisi(dict, action, detail, alan = x => x) {
  const s = String(detail ?? ''), c = x => (dict ? translateText(dict, x) : x);
  const ek = x => c(' · ' + x).slice(3);   // sözlükte ayırıcısıyla durur
  if (action === 'Tanım kaydedildi') {
    const yer = dict ? s.search(TANIM_EKI) : -1;
    if (yer < 0) return s;
    const kapsam = s.indexOf(' · kapsam: ', yer), son = kapsam < 0 ? s.length : kapsam + ' · kapsam: '.length;
    return s.slice(0, yer) + s.slice(yer, son).split(' · ').map((p, i, l) => {
      const k = l.length > 1 && i === l.length - 1 && kapsam >= 0 ? 'kapsam: ' : ['bölüm değişti: ', 'ayrılış: ', 'ayrılıştan sonraki kayıtlar: ', 'yeni: '].find(x => p.startsWith(x));
      if (k === 'yeni: ') return c(k) + rol(c, p.slice(k.length));
      return k ? ek(k) + p.slice(k.length) : p.split(' → ').map(x => rol(c, x)).join(' → ');
    }).join(' · ') + s.slice(son);
  }
  if (action === 'Excel/CSV içe aktarıldı') {
    const isaret = 'yazımı farklı sicille eşleşenler: ', yer = s.indexOf(isaret), bas = yer < 0 ? s : s.slice(0, yer);
    const fark = / · \d+ satırda süre farkı/.exec(bas)?.[0] ?? '', ezilen = / · \d+ kaydın üzerine farklı değer yazıldı/.exec(bas)?.[0] ?? '', govde = bas.replace(fark, '').replace(ezilen, '').replace(/^attendance\b/, 'Puantaj');
    const uc = govde.endsWith(' · ') ? ' · ' : '';
    return c(uc ? govde.slice(0, -3) : govde) + c(ezilen) + c(fark) + uc + (yer < 0 ? '' : ek(isaret) + s.slice(yer + isaret.length));
  }
  if (action === 'E-posta gönderim durumu') {   // "Destek onayı için son gün · DST-1 · hata cümlesi"
    const m = /^([^·]* · \S+) · ([\s\S]*)$/.exec(s);
    return m ? c(m[1]) + ' · ' + c(m[2]) : c(s);
  }
  if (KENDI.has(action)) return c(s);
  const d = DURUMLU.has(action) && /^(\S+ · )önceki durum: (pending|approved|rejected|cancelled)\b/.exec(s);
  if (!d) return s;
  const kalan = s.slice(d[0].length), DEG = ' · değişen: ';
  return d[1] + ek('önceki durum: ') + c(DURUM[d[2]])
    + (action.startsWith('Kayıt güncellendi') && kalan.startsWith(DEG) ? ' · ' + ek('değişen: ') + kalan.slice(DEG.length).split(', ').map(alan).join(', ') : kalan);
}
function rol(c, x) {
  const pasif = x.endsWith(' (pasif)');
  return c(pasif ? x.slice(0, -8) : x) + (pasif ? c(' (pasif)') : '');
}
