import { execFile } from 'node:child_process';
import { createServer as httpServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { readFileSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes, randomUUID, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { gercekIp, sinirAnahtari } from './gercek-ip.mjs';
import { statikSunucu } from './statik.mjs';
import { fileURLToPath } from 'node:url';
import { addDays, applyAction, gorunenMetin, record, sampleHistory, scoped, seed, withScope } from '../lib/domain.mjs';
import { VARSAYILAN, saatDilimi, saatDilimiKur } from '../lib/saat-dilimi.mjs';
import { gzip } from 'node:zlib';
import { openStore, puantajBaslangici } from './store.mjs';
import { graphClient, mailWorker, validAddress } from './mail.mjs';
import { backupWorker } from './backup.mjs';
import { DEMO_COOKIE, demoManager } from './demo.mjs';
import { langOf, tx } from './i18n.mjs';
import { kurulumHaberlesme } from './kurulum.mjs';
import { SURUM } from './surum.mjs';

// Kurulum profilleri: işletme büyüklüğüne göre hazır ayarlar. ayarlar.json içindeki 'profil' alanıyla seçilir.
export const PROFILES = {
  // kucuk: ağa HTTPS'siz açılabilir ama o durumda başka cihazdan giriş reddedilir (yalnız aynı bilgisayar çalışır).
  kucuk:    { lanHttp: true,  backupKeep: 14 },  // 1–10 kullanıcı, tek bilgisayar veya küçük yerel ağ
  orta:     { lanHttp: false, backupKeep: 30 },  // ağa açılırken HTTPS zorunlu
  kurumsal: { lanHttp: false, backupKeep: 90 }   // HTTPS, Microsoft 365, uzun yedek saklama
};

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');
// Parola özeti yalnız parola konurken (ilk kurulum, yöneticinin kullanıcı eklemesi, parola değişimi: seyrek) senkron.
// Doğrulama (her giriş) arka iş parçacığında: scryptSync olay döngüsünü kilitliyor, vardiya başı girişlerde bütün istekleri
// bekletiyordu (ysfdurak.com hata defteri "Ara katman küresel kilidi olay döngüsünde bekledi", 21 Aralık 2026).
export const passwordHash = password => {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex'); // olay-dongusu-izinli: yalnız parola konurken (seyrek)
};
/** Hiçbir parolayla eşleşmeyen kayıt (demo alanının hesabı: alana yalnız çerezle girilir). scrypt hesaplamaz:
 *  her yeni demo ziyaretçisinde olay döngüsü ~50 ms kilitleniyordu. Biçim passwordHash ile aynı. */
export const unusablePassword = () => randomBytes(16).toString('hex') + ':' + randomBytes(64).toString('hex');
const scryptAsync = (password, salt) => new Promise((ok, fail) => scrypt(password, salt, 64, (err, key) => (err ? fail(err) : ok(key))));
async function passwordMatches(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(password,salt),Buffer.from(hash,'hex'));
}
const KAYIT_TABLOLARI = ['locations','departments','people','users','supports','windows','shifts','orgUnits','settings','requests'];
/** İstekteki kayıt sürümleri: [[tablo, kimlik], sürüm]. Düzenlenen kaydın sürümü zorunludur (yoksa denetim atlanabilirdi). */
function kayitSurumleri({ kayitlar, payload:p = {}, action }) {
  if (!kayitlar || Array.isArray(kayitlar) || typeof kayitlar !== 'object') throw new RequestError(400,'İstek okunamadı.');
  const table = action==='definition' ? p?.kind : { support:'supports', decision:'supports', undoDecision:'supports', cancel:'supports', resolve:'supports', closeWindow:'windows', deleteOrgUnit:'orgUnits', settings:'settings', orgLevels:'settings', request:'requests', closeRequest:'requests' }[action];
  const id = table==='settings' ? 'config' : action==='definition' ? p?.value?.id : p?.id;
  if (table && id && !Object.hasOwn(kayitlar,table+':'+id)) throw new RequestError(409,'Bu kaydı sen açtıktan sonra başka biri değiştirdi.');
  return Object.entries(kayitlar).slice(0,50).map(([key,seen]) => [[key.slice(0,key.indexOf(':')),key.slice(key.indexOf(':')+1)],Number(seen)||0]).filter(([[t]]) => KAYIT_TABLOLARI.includes(t));
}
export function validPassword(password) {
  return typeof password === 'string' && password.length >= 12 && password.length <= 200;
}
class RequestError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
// Ekran "Tümünü getir" dedikten sonra bütün istekler bu başlıkla gelir (app/ui.tsx).
const tumPuantaj = req => req.headers['x-puantaj'] === 'tumu';
/** Yazılan içerikte puantaj penceresinden eski bir gün geçiyor mu? */
export const eskiTarihVar = (payload, since) => (JSON.stringify(payload ?? {}).match(/\b20\d\d-\d\d-\d\d/g) ?? []).some(day => addDays(day,-1) < since);
async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new RequestError(415,'JSON bekleniyor.');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 6 * 1024 * 1024) throw new RequestError(413,'Dosya veya istek çok büyük.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error();
    return value;
  } catch {
    throw new RequestError(400,'İstek okunamadı.');
  }
}

// Demo sunucusunun arama ve paylaşım etiketleri (ör. destek.ysfdurak.com). Adres ayarlardaki baseUrl'den gelir.
export function seoHead(baseUrl) {
  const esc = v => String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const url = new URL('/', baseUrl).href;
  const title = 'Destek Merkezi · Bölümler arası işgücü desteği takibi';
  const desc = 'Vardiyalı operasyonlarda bölümler arası personel desteğini kaydeden, karşı bölüme onaylatan ve puantajla karşılaştıran ücretsiz uygulama. Örnek verili demoyu deneyin.';
  const image = 'https://ysfdurak.com/img/destek-merkezi/og.jpg';
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<link rel="alternate" hreflang="tr" href="${esc(url)}">`,
    `<link rel="alternate" hreflang="en" href="${esc(url)}?lang=en">`,
    `<link rel="alternate" hreflang="x-default" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="ysfdurak.com">`,
    `<meta property="og:locale" content="tr_TR">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta name="twitter:card" content="summary_large_image">`
  ].join('\n');
}

// Başka cihazdan HTTPS'siz girişte dönen ileti. Parola ve oturum çerezi ağda şifresiz gideceği için reddedilir.
export const HTTPS_REQUIRED = 'Başka bir cihazdan giriş yalnızca HTTPS ile yapılır. Bu bağlantıda parolan ağda şifresiz giderdi. Yöneticiden https:// ile başlayan adresi iste.';
const LOOPBACK = ['127.0.0.1','::1','::ffff:127.0.0.1'];
/** Bu bilgisayarın kendi adresleri: uygulama yerel ağ IP'siyle açılsa da aynı bilgisayardan gelen istek yerel sayılır. */
function ownAddresses() {
  const out = new Set(LOOPBACK);
  for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) { out.add(i.address); out.add('::ffff:'+i.address); }
  return out;
}

export function createApplication(config, { send = null, ownAddress = null, fetcher = fetch } = {}) {
  if (!saatDilimiKur(config.saatDilimi)) throw new Error(`Saat dilimi tanınmadı: ${config.saatDilimi}. Kıta/Şehir biçiminde yazın, ör. Europe/London (DESTEK_SAAT_DILIMI ya da ayarlar.json → saatDilimi).`);
  const host = config.host ?? '127.0.0.1';
  const port = config.port ?? 8732;
  // HTTPS: PEM anahtar + sertifika ya da Windows'ta dışa aktarılan tek .pfx dosyası (KURULUM.md).
  const secure = Boolean((config.tls?.key && config.tls?.cert) || config.tls?.pfx);
  // proxy: uygulama Caddy gibi bir ters vekilin arkasında, düz HTTP ile çalışır; HTTPS'i vekil sağlar.
  const proxy = config.proxy === true && !secure;
  const profileName = config.profil ?? 'kucuk';
  const profile = PROFILES[profileName];
  if (!profile) throw new Error('profil ayarı kucuk, orta veya kurumsal olmalı.');
  const lanHttp = !secure && !proxy && host !== '127.0.0.1';
  const isOwn = ownAddress ?? (address => ownAddresses().has(address));
  // HTTPS'siz ağ kurulumunda başka cihazdan gelen istek: arayüz açılır, giriş ve API reddedilir.
  const plainRemote = req => lanHttp && !isOwn(req.socket.remoteAddress);
  if (lanHttp && !profile.lanHttp) throw new Error('Orta ve kurumsal profilde ağa açmak için TLS sertifikası ve anahtarı gerekir.');
  const baseUrl = new URL(config.baseUrl ?? `${secure?'https':'http'}://127.0.0.1:${port}`);
  if (baseUrl.protocol !== (secure||proxy?'https:':'http:') || baseUrl.pathname !== '/' ||
      baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash ||
      (!secure && !proxy && !lanHttp && baseUrl.hostname !== '127.0.0.1')) throw new Error('baseUrl ayarı geçersiz.');
  const dbPath = resolve(ROOT,config.database ?? 'veri/destek.sqlite');
  mkdirSync(dirname(dbPath), { recursive:true });
  const mainStore = openStore(dbPath);
  const mail = send ?? graphClient(config.mail ?? {});
  if (mail.mode==='live' && (!(secure||proxy) || ['127.0.0.1','localhost','[::1]'].includes(baseUrl.hostname))) {
    throw new Error('Canlı gönderim için alıcıların erişebileceği bir HTTPS baseUrl ayarlayın.');
  }
  const tick = mailWorker(mainStore,mail,baseUrl.origin);
  const backupConfig = config.yedek ?? {};
  const backup = backupWorker(mainStore, {
    enabled: backupConfig.acik !== false && config.database !== ':memory:' && config.demo?.acik !== true,
    dir: resolve(ROOT, backupConfig.klasor ?? 'yedek'),
    keep: Number(backupConfig.saklanacak ?? profile.backupKeep),
    hour: Number(backupConfig.saat ?? 2)
  });
  const https = secure || proxy;
  // Kurum kurulumunda ilk yönetici ortam değişkeninden (Docker: DESTEK_ILK_YONETICI + DESTEK_ILK_SIFRE).
  // Çalışma alanı boşsa bir kez kurulur; sonra değişkenler yok sayılır (parola uygulamadan değiştirilir).
  const ilk = config.ilkYonetici;
  if (ilk?.eposta && config.demo?.acik !== true && !mainStore.read()) {
    const email = String(ilk.eposta).trim().toLowerCase();
    if (!validAddress(email) || !validPassword(ilk.sifre)) throw new Error('İlk yönetici için geçerli bir e-posta ve en az 12 karakterli parola gerekli (DESTEK_ILK_YONETICI, DESTEK_ILK_SIFRE).');
    const id = randomUUID();
    const state = seed(id, email);
    state.users[0].name = String(ilk.ad ?? '').trim().slice(0, 120) || 'Sistem yöneticisi';
    state.isDemo = false;
    for (const key of ['locations','departments','people','supports','attendance','volumes','windows','notifications','events','orgUnits','requests']) state[key] = [];
    state.settings.orgLevels = ['Bölüm'];
    state.users = state.users.slice(0, 1);
    mainStore.initialize(id, state, passwordHash(ilk.sifre));
    console.log(`İlk yönetici oluşturuldu: ${email}. İlk girişten sonra parolayı uygulamadan değiştirin.`);
  }
  const demoConfig = config.demo ?? {};
  const demo = demoConfig.acik === true ? demoManager({
    dir: resolve(ROOT, demoConfig.klasor ?? 'veri/demo'),
    ttlHours: Number(demoConfig.saat ?? 72), max: Number(demoConfig.enFazla ?? 200), perIpHour: Number(demoConfig.saatlikIpSiniri ?? 10), idleHours: Number(demoConfig.bostaSaat ?? 1), passwordHash: unusablePassword
  }) : null;
  // Vekil arkasında gerçek istemci adresi: Cloudflare → CF-Connecting-IP, Caddy → X-Forwarded-For.
  // Vekil arkasında gerçek IP yalnız güvenilen vekilden okunur; istemcinin yazdığı başlık sınırları aşmaya yetmez (gercek-ip.mjs).
  // Kurulum bildirimi ve sürüm kontrolü: yalnız kurum kurulumunda, yalnız yöneticinin onayıyla (server/kurulum.mjs).
  const haber = demo ? null : kurulumHaberlesme(mainStore.db, { bildirimUrl: config.haberlesme?.bildirimUrl, surumUrl: config.haberlesme?.surumUrl, dil: config.dil, fetcher });
  // Yalnız sınır sayaçlarında kullanılır: IPv6 /64 bloğuna indirgenir (DIY-02)
  const clientIp = req => sinirAnahtari(proxy ? gercekIp(req) : req.socket.remoteAddress);
  const loginAttempts = new Map();
  const accountAttempts = new Map();
  // Aynı hesaba aynı adresten 15 dakikada 5 hatalı denemeden sonra o hesap o adreste geçici olarak kilitlenir (proxy
  // arkasında da çalışır). Kilit hesap + IP çiftine bağlı (19 Aralık 2026 kararı): yöneticinin e-postasını bilen biri yanlış
  // denemelerle onu her yerden kilitleyemez; yönetici başka bilgisayardan doğru parolayla girer. Kaba kuvvet aynı ölçüde yavaşlar.
  const lockKey = (email,req) => `${email}|${clientIp(req)}`;
  const accountLocked = (email,req) => { const a = accountAttempts.get(lockKey(email,req)); return a && a.until > Date.now() && a.count >= 5; };
  const accountFailed = (email,req) => { const key=lockKey(email,req); let a = accountAttempts.get(key); if (!a || a.until < Date.now()) a = { count:0, until:Date.now()+900000 }; a.count++; accountAttempts.set(key,a); };
  const fakeHash = passwordHash(randomUUID()); // açılışta bir kez
  const sessionTtl = 12 * 3600000;
  // Ortak ölçüm ve geri bildirim (olcum.ysfdurak.com): yalnız herkese açık demoda. Kurum kurulumunda sayfaya
  // eklenmez, CSP dış adrese izin vermez. DEMO_OLCUM=false ile demoda da kapatılabilir.
  const olcum = Boolean(demo) && config.demo?.olcum !== false;
  const OLCUM = 'https://olcum.ysfdurak.com';
  // Kurum kurulumunda (ölçüm yokken) ağ isteği göndermeyen "Geri bildirim ver" düğmesi (ysfdurak.com/sablonlar/geri-bildirim).
  // DESTEK_GERI_BILDIRIM_ADRES kurumun adresine yönlendirir (GitHub ve geliştirici adresi gizlenir); DESTEK_GERI_BILDIRIM=kapali kapatır.
  const geriBildirim = !olcum && config.geriBildirim?.kapali !== true;
  const gbAdres = String(config.geriBildirim?.adres ?? '').trim().replace(/[^A-Za-z0-9.@_+-]/g, '');
  const csp = `default-src 'self'; script-src 'self'${olcum ? ' '+OLCUM : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'${olcum ? ' '+OLCUM : ''}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`;
  const statikGonder = statikSunucu();
  const assets = new Map([
    ['/', ['index.html','text/html; charset=utf-8']],
    ['/app.js', ['app.js','text/javascript; charset=utf-8']],
    ['/app.css', ['app.css','text/css; charset=utf-8']],
    ['/favicon.svg', ['favicon.svg','image/svg+xml']],
    ...(olcum ? [['/olcum.js', ['olcum.js','text/javascript; charset=utf-8']]] : []),
    ...(geriBildirim ? [['/geri-bildirim.js', ['geri-bildirim.js','text/javascript; charset=utf-8']]] : []),
    // Yazı tipleri sunucudan (dış adrese istek yok): DM Sans ve Manrope, SIL OFL 1.1
    ['/fonts/dm-sans-latin-wght-normal.woff2', ['fonts/dm-sans-latin-wght-normal.woff2','font/woff2']],
    ['/fonts/dm-sans-latin-ext-wght-normal.woff2', ['fonts/dm-sans-latin-ext-wght-normal.woff2','font/woff2']],
    ['/fonts/manrope-latin-wght-normal.woff2', ['fonts/manrope-latin-wght-normal.woff2','font/woff2']],
    ['/fonts/manrope-latin-ext-wght-normal.woff2', ['fonts/manrope-latin-ext-wght-normal.woff2','font/woff2']]
  ]);
  function json(res,status,data) {
    // İngilizce arayüzden gelen istekte hata iletisi İngilizce döner
    if (typeof data?.error === 'string') data = { ...data, error: tx(langOf(res.req), data.error) };
    const text = JSON.stringify(data);
    const headers = { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' };
    // Büyük yanıt sıkıştırılır (arka iş parçacığında): bir yıllık veride 9 MB yerine 1 MB'tan az gider. Yanıtta gizli anahtar yok.
    if (text.length > 65536 && /\bgzip\b/.test(String(res.req.headers['accept-encoding'] ?? ''))) {
      gzip(text,{ level:4 },(error,packed) => {
        if (error) { res.writeHead(status,headers); return res.end(text); }
        res.writeHead(status,{ ...headers, 'Content-Encoding':'gzip', Vary:'Accept-Encoding' });
        res.end(packed);
      });
      return;
    }
    res.writeHead(status,headers);
    res.end(text);
  }
  function girisKoy(html,req,hasDemo) {
    const q = new URL(req.url,baseUrl).searchParams.get('lang');
    const dil = q === 'tr' || q === 'en' ? q : langOf(req);
    const gun = Math.round(demo.ttlHours/24);
    let kart = '';
    // 1 günlük demoda İngilizce çoğul bozulur; kart o zaman app.js ile çizilir.
    if (!hasDemo && gun !== 1) try { kart = readFileSync(resolve(ROOT,'public',`giris-${dil}.html`),'utf8').replace('987',String(gun)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const acilis = JSON.stringify({setup:false, local:false, demo:true, hasDemo, ttlHours:demo.ttlHours, oturum:false});
    return html.replace('<html lang="tr">',`<html lang="${dil}">`)
      .replace('<div id="root"></div>',() => `<div id="root">${kart}</div><script type="application/json" id="acilis">${acilis}</script>`);
  }
  const readCookie = (req,name) => new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1];
  const cookie = req => readCookie(req,'destek_session');
  const cookies = new WeakMap();
  function addCookie(res,name,value,maxAge) {
    const list = cookies.get(res) ?? [];
    list.push(`${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${https?'; Secure':''}`);
    cookies.set(res,list);
    res.setHeader('Set-Cookie',list);
  }
  const setCookie = (res,value,maxAge) => addCookie(res,'destek_session',value,maxAge);
  function newSession(res,id,store) {
    const token = randomBytes(32).toString('hex');
    // Süresi geçmiş oturum silme ve yeni oturum tek işlemde: iki ayrı yazma iki diske eşitleme (fsync) demekti; silme
    // sessions_expires dizininden (Kalkan gece yük testi, 19-20 Aralık 2026; tests/oturum.test.mjs).
    store.transaction(() => {
      store.db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
      store.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(sha256(token),id,Date.now()+sessionTtl);
    });
    setCookie(res,token,sessionTtl/1000);
  }
  // Çerezdeki oturumun aktif kullanıcısı; oturum yoksa ya da geçersizse undefined.
  function sessionUser(req,data,store) {
    const token = data && cookie(req);
    const session = token && store.db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(sha256(token),Date.now());
    return session ? data.state.users.find(user => user.id === session.user_id && user.active) : undefined;
  }
  // Sekme hangi hesapla açıldıysa yazma isteği onu X-Hesap ile taşır (lib/hesap.mjs). Öteki sekmede başka hesaba geçildiyse
  // işlem yapılmaz: kayıt yeni kişinin adına geçiyordu. Başlığı göndermeyen istemci (açık kalmış eski sekme, betik) eskisi gibi çalışır.
  // Giriş, çıkış, kurulum ve demo açma oturumu değiştiren uçlardır; karşılaştırılmaz.
  const HESAPSIZ = new Set(['/api/startup','/api/setup','/api/login','/api/logout','/api/demo']);
  function hesapDenetle(req,res,path,store) {
    const token = store && path.startsWith('/api/') && !HESAPSIZ.has(path) && cookie(req);
    const id = token && store.db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(sha256(token),Date.now())?.user_id;
    if (!id) return;
    res.setHeader('X-Hesap',encodeURIComponent(id));
    const sekme = req.headers['x-hesap'];
    if (req.method === 'POST' && sekme && sekme !== encodeURIComponent(id)) throw Object.assign(new RequestError(409,'Bu tarayıcıda başka bir hesaba geçildi; işlem yapılmadı. Sayfayı yenile.'),{ kod:'hesap_degisti' });
  }
  function context(req,data,store) {
    // Hiyerarşi biriminden verilen yetki burada bölümlere açılır; kurallar (access, writable, canDecide) aynı kalır.
    const found = sessionUser(req,data,store);
    const real = found && withScope(data.state,found);
    if (!real) throw new RequestError(401,'AUTH');
    // Örnek verili kurum alanında sahipten başka parolalı kullanıcı oluşunca kimlik seçici kapanır (19 Aralık 2026 kararı):
    // gerçek kullanıcılar gelince deneme ile gerçek iş karışmasın (sahip, Sevgi olarak girip Halil olarak onaylayabiliyordu).
    // Herkese açık demo sunucusunda alan ziyaretçiye özeldir, seçici açık kalır. Hesap satırı silinmediği için kullanıcı
    // sonradan pasife alınsa da seçici kapalı kalır (güvenli yön).
    const canTest = data.state.isDemo && real.id === data.meta.owner
      && (Boolean(demo) || !store.db.prepare('SELECT 1 FROM accounts WHERE user_id<>? LIMIT 1').get(data.meta.owner));
    const testId = req.headers['x-demo-user'];
    const chosen = canTest && testId ? withScope(data.state,data.state.users.find(user => user.id === testId && user.active)) : real;
    if (!chosen) throw new RequestError(403,'Seçilen kullanıcı aktif değil.');
    // Başka kullanıcı seçilerek yapılan işlem geçmişe "Demo Yönetici (Derya olarak)" diye yazılır (18 Aralık 2026 kararı):
    // yetki seçilen kişininkidir, ama işlemi yapan gerçek oturumdur.
    const actor = chosen.id === real.id ? real : { ...chosen, asBy:real.name, asById:real.id, asEn:langOf(req)==='en' };
    // Seçicinin neden yok olduğu ekranda söylenir (örnek verili alanın sahibi, gerçek kullanıcı eklendi)
    const testKapali = !canTest && data.state.isDemo && real.id === data.meta.owner;
    return { data, real, actor, canTest, testKapali };
  }
  function payload(ctx,req) {
    const { data, real, actor, canTest, testKapali } = ctx;
    const since=puantajBaslangici(), tum=tumPuantaj(req);
    const state=scoped(data.state,actor);
    // İşlem kayıtlarının da yalnız son günleri gider (yılda 24 bin satır, yanıtın üçte biriydi); "Eski kayıtları da getir" hepsini alır.
    const events=tum ? state.events : state.events.filter(e=>e.time.slice(0,10)>=since);
    return {
      state: { ...state, events }, actor, revision:data.meta.revision,
      bilinen: demo || actor!==real ? undefined : [data.meta.revision,real.id,since,tum?1:0].join('|'),
      eskiIslem: state.events.length-events.length || undefined,
      // Puantajın yalnız son günleri gönderildiyse başlangıcı; satır sayısını yalnız yönetici görür
      puantaj: data.puantaj ? { since:data.puantaj.since, ...(actor.role==='admin' ? { total:data.puantaj.total } : {}) } : undefined,
      canTest, testUsers:canTest ? data.state.users : [], testKapali: testKapali || undefined,
      demo: demo ? { ttlHours: demo.ttlHours } : undefined,
      mail:actor.role==='admin' && !demo ? { mode:mail.mode, testRecipient:mail.testRecipient, canTest:mail.mode==='test' } : undefined,
      backup:actor.role==='admin' && !demo ? { ...backup.info(), profile:profileName } : undefined,
      surum:actor.role==='admin' && !demo ? SURUM : undefined,
      kurulum:actor.role==='admin' && haber?.acik ? true : undefined
    };
  }
  async function handler(req,res) {
    try {
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','same-origin');
      res.setHeader('Content-Security-Policy',csp);
      if (req.method === 'GET' && req.url === '/healthz') {
        mainStore.db.prepare('SELECT 1').get();
        // Bütün projelerde aynı biçim: 200 ve {"ok":true} (izleme yalnız durum koduna ve "ok" kelimesine bakar).
        res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
        return res.end('{"ok":true}');
      }
      // Access istemcisi kaldırıldı (kullanıcı kararı, 24 Aralık 2026): onay uyarılarını göstermiyordu, izinli kişiye yazılan destek
      // tek tıkla onaylanıyordu. Sahada kalmış eski form sessizce bozulmasın; anladığı biçimde (ERROR<sekme>ileti) yanıt alır.
      if (req.headers['x-destek-access'] === '1') {
        res.writeHead(410, { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' });
        return res.end('ERROR\tAccess istemcisi kaldırıldı. Destek Merkezi\'ne tarayıcıdan, aynı adres ve hesapla gir.');
      }
      // Demo sunucusunda her istek, çerezdeki anahtarın gösterdiği ziyaretçi alanında çalışır.
      let store = demo ? demo.storeFor(readCookie(req,DEMO_COOKIE)) : mainStore;
      if (req.headers.host !== baseUrl.host) throw new RequestError(421,'Uygulamayı ayarlanan adres üzerinden açın.');
      const path = new URL(req.url,baseUrl).pathname;
      // Derlemenin gerektiğinde yüklenen parçaları (public/parca/, ör. Excel kitaplığı). Ad içerik özeti taşır: uzun önbellek.
      if (req.method === 'GET' && /^\/parca\/[A-Za-z0-9_-]+\.js$/.test(path)) {
        let body;
        try { body = readFileSync(resolve(ROOT,'public',path.slice(1))); }
        catch (error) { if (error.code !== 'ENOENT') throw error; throw new RequestError(404,'Sayfa bulunamadı.'); }
        res.setHeader('Content-Type','text/javascript; charset=utf-8');
        res.setHeader('Cache-Control','public, max-age=31536000, immutable');
        return statikGonder(req,res,path,body);
      }
      if (req.method === 'GET' && assets.has(path)) {
        const [file,type] = assets.get(path);
        let body;
        try { body = readFileSync(resolve(ROOT,'public',file)); }
        catch (error) {
          // Derlenmemiş kurulumda boş 500 yerine ne yapılacağını söyle.
          if (error.code !== 'ENOENT') throw error;
          console.error(`public/${file} bulunamadı. Önce "npm run build" çalıştırın.`);
          res.writeHead(503, { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store' });
          res.end('Uygulama dosyaları derlenmemiş. Sunucu klasöründe "npm run build" çalıştırıp yeniden başlatın.');
          return;
        }
        // Tarayıcı kurumun saat dilimini sayfadan okur (lib/saat-dilimi.mjs).
        if (saatDilimi() !== VARSAYILAN && file === 'index.html') body = body.toString('utf8').replace('<html ', `<html data-saat-dilimi="${saatDilimi().replace(/[^A-Za-z0-9_+/-]/g, '')}" `);
        // Herkese açık demoda (DEMO_MODE) giriş sayfasına arama ve paylaşım etiketleri eklenir. Kurum kurulumunda eklenmez.
        if (demo && file === 'index.html') body = body.toString('utf8').replace('<title>Destek Merkezi</title>', seoHead(baseUrl));
        if (olcum && file === 'index.html') body = body.toString('utf8').replace('<script type="module" src="/app.js"></script>', '<script src="/olcum.js" defer></script>\n<script type="module" src="/app.js"></script>');
        if (geriBildirim && file === 'index.html') body = body.toString('utf8').replace('<script type="module" src="/app.js"></script>', `<meta name="geri-bildirim" data-proje="Destek Merkezi" data-depo="ysfdurak/destek-merkezi"${gbAdres ? ` data-adres="${gbAdres}"` : ''}>\n<script src="/geri-bildirim.js" defer></script>\n<script type="module" src="/app.js"></script>`);
        // Demoya oturumsuz gelen ziyaretçi: /api/startup yanıtı sayfanın içinde gider, ilk gelişte giriş kartı da hazır
        // HTML olarak gelir (telefonda app.js inip çalışmadan görünür). Yanıt ziyaretçiye özeldir; no-store: geri tuşunda
        // eski kopya "demo alanın yok" deyip var olan alanı sıfırlatmasın.
        const giris = demo && file === 'index.html' && !plainRemote(req) && !sessionUser(req,store && store.read(),store) ? girisKoy(body.toString('utf8'),req,Boolean(store)) : null;
        res.setHeader('Content-Type',type);
        res.setHeader('Cache-Control',giris ? 'no-store' : 'no-cache');
        if (giris) return res.end(giris); // ziyaretçiye özel: sıkıştırılmaz, etiketi olmaz
        return statikGonder(req,res,path,body);
      }
      if (req.method === 'POST' && req.headers.origin !== baseUrl.origin) throw new RequestError(403,'Geçersiz istek kaynağı.');
      if (path.startsWith('/api/') && path !== '/api/startup' && plainRemote(req)) throw new RequestError(403,HTTPS_REQUIRED);
      hesapDenetle(req,res,path,store);
      if (req.method === 'GET' && path === '/api/startup') {
        // oturum: arayüz açılışta korumalı /api/state'i yalnız geçerli oturum varken ister. Oturumu olmayan ziyaretçi
        // için bu beklenen durumdur, hata değil: 200 ile söylenir (konsolda 401 görünmez). /api/state yetkisiz isteğe
        // 401 vermeye devam eder.
        if (plainRemote(req)) return json(res,200,{setup:false, local:false, httpsRequired:true, oturum:false});
        const oturum = Boolean(store && sessionUser(req,store.read(),store));
        if (demo) return json(res,200,{setup:false, local:false, demo:true, hasDemo:Boolean(store), ttlHours:demo.ttlHours, oturum});
        return json(res,200,{setup:!store.read(), local:!proxy && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress), oturum});
      }
      if (req.method === 'POST' && path === '/api/demo') {
        if (!demo) throw new RequestError(404,'Sayfa bulunamadı.');
        const { yeni } = await readJson(req);
        if (yeni === true && store) { demo.reset(readCookie(req,DEMO_COOKIE)); store = null; }
        if (store) {
          // Süresi dolmamış alana geri dönüş: yeni oturum açılır.
          newSession(res,store.read().meta.owner,store);
          demo.count('devam');
          return json(res,200,{ok:true});
        }
        let created;
        try { created = demo.create(clientIp(req), langOf(req)); }
        catch (error) { throw new RequestError(error.status ?? 500, error.status ? error.message : 'Demo alanı açılamadı.'); }
        store = created.store;
        addCookie(res,DEMO_COOKIE,created.token,demo.ttlHours*3600);
        newSession(res,created.userId,store);
        return json(res,201,{ok:true});
      }
      if (demo && ['/api/setup','/api/login','/api/password','/api/mail-test'].includes(path)) throw new RequestError(403,'Bu işlem demo sunucusunda kapalı.');
      if (req.method === 'POST' && path === '/api/setup') {
        if (proxy || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new RequestError(403,'İlk kurulum sunucunun başında yapılır.');
        if (store.read()) throw new RequestError(409,'Çalışma alanı zaten kuruldu.');
        const { name, email, password, demo } = await readJson(req);
        if (typeof name!=='string' || !gorunenMetin(name) || name.length>120 || !validAddress(email) || !validPassword(password)) throw new RequestError(400,'Ad, e-posta ve en az 12 karakterli parola gerekli.');
        const id=randomUUID();
        const state=seed(id,email.trim().toLowerCase());
        state.users[0].name=name.trim();
        state.isDemo=demo===true;
        if (state.isDemo) sampleHistory(state);
        if (!state.isDemo) {
          for (const key of ['locations','departments','people','supports','attendance','volumes','windows','notifications','events','orgUnits','requests']) state[key]=[];
          state.settings.orgLevels=['Bölüm'];
          state.users=state.users.slice(0,1);
        }
        store.initialize(id,state,passwordHash(password));
        newSession(res,id,store);
        return json(res,201,{ok:true});
      }
      if (req.method === 'POST' && path === '/api/login') {
        const { email,password } = await readJson(req);
        const key=clientIp(req);
        const emailKey=String(email).trim().toLowerCase();
        if (accountLocked(emailKey,req)) throw new RequestError(429,'Bu hesap için çok fazla hatalı deneme yapıldı. 15 dakika sonra yeniden deneyin.');
        const user=store.read()?.state.users.find(user=>user.active && user.email.toLowerCase()===String(email).trim().toLowerCase());
        const account=user && store.db.prepare('SELECT password FROM accounts WHERE user_id=?').get(user.id);
        const matches=validPassword(password) && await passwordMatches(password,account?.password ?? fakeHash);
        // Özet beklenirken eşzamanlı yanlışlar sayaçlara yazılmış olabilir (hata defteri "Aynı anda gönderilen PIN
        // denemeleri kilidi aştı"): sayaç await'ten SONRA okunur, kilit doğru parolada da yeniden sorulur.
        if (matches && account && accountLocked(emailKey,req)) throw new RequestError(429,'Bu hesap için çok fazla hatalı deneme yapıldı. 15 dakika sonra yeniden deneyin.');
        let limit=loginAttempts.get(key);
        if (!limit || limit.until<Date.now()) limit={ count:0, until:Date.now()+600000 };
        if (!account || !matches) {
          limit.count++;
          loginAttempts.set(key,limit);
          accountFailed(emailKey,req);
          // Ağ (IP) sınırı yalnız yanlış denemeyi durdurur (19 Aralık 2026, kilitlerde genel karar): ortak çıkış adresli
          // kurumda bir kişinin yanlışları herkesi 10 dakika dışarıda bırakıyordu. Tahmini hesap + IP kilidi sınırlar.
          if (limit.count>30) throw new RequestError(429,'Çok fazla giriş denemesi yapıldı. 10 dakika sonra yeniden deneyin.');
          throw new RequestError(401,'E-posta veya parola hatalı.');
        }
        accountAttempts.delete(lockKey(emailKey,req));
        newSession(res,user.id,store);
        return json(res,200,{ok:true});
      }
      if (req.method==='POST' && path==='/api/logout') {
        const token=cookie(req);
        if (token && store) store.db.prepare('DELETE FROM sessions WHERE token=?').run(sha256(token));
        setCookie(res,'',0);
        return json(res,200,{ok:true});
      }
      if (req.method==='GET' && path==='/api/state') {
        // Açık her sekme dakikada bir sorar: değişen bir şey yoksa megabaytlarca durum yerine tek satır yanıt (DST-02).
        const bilinen=req.headers['x-bilinen'];
        if (bilinen && store && !demo) {
          const token=cookie(req), session=token && store.db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(sha256(token),Date.now());
          const v=session && store.surum(session.user_id);
          if (v?.active && bilinen===[v.revision,session.user_id,v.since,tumPuantaj(req)?1:0].join('|')) return json(res,200,{ayni:true,revision:v.revision});
        }
        return json(res,200,payload(context(req,store?.read(tumPuantaj(req)),store),req));
      }
      if (req.method==='POST' && path==='/api/password') {
        const ctx=context(req,store?.read(),store);
        const { current, next }=await readJson(req);
        const emailKey=ctx.real.email.toLowerCase();
        if (accountLocked(emailKey,req)) throw new RequestError(429,'Çok fazla hatalı deneme. 15 dakika sonra yeniden deneyin.');
        const account=store.db.prepare('SELECT password FROM accounts WHERE user_id=?').get(ctx.real.id);
        if (!account || !validPassword(current) || !(await passwordMatches(current,account.password))) { accountFailed(emailKey,req); throw new RequestError(400,'Mevcut parola hatalı.'); }
        if (accountLocked(emailKey,req)) throw new RequestError(429,'Çok fazla hatalı deneme. 15 dakika sonra yeniden deneyin.');
        if (!validPassword(next)) throw new RequestError(400,'Yeni parola 12–200 karakter olmalı.');
        if (next===current) throw new RequestError(400,'Yeni parola eskisiyle aynı olamaz.');
        store.setPassword(ctx.real.id,passwordHash(next));
        store.update(({ state })=>{ record(state,ctx.real,'Parola değiştirildi',ctx.real.email); });
        newSession(res,ctx.real.id,store);
        return json(res,200,{ok:true});
      }
      if (path==='/api/kurulum') {
        if (!haber) throw new RequestError(404,'Sayfa bulunamadı.');
        const ctx=context(req,store?.read(),store);
        if (ctx.real.role!=='admin' || ctx.actor.role!=='admin') throw new RequestError(403,'Bu işlem için yönetici yetkisi gerekli.');
        if (req.method==='GET') {
          const sonuc=await haber.surumKontrolEt();
          const d=haber.durum();
          return json(res,200,{...d,surumKontrol:{...d.surumKontrol,sonuc:sonuc ?? d.surumKontrol.sonuc}});
        }
        if (req.method!=='POST') throw new RequestError(405,'Yöntem desteklenmiyor.');
        const body=await readJson(req);
        try {
          if (body.islem==='bildir') await haber.bildir(body);
          else if (body.islem==='reddet') haber.reddet();
          else if (body.islem==='surum-kontrol') { haber.surumKontrolAyarla(body.acik===true); if (body.acik===true) await haber.surumKontrolEt(true); }
          else if (body.islem==='simdi-kontrol') await haber.surumKontrolEt(true);
          else throw new RequestError(400,'İşlem tanınmadı.');
        } catch (error) { throw error instanceof RequestError ? error : new RequestError(error.status ?? 500,error.status ? error.message : 'İşlem tamamlanamadı.'); }
        return json(res,200,haber.durum());
      }
      if (req.method==='POST' && path==='/api/mail-test') {
        const ctx=context(req,store?.read(),store);
        if (ctx.real.role!=='admin' || ctx.actor.role!=='admin' || mail.mode!=='test') throw new RequestError(403,'Graph test modu ve yönetici yetkisi gerekli.');
        await readJson(req);
        try {
          await mail.send({ id:randomUUID(), recipients:[mail.testRecipient], subject:'Destek Merkezi · Bağlantı testi', body:'Microsoft Graph bağlantı testi. Bu ileti personel veya puantaj verisi içermez.' });
          return json(res,200,{message:'Microsoft test e-postasını gönderime kabul etti.'});
        } catch (error) {
          throw new RequestError(502,error.kind ? error.message : 'Bağlantı testi başarısız.');
        }
      }
      if (req.method==='POST' && path==='/api/state') {
        const body=await readJson(req);
        let passwordChanged=false;
        let ctx;
        if (!store) throw new RequestError(401,'AUTH');
        // Eski tarihe yazılan kayıtta puantaj kontrolü bütün puantajla yapılır; yoksa var olan puantaj "yok" sayılırdı.
        const full=tumPuantaj(req) || eskiTarihVar(body.payload,puantajBaslangici());
        const result=store.update(data=>{
          ctx=context(req,data,store);
          // kayitlar: ekranın dayandığı satırların sürümü ({"supports:<id>": 3}). Yalnız onlar karşılaştırılır; başka kayda
          // yazan kişi engel olmaz. Bütün veri için tek sürüm varken vardiya sonunda 10 kişiden 8'i hata alıyordu (DST-01).
          // kayitlar göndermeyen istemci (eski sekme, betik) eski kurala bağlıdır.
          if (!body.kayitlar) { if (body.revision!==data.meta.revision) throw new RequestError(409,'Kayıtlar değişti. Ekranı yenileyip tekrar deneyin.'); }
          else for (const [key,seen] of kayitSurumleri(body)) {
            const [table,id]=key;
            const row=table==='settings' ? data.state.settings : data.state[table]?.find(x=>x.id===id);
            if (row && (row.rev ?? 0)!==seen) throw new RequestError(409,'Bu kaydı sen açtıktan sonra başka biri değiştirdi.');
          }
          const p=body.payload ?? {};
          if (body.action==='definition' && p.kind==='users') {
            if (ctx.real.role!=='admin') throw new RequestError(403,'Kullanıcı yönetimi yetkiniz yok.');
            if (!p.value || typeof p.value!=='object') throw new RequestError(400,'Kullanıcı bilgisi eksik.');
            const { localPassword, id:existing, name, email, role, deptIds, orgUnitIds, active }=p.value;
            const id=existing || randomUUID();
            if (id===data.meta.owner && (role!=='admin' || active===false)) throw new RequestError(400,'Kurulum yöneticisi aktif yönetici olarak kalmalı.');
            if (localPassword && !validPassword(localPassword)) throw new RequestError(400,'Parola 12–200 karakter olmalı.');
            if (!existing && !localPassword && !data.state.isDemo) throw new RequestError(400,'Yeni kullanıcı için parola belirleyin.');
            try { applyAction(data.state,ctx.actor,'definition',{kind:'users',value:{id,name,email,role,deptIds,orgUnitIds,active}}); }
            catch (error) { throw new RequestError(400,error.message); }
            // Save first so the new account's user foreign key exists inside this transaction.
            if (localPassword) ctx.account={id,hash:passwordHash(localPassword)};
            // Pasife alınan hesabın açık oturumları silinir: önceden oturum yalnız beklemede kalıyor, hesap yeniden
            // açılınca eski çerez (ör. kaybolan cihazdaki) yeniden çalışıyordu (tur 2, 19 Aralık 2026).
            if (active===false) ctx.revoke=id;
            return;
          }
          try { applyAction(data.state,ctx.actor,body.action,p); }
          catch (error) { throw error.kod==='puantaj_degisti' ? Object.assign(new RequestError(409,error.message),{ kod:error.kod }) : new RequestError(400,error.message); }
        }, () => {
          if (ctx.revoke) store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(ctx.revoke);
          if (ctx.account) {
            store.setPassword(ctx.account.id,ctx.account.hash);
            passwordChanged=ctx.account.id===ctx.real.id;
          }
        },full);
        if (!result) throw new RequestError(401,'AUTH');
        if (passwordChanged) newSession(res,ctx.real.id,store);
        ctx.data=result;
        if (body.action==='rules' && !demo) void tick().catch(console.error);
        if (demo) demo.count('islem');
        return json(res,200,payload(ctx,req));
      }
      throw new RequestError(404,'Sayfa bulunamadı.');
    } catch (error) {
      if (!error.status) console.error('İstek hatası:',error.message);
      if (!res.headersSent) json(res,error.status ?? 500,{error:error.status ? error.message : 'İşlem tamamlanamadı. Sunucu günlüğüne bakın.',...(error.kod ? { kod:error.kod } : {})});
    }
  }
  const server=secure ? httpsServer({
    ...(config.tls.pfx
      ? { pfx:readFileSync(resolve(ROOT,config.tls.pfx)), passphrase:config.tls.parola ?? '' }
      : { key:readFileSync(resolve(ROOT,config.tls.key)), cert:readFileSync(resolve(ROOT,config.tls.cert)) }),
    minVersion:'TLSv1.2'
  },handler) : httpServer(handler);
  return {server,store:mainStore,demo,tick,backup,host,port,baseUrl,lanHttp,proxy};
}

// Docker/VPS kurulumu: ayarlar ayarlar.json yerine ortam değişkenlerinden okunur (.env.example).
export function configFromEnv(env) {
  const flag = name => env[name] === 'true';
  const data = env.DATA_DIR ?? '/data';
  return {
    profil: 'orta',
    host: env.HOST ?? '0.0.0.0',
    port: Number(env.PORT ?? 8080),
    baseUrl: env.DESTEK_BASE_URL,
    proxy: true,
    database: resolve(data,'destek.sqlite'),
    yedek: { acik: true, klasor: resolve(data,'backups'), saklanacak: Number(env.BACKUP_KEEP ?? 30), saat: Number(env.BACKUP_HOUR ?? 2) },
    ilkYonetici: env.DESTEK_ILK_YONETICI ? { eposta: env.DESTEK_ILK_YONETICI, sifre: env.DESTEK_ILK_SIFRE, ad: env.DESTEK_ILK_AD } : undefined,
    haberlesme: { bildirimUrl: env.DESTEK_BILDIRIM_URL ?? '', surumUrl: env.DESTEK_SURUM_URL ?? '' },
    dil: env.DESTEK_LANG === 'en' ? 'en' : 'tr',
    saatDilimi: env.DESTEK_SAAT_DILIMI ?? '',
    geriBildirim: { adres: env.DESTEK_GERI_BILDIRIM_ADRES ?? '', kapali: env.DESTEK_GERI_BILDIRIM === 'kapali' },
    demo: { acik: flag('DEMO_MODE'), klasor: resolve(data,'demo'), saat: Number(env.DEMO_TTL_HOURS ?? 72), enFazla: Number(env.DEMO_MAX ?? 200), saatlikIpSiniri: Number(env.DEMO_PER_IP_HOUR ?? 10), bostaSaat: Number(env.DEMO_IDLE_HOURS ?? 1), olcum: env.DEMO_OLCUM !== 'false' },
    // Microsoft 365 (Graph) e-postası: DESTEK_MAIL_MODE=test|live ve aşağıdaki değişkenler (kurulum/KURULUM.md).
    // Gizli anahtar DESTEK_GRAPH_SECRET'tan okunur (server/mail.mjs). Varsayılan kapalı: taslak hazırlanır, gönderilmez.
    mail: env.DESTEK_MAIL_MODE && env.DESTEK_MAIL_MODE !== 'off' ? {
      mode: env.DESTEK_MAIL_MODE,
      tenantId: env.DESTEK_GRAPH_TENANT_ID,
      clientId: env.DESTEK_GRAPH_CLIENT_ID,
      sender: env.DESTEK_MAIL_SENDER,
      testRecipient: env.DESTEK_MAIL_TEST_RECIPIENT,
      allowedRecipientDomains: String(env.DESTEK_MAIL_DOMAINS ?? '').split(',').map(d => d.trim()).filter(Boolean)
    } : { mode: 'off' }
  };
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const config=process.env.DESTEK_BASE_URL ? configFromEnv(process.env) : JSON.parse(readFileSync(resolve(ROOT,process.env.DESTEK_CONFIG ?? 'ayarlar.json'),'utf8').replace(/^\uFEFF/,''));
    const app=createApplication(config);
    app.server.on('error',error=>{
      console.error(error.code==='EADDRINUSE'?'Bu port kullanımda. Destek Merkezi zaten açık olabilir.':error.message);
      process.exitCode=1;
    });
    app.server.listen(app.port,app.host,()=>{
      console.log(`Destek Merkezi hazır: ${app.baseUrl.origin}\nArka plan kontrolleri bu pencere açık kaldığı sürece çalışır.`);
      if (app.lanHttp) console.warn('UYARI: Uygulama yerel ağa HTTPS olmadan açık. Yalnız bu bilgisayardan giriş yapılabilir; başka cihazlar HTTPS gerektiği iletisini görür. HTTPS kurulumu: KURULUM.md › Yerel ağa açma.');
      if (process.platform==='win32' && process.argv.includes('--open')) {
        execFile('rundll32.exe',['url.dll,FileProtocolHandler',app.baseUrl.origin],error=>{
          if (error) console.error('Tarayıcı açılamadı. Yukarıdaki adresi tarayıcıya yazın.');
        });
      }
      const check=()=>{ app.backup.run(); app.demo?.cleanup(); return app.tick().catch(error=>console.error('Arka plan hatası:',error.message)); };
      void check();
      setInterval(check,60000);
    });
  } catch(error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
