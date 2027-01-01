// Sekmenin açıldığı hesap. Aynı tarayıcıda öteki sekmede çıkılıp başka hesapla girilince çerez iki sekmede birden değişir:
// eski sekmenin yazdığı kayıt yeni kişinin adına geçiyordu. Yazma isteği sekmenin hesabını X-Hesap ile taşır, sunucu
// uymayan isteği yapmaz (409 hesap_degisti); her yanıt oturumdaki hesabı söyler, uymuyorsa ekranda uyarı çıkar.
let hesap = '';
export const hesapKur = id => { hesap = id || ''; };
export const hesapNe = () => hesap;

// gec: yanıt yoldayken bu sekmede çıkılmış ya da başka hesapla girilmiş; yanıt öncekinindir, ekrana yazılmaz ve karşılaştırılmaz.
export async function hesapliIstek(url, init = {}) {
  const gonderen = hesap;
  const r = await fetch(url, { ...init, headers: { ...init.headers, ...(gonderen ? { 'X-Hesap': gonderen } : {}) } });
  const oturumdaki = r.headers.get('x-hesap') || '';
  const gec = gonderen !== hesap;
  const degisti = !gec && Boolean(gonderen && oturumdaki) && oturumdaki !== gonderen;
  if (degisti) globalThis.dispatchEvent?.(new Event('hesap-degisti'));
  return { r, oturumdaki, gec, degisti };
}
