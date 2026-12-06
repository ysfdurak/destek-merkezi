// Kurulum bildirimi ve sürüm kontrolü (kurulum/KURULUM.md → "Haberleşme").
// İkisi de yalnız kurum kurulumunda (demo değil) ve yalnız yönetici açarsa çalışır:
//  · Bildirim: yönetici "Gönder" derse kurum adı, isteğe bağlı iletişim ve not BİR KEZ gönderilir.
//    "Bildirmeyeceğim" derse bir daha sorulmaz. Personel, destek kaydı ya da kullanım verisi gönderilmez.
//  · Sürüm kontrolü: varsayılan KAPALI. Açılırsa en çok günde bir kez, yalnız proje adı ve kurulu sürüm
//    numarasıyla "yeni sürüm var mı" diye sorulur. Yönetici Ayarlar ekranını açınca yapılır; zamanlayıcı yok.
// Adresler ayardan gelir (Docker: DESTEK_BILDIRIM_URL, DESTEK_SURUM_URL; Windows: ayarlar.json → haberlesme).
// Boşsa ilgili bölüm hiç görünmez ve dışarıya hiçbir istek gitmez.
import { randomUUID } from 'node:crypto';
import { PROJE, SURUM } from './surum.mjs';

const GUN = 24 * 3600e3;
export const httpsUrl = value => {
  const s = String(value ?? '').trim();
  return /^https:\/\/[a-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~/-]*)?$/i.test(s) ? s : '';
};
const temiz = (value, n) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Sürüm karşılaştırma: "1.10.0" > "1.9.3". */
export function yeniMi(son, kurulu) {
  const p = s => String(s).split(/[.-]/).slice(0, 3).map(x => parseInt(x, 10) || 0);
  const a = p(son), b = p(kurulu);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export function kurulumHaberlesme(db, { bildirimUrl = '', surumUrl = '', dil = 'tr', fetcher = fetch } = {}) {
  bildirimUrl = httpsUrl(bildirimUrl);
  surumUrl = httpsUrl(surumUrl);
  db.exec('CREATE TABLE IF NOT EXISTS kurulum_ayar (anahtar TEXT PRIMARY KEY NOT NULL, deger TEXT NOT NULL)');
  const okuSorgu = db.prepare('SELECT deger FROM kurulum_ayar WHERE anahtar=?');
  const yazSorgu = db.prepare('INSERT INTO kurulum_ayar (anahtar, deger) VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger=excluded.deger');
  const oku = anahtar => okuSorgu.get(anahtar)?.deger ?? null;
  const yaz = (anahtar, deger) => yazSorgu.run(anahtar, deger);
  const json = (anahtar, varsayilan) => { try { return JSON.parse(oku(anahtar) ?? '') ?? varsayilan; } catch { return varsayilan; } };

  /** Kuruluma özel rastgele kimlik: ikinci bildirim yeni kayıt açmasın diye. Kurum bilgisinden türetilmez. */
  function kimlik() {
    let k = oku('kimlik');
    if (!k) { k = randomUUID(); yaz('kimlik', k); }
    return k;
  }

  function durum() {
    const b = json('bildirim', {});
    return {
      surum: SURUM,
      bildirim: { acik: Boolean(bildirimUrl), durum: b.durum || 'sorulmadi', tarih: b.tarih, kurum: b.kurum },
      surumKontrol: { acik: oku('surum_kontrol') === '1' && Boolean(surumUrl), kullanilabilir: Boolean(surumUrl), sonuc: json('surum_sonuc', null) || undefined }
    };
  }

  async function bildir(girdi = {}) {
    if (!bildirimUrl) throw Object.assign(new Error('Bu kurulumda bildirim adresi tanımlı değil.'), { status: 400 });
    const kurum = temiz(girdi.kurum, 120);
    const iletisim = temiz(girdi.iletisim, 200);
    const not = temiz(girdi.not, 1000);
    if (kurum.length < 2) throw Object.assign(new Error('Kurum adını yazın.'), { status: 400 });
    if (iletisim && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(iletisim)) throw Object.assign(new Error('E-posta adresi geçerli görünmüyor.'), { status: 400 });
    const r = await fetcher(bildirimUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p: PROJE, surum: SURUM, kimlik: kimlik(), kurum, iletisim, not, dil: dil === 'en' ? 'en' : 'tr' }),
      signal: AbortSignal.timeout(8000)
    }).catch(() => null);
    if (!r || !r.ok) throw Object.assign(new Error('Bildirim gönderilemedi. Sunucunuz dışarıya bağlanamıyor olabilir; isterseniz e-postayla bildirin.'), { status: 502 });
    yaz('bildirim', JSON.stringify({ durum: 'gonderildi', tarih: Date.now(), kurum }));
  }

  const reddet = () => yaz('bildirim', JSON.stringify({ durum: 'reddedildi', tarih: Date.now() }));

  function surumKontrolAyarla(acik) {
    yaz('surum_kontrol', acik ? '1' : '0');
    if (!acik) yaz('surum_sonuc', 'null');
  }

  /** Açıksa ve son kontrolden bu yana bir gün geçtiyse (ya da zorla) sorar; sonucu saklar. */
  async function surumKontrolEt(zorla = false) {
    if (!surumUrl || oku('surum_kontrol') !== '1') return undefined;
    const once = json('surum_sonuc', null);
    if (!zorla && once && Date.now() - once.tarih < GUN) return once;
    const u = new URL(surumUrl);
    u.searchParams.set('p', PROJE);
    u.searchParams.set('s', SURUM);
    let sonuc = { tarih: Date.now(), hata: 'Sürüm bilgisine ulaşılamadı.' };
    try {
      const r = await fetcher(u.toString(), { signal: AbortSignal.timeout(5000) });
      const b = r.ok ? await r.json() : null;
      if (b && typeof b.surum === 'string' && /^\d+\.\d+\.\d+$/.test(b.surum)) {
        const adres = httpsUrl(b.adres);
        sonuc = { tarih: Date.now(), son: b.surum, yeni: yeniMi(b.surum, SURUM), guvenlik: Boolean(b.guvenlik) && yeniMi(b.surum, SURUM), ...(adres ? { adres } : {}) };
      }
    } catch { /* ağ yok: hata metni kalır */ }
    yaz('surum_sonuc', JSON.stringify(sonuc));
    return sonuc;
  }

  return { durum, bildir, reddet, surumKontrolAyarla, surumKontrolEt, acik: Boolean(bildirimUrl || surumUrl) };
}
