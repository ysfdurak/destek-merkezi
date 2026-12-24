// Destek Merkezi yük testi (k6): demo sitesindeki gerçek ziyaretçi gibi davranan sanal kullanıcılar.
// Çalıştırma (ortak yük testi bunu kendisi yapar: ysfdurak.com/sablonlar/kurum-paketi/yuk/ortak):
//   k6 run -e HEDEF=http://127.0.0.1:8080 -e KISI=100 -e ARTIS=60s -e SURE=120s tools/yuk-testi/senaryo.js
// Sunucu: DEMO_MODE=true, DESTEK_BASE_URL=https://destek.yuk.test/, DEMO_MAX canlıdaki gibi (200), DEMO_PER_IP_HOUR
// yüksek (tek IP'den bin ziyaretçi gelir; gerçekte her biri ayrı IP'dir). Alanlar dolunca sunucu 503 "Demo alanları
// şu an dolu" der: bu bellek koruması bilerek konmuş bir iş kuralıdır, hata değil "dolu" sayacına yazılır.
//
// Bir ziyaretçinin oturumu (alan uzmanı gözüyle; depoda vardiya amiri ve bölüm şefleri):
//   demo alanını açar → genel bakışı okur → "Yetki akışını dene"den Toplama şefi olur, Sevkiyat'a destek kaydı açar
//   → Sevkiyat şefi olur, bekleyen kaydı onaylar → yönetici olarak genel bakışa döner. Sekme açıkken arayüz
//   gibi 60 sn'de bir yeniler (app/ui.tsx load). Bir kısmı yalnız okur (rapor izleyicisi).
//
// Neden k6, tarayıcı değil? Uygulama ters vekil (HTTPS) arkasında çalışır: adres destek.yuk.test olmalı ve çerezler
// "Secure". Test kabına düz HTTP ile gidildiği için Host ve X-Forwarded-Proto başlıkları ile çerezler burada elle
// taşınır; tarayıcı bunu yapamaz. Sunucunun gördüğü istek dizisi arayüzünkiyle aynıdır.
import http from 'k6/http';
import { sleep, check } from 'k6';
import { Counter } from 'k6/metrics';

const HEDEF = __ENV.HEDEF || 'http://127.0.0.1:8080';
const ALAN = __ENV.ALAN_ADI || 'destek.yuk.test';
const KISI = Number(__ENV.KISI || 5);
const ARTIS = __ENV.ARTIS || '60s';
const SURE = __ENV.SURE || '120s';

export const options = {
  scenarios: {
    ziyaret: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [{ duration: ARTIS, target: KISI }, { duration: SURE, target: KISI }, { duration: '30s', target: 0 }],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    'http_req_duration{islem:durum}': ['p(95)<1000'],
    'http_req_duration{islem:kaydet}': ['p(95)<1500'],
    hata: ['count<1'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const hata = new Counter('hata'); // 5xx, zaman aşımı ya da beklenmeyen ret
const cakisma = new Counter('cakisma'); // 409: başka sekmede değişti (arayüz yeniden okuyup bir kez dener)
const dolu = new Counter('dolu'); // 503 "Demo alanları şu an dolu": DEMO_MAX koruması (iş kuralı)
const bekle = (a, b) => sleep(a + Math.random() * (b - a));

let cerez = '';
let surum = 0;
const temel = { Host: ALAN, 'X-Forwarded-Proto': 'https' };

function istek(yontem, yol, govde, islem, ek = {}) {
  const headers = Object.assign({}, temel, ek, cerez ? { Cookie: cerez } : {});
  if (govde) Object.assign(headers, { 'Content-Type': 'application/json', Origin: `https://${ALAN}` });
  const p = { headers, tags: { islem }, redirects: 0, timeout: '30s' };
  const res = yontem === 'GET' ? http.get(HEDEF + yol, p) : http.post(HEDEF + yol, JSON.stringify(govde), p);
  for (const c of res.headers['Set-Cookie'] ? [].concat(res.headers['Set-Cookie']) : []) {
    // k6 birden çok Set-Cookie'yi virgülle birleştirebilir; her çerezin ilk "ad=değer" parçası alınır
    for (const parca of String(c).split(/,(?=\s*destek_)/)) {
      const [kv] = parca.trim().split(';');
      const ad = kv.split('=')[0];
      const kalan = cerez.split('; ').filter((x) => x && !x.startsWith(ad + '='));
      cerez = [...kalan, kv].join('; ');
    }
  }
  if (islem === 'demo' && res.status === 503) { dolu.add(1); return res; }
  if (res.status === 0 || res.status >= 500 || (res.status >= 400 && res.status !== 409)) {
    hata.add(1, { islem, durum: String(res.status) });
    if (__ENV.AYRINTI) console.warn(`${islem} ${res.status} ${String(res.body || '').slice(0, 160)}`);
  }
  return res;
}

function durum(kim) {
  const res = istek('GET', '/api/state', null, 'durum', kim ? { 'x-demo-user': kim } : {});
  if (res.status !== 200) return null;
  const v = res.json();
  surum = v.revision;
  return v;
}

function eylem(kim, action, payload) {
  for (let deneme = 0; deneme < 2; deneme++) {
    const res = istek('POST', '/api/state', { action, payload, revision: surum }, 'kaydet', { 'x-demo-user': kim });
    if (res.status === 409) { cakisma.add(1); durum(kim); continue; }
    if (res.status === 200) surum = res.json().revision;
    return res;
  }
  return null;
}

const iki = (n) => String(n).padStart(2, '0');
function gun(ofset) {
  const d = new Date(Date.now() + ofset * 864e5);
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
}

// Formun çift giriş denetimiyle aynı kural (lib/domain.mjs › duplicateOf): aynı kişi, gün, vardiya (A) ve alan bölüm (SEV)
// için iptal ya da ret edilmemiş kayıt varsa o seçenek doludur.
export function bosSecim(st, rastgele = Math.random) {
  const dolu = new Set();
  for (const r of (st && st.supports) || []) {
    if (r.status === 'rejected' || r.status === 'cancelled' || r.toDept !== 'SEV' || (r.shiftId && r.shiftId !== 'A')) continue;
    for (const k of r.personIds || []) dolu.add(`${k}|${String(r.start || '').slice(0, 10)}`);
  }
  const adaylar = [];
  for (let g = 1; g <= 5; g++) for (const kisi of ['p1', 'p2']) if (!dolu.has(`${kisi}|${gun(g)}`)) adaylar.push({ kisi, tarih: gun(g) });
  return adaylar.length ? adaylar[Math.floor(rastgele() * adaylar.length)] : null;
}

export default function () {
  cerez = '';
  istek('GET', '/', null, 'sayfa');
  istek('GET', '/api/startup', null, 'acilis');
  const demo = istek('POST', '/api/demo', {}, 'demo');
  check(demo, { 'demo alanı açıldı': (r) => r.status === 201 || r.status === 200 });
  if (demo.status !== 201 && demo.status !== 200) { sleep(20); return; }
  const ilk = durum('');
  if (!ilk) { sleep(20); return; }
  bekle(5, 15); // genel bakışı okur

  if (Math.random() < 0.25) {
    // Rapor izleyicisi: yalnız okur, arada yeniler
    durum('u-read');
    for (let i = 0; i < 3; i++) { bekle(50, 70); durum('u-read'); }
    return;
  }
  // Toplama şefi Sevkiyat'a yarın için planlı destek açar (her döngüde farklı gün: aynı kişiye çakışan kayıt olmasın)
  const top = durum('u-top');
  bekle(10, 30); // formu doldurur
  // Şef, formda "zaten girilmiş" uyarısını görür ve boş bir kişi/gün seçer. Senaryo bunu yapmadan rastgele seçtiği için
  // demo alanındaki örnek kayıtla (DST-0001, DST-0003) çakışıyor, sunucunun doğru 400'ü her gece 25-31 hata sayılıyordu
  // (Aralık 2026). Boş seçenek kalmadıysa kayıt açılmaz.
  const secim = bosSecim(top && top.state);
  const kayit = secim && eylem('u-top', 'support', {
    fromDept: 'TOP', toDept: 'SEV', personIds: [secim.kisi],
    date: secim.tarih, shiftId: 'A', hours: { [secim.kisi]: 4 }, realized: false,
    note: 'Sevkiyat yoğunluğu: araç yükleme desteği',
  });
  if (kayit && kayit.status >= 400 && kayit.status !== 409 && __ENV.AYRINTI) console.warn(`support ${kayit.status}`);
  bekle(20, 60);
  // Sevkiyat şefi bekleyen kaydı onaylar
  const sev = durum('u-sev');
  const bekleyen = sev && sev.state.supports.find((r) => r.toDept === 'SEV' && r.status === 'pending');
  if (bekleyen) { bekle(5, 15); eylem('u-sev', 'decision', { id: bekleyen.id, status: 'approved' }); }
  // Yönetici gözüyle genel bakış, sekme açık kalır
  durum('');
  for (let i = 0; i < 2; i++) { bekle(50, 70); durum(''); }
}
