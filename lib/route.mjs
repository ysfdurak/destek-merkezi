// Ekran adresleri: ekran, açık kayıt ve süzgeçler adresin # kısmında durur (M17). Önceden adres her ekranda "/"
// kalıyordu: yenileme Genel bakış'a dönüyor, geri tuşu uygulamadan çıkıyor, dil değişimi (sayfa yeniden yüklenir)
// seçili raporu ve tarihleri siliyordu; ekran ya da kayıt paylaşılamıyordu.
//   #/kayitlar?ara=Kadir · #/raporlar?rapor=personel&bas=2026-11-20&bit=2026-12-15 · #/onay?kayit=DST-0037
export const SLUGS = { overview: '', dashboard: 'dashboard', supports: 'kayitlar', requests: 'talepler', approvals: 'onay', mismatches: 'uyumsuz', attendance: 'puantaj', reports: 'raporlar', periods: 'donemler', definitions: 'tanimlar', settings: 'ayarlar', history: 'gecmis' };

export function parseRoute(hash = '', search = '') {
  const [path = '', query = ''] = String(hash).replace(/^#\/?/, '').split('?');
  const slug = path.replace(/\/+$/, '');
  // E-postadaki eski bağlantı: ?sayfa=onay
  const legacy = new URLSearchParams(search).get('sayfa') === 'onay' ? 'approvals' : 'overview';
  const page = slug ? Object.keys(SLUGS).find(k => SLUGS[k] === slug) ?? 'overview' : legacy;
  return { page, params: Object.fromEntries(new URLSearchParams(query)) };
}

export function routeHash(page, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return '#/' + (SLUGS[page] ?? '') + (q ? '?' + q : '');
}
