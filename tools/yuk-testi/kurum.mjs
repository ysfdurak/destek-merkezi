// Kurum yük testi (DST-06): herkes AYNI alanda çalışır. senaryo.js (k6) her sanal kullanıcıya ayrı bir demo alanı açar; aynı veriye
// birlikte yazan insanları hiç denemez, bu yüzden "10 kişiden 8'i kaydedemedi" (DST-01) yeşil testte görünmüyordu.
//
//   node tools/yuk-testi/kurum.mjs                      50 bölüm yetkilisi, 12.000 kayıt, 10 dakika (vardiya sonu)
//   KISI=50 KAYIT=12000 SURE=20 node tools/yuk-testi/kurum.mjs     aynı iş 20 saniyeye sıkışır (CI)
//
// Canlıya yük bindirmez: hedef adres almaz, geçici klasörde kendi sunucusunu açar ve bitince siler.
//
// Bir yetkilinin işi: giriş → genel bakış → kendi bölümünden 3 destek girer → kendisine gelen bekleyen kaydı onaylar, bir onayı
// yanlış verip geri alır → arada ekran kendini yeniler. Kimse başkasının kaydını düzenlemez; bu yüzden tek bir ret bile hatadır.
import { randomBytes, scryptSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as bekle } from 'node:timers/promises';
import { openStore } from '../../server/store.mjs';
import { addDays, seed, shiftTimes, today } from '../../lib/domain.mjs';

const KISI = Number(process.env.KISI || 50), KAYIT = Number(process.env.KAYIT || 12000), SURE = Number(process.env.SURE || 600) * 1000;
const SINIR = { durum: Number(process.env.SINIR_DURUM || 1000), kaydet: Number(process.env.SINIR_KAYDET || 1500) }; // %95, ms
const PAROLA = 'yuk-testi-parolasi', GIRIS_SAYISI = 3, BOLUM_KISI = 30;
const kok = resolve(import.meta.dirname, '../..'), klasor = mkdtempSync(join(tmpdir(), 'destek-kurum-yuk-'));
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const adres = `http://127.0.0.1:${port}`, dosya = join(klasor, 'kurum.sqlite');

// ---------- Bir yıllık kurum verisi ----------
function veri() {
  const s = seed('yonetici', 'yonetici@yuk.test'), gun = today();
  for (const k of ['locations', 'departments', 'people', 'supports', 'attendance', 'volumes', 'windows', 'notifications', 'events', 'orgUnits', 'requests']) s[k] = [];
  s.isDemo = false;
  s.users = s.users.slice(0, 1);
  s.locations.push({ id: 'DEP', name: 'Ana Depo', code: 'DEP' });
  const vardiya = s.shifts[0];
  for (let b = 0; b < KISI; b++) {
    const id = 'B' + String(b).padStart(3, '0');
    s.departments.push({ id, name: 'Bölüm ' + b, code: id, locationId: 'DEP', active: true });
    s.users.push({ id: 'u' + b, name: 'Yetkili ' + b, email: `u${b}@yuk.test`, role: 'manager', deptIds: [id], active: true });
    for (let k = 0; k < BOLUM_KISI; k++) s.people.push({ id: `${id}-${k}`, name: `Personel ${b}-${k}`, code: `${b * 100 + k}`, deptId: id, active: true });
  }
  for (let i = 0; i < KAYIT; i++) {
    const b = i % KISI, geri = 2 + Math.floor(i / KISI) % 360, from = s.departments[b].id, to = s.departments[(b + 1 + (i % (KISI - 1))) % KISI].id;
    const tarih = addDays(gun, -geri), kisi = `${from}-${(i * 7 + geri) % BOLUM_KISI}`, bekler = geri <= 3, an = new Date(Date.parse(tarih + 'T15:00:00Z') + i).toISOString();
    s.supports.push({
      id: 's' + i, code: 'DST-' + String(i + 1).padStart(5, '0'), fromDept: from, toDept: to, personIds: [kisi], ...shiftTimes(vardiya, tarih), shiftId: vardiya.id, hours: { [kisi]: 4 },
      realized: true, note: 'Yoğunluk', status: bekler ? 'pending' : 'approved', source: bekler ? null : 'manual', reason: '', submittedAt: bekler ? new Date().toISOString() : an, submittedBy: 'u' + b,
      createdAt: an, createdBy: 'u' + b, decidedAt: bekler ? null : an, decidedBy: null, issueResolved: false, issueHistory: [], history: []
    });
    s.events.push({ id: 'e' + i, time: an, user: 'Yetkili ' + b, userId: 'u' + b, action: 'Destek onaya gönderildi', detail: 'DST-' + (i + 1) });
  }
  for (const p of s.people) for (let g = 1; g <= 20; g++) { const date = addDays(gun, -g); s.attendance.push({ id: p.id + ':' + date, personId: p.id, date, status: 'present', hours: 7.5, shiftId: vardiya.id }); }
  return { s, vardiya: vardiya.id };
}
const { s: ilkDurum, vardiya } = veri();
const depo = openStore(dosya), tuz = randomBytes(16).toString('hex'), ozet = tuz + ':' + scryptSync(PAROLA, tuz, 64).toString('hex');
depo.initialize('yonetici', ilkDurum, ozet);
depo.transaction(() => { for (const u of ilkDurum.users.slice(1)) depo.db.prepare('INSERT INTO accounts VALUES (?,?)').run(u.id, ozet); });
depo.db.close();
console.log(`Kurum: ${KISI} bölüm, ${ilkDurum.people.length} kişi, ${KAYIT} destek, ${ilkDurum.attendance.length} puantaj · ${SURE / 1000} sn`);

// ---------- Sunucu ayrı süreçte: istemcinin işi ölçümü bozmasın ----------
writeFileSync(join(klasor, 'ayar.json'), JSON.stringify({ profil: 'orta', host: '127.0.0.1', port, baseUrl: adres, database: dosya, yedek: { acik: false }, mail: { mode: 'off' } }));
const sunucu = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/main.mjs'], { cwd: kok, env: { ...process.env, DESTEK_BASE_URL: '', DEMO_MODE: '', DESTEK_CONFIG: join(klasor, 'ayar.json') }, stdio: ['ignore', 'ignore', 'inherit'] });
const olcum = { giris: [], durum: [], yenile: [], kaydet: [] }, hatalar = [];
let kaydedilen = 0, onaylanan = 0;

async function istek(tur, yol, { cookie, govde, baslik = {} } = {}) {
  const t = performance.now();
  let durum = 0, v = null, y = null;
  try {
    y = await fetch(adres + yol, { method: govde ? 'POST' : 'GET', headers: { origin: adres, ...(cookie ? { cookie } : {}), ...(govde ? { 'content-type': 'application/json' } : {}), ...baslik }, body: govde && JSON.stringify(govde), signal: AbortSignal.timeout(30000) });
    durum = y.status;
    v = await y.json();
  } catch (e) { v = { error: e.message }; }
  olcum[tur].push(performance.now() - t);
  if (durum !== 200) hatalar.push(`${tur} ${durum}: ${v?.error}`);
  return { ok: durum === 200, v, cookie: y?.headers.getSetCookie?.()[0]?.split(';')[0] };
}

async function yetkili(b) {
  const bolum = 'B' + String(b).padStart(3, '0'), dilim = SURE / (GIRIS_SAYISI + 2);
  await bekle(Math.random() * dilim * 0.5);
  const g = await istek('giris', '/api/login', { govde: { email: `u${b}@yuk.test`, password: PAROLA } });
  if (!g.ok) return;
  const cookie = g.cookie;
  let { v } = await istek('durum', '/api/state', { cookie });
  const yaz = async (action, payload, kayitlar = {}) => { const r = await istek('kaydet', '/api/state', { cookie, govde: { action, payload, kayitlar } }); if (r.ok) v = r.v; return r.ok; };
  for (let i = 0; i < GIRIS_SAYISI; i++) {
    await bekle(Math.random() * dilim); // formu doldurur
    const kisi = `${bolum}-${i}`, hedef = 'B' + String((b + 7 + i) % KISI).padStart(3, '0');
    if (await yaz('support', { fromDept: bolum, toDept: hedef, personIds: [kisi], date: addDays(today(), 1 + i), shiftId: vardiya, hours: { [kisi]: 3 }, breakMinutes: 0, realized: false, note: 'Vardiya sonu' })) kaydedilen++;
    const y = await istek('yenile', '/api/state', { cookie, baslik: v?.bilinen ? { 'x-bilinen': v.bilinen } : {} }); // dakikalık yenileme
    if (y.ok && !y.v.ayni) v = y.v;
  }
  const bekleyen = v?.state?.supports.filter(r => r.status === 'pending' && r.toDept === bolum).slice(0, 2) ?? [];
  for (const [i, r] of bekleyen.entries()) {
    await bekle(Math.random() * dilim * 0.4);
    const surum = () => ({ ['supports:' + r.id]: v.state.supports.find(x => x.id === r.id).rev ?? 0 });
    if (!await yaz('decision', { id: r.id, status: 'approved' }, surum())) continue;
    if (i === 0 && !(await yaz('undoDecision', { id: r.id }, surum()) && await yaz('decision', { id: r.id, status: 'approved' }, surum()))) continue;
    onaylanan++;
  }
}

const yuzde95 = l => { const a = [...l].sort((x, y) => x - y); return a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * 0.95))]) : 0; };
let kod = 1;
try {
  let hazir = false;
  for (let i = 0; i < 100 && !hazir; i++) { hazir = await fetch(adres + '/healthz').then(r => r.ok, () => false); if (!hazir) await bekle(200); }
  if (!hazir) throw new Error('Sunucu açılmadı.');
  await Promise.all(Array.from({ length: KISI }, (_, b) => yetkili(b)));
  for (const [ad, l] of Object.entries(olcum)) console.log(`${ad.padEnd(8)} ${String(l.length).padStart(5)} istek · %95 ${yuzde95(l)} ms · en uzun ${Math.round(Math.max(0, ...l))} ms`);
  // Ekranda "kaydedildi" görünen her kayıt veritabanında olmalı
  const son = openStore(dosya, { onbellek: false }), yeni = son.read(true).state.supports.length - KAYIT;
  son.db.close();
  const sorun = [];
  if (hatalar.length) sorun.push(`${hatalar.length} kez kullanıcı hata gördü: ${[...new Set(hatalar)].slice(0, 5).join(' | ')}`);
  if (kaydedilen !== KISI * GIRIS_SAYISI || yeni !== kaydedilen) sorun.push(`beklenen ${KISI * GIRIS_SAYISI} kayıt, "kaydedildi" denen ${kaydedilen}, veritabanında ${yeni}`);
  if (!onaylanan) sorun.push('hiç onay denenmedi');
  if (yuzde95([...olcum.durum, ...olcum.yenile]) > SINIR.durum) sorun.push(`ekran açma ve yenileme %95 sınırı aştı (${SINIR.durum} ms)`);
  if (yuzde95(olcum.kaydet) > SINIR.kaydet) sorun.push(`kaydetme %95 sınırı aştı (${SINIR.kaydet} ms)`);
  console.log(`${kaydedilen} kayıt, ${onaylanan} onay (yarısı bir kez geri alındı)`);
  console.log(sorun.length ? 'KIRMIZI\n- ' + sorun.join('\n- ') : 'YEŞİL: kimse hata görmedi, bütün kayıtlar yerinde');
  kod = sorun.length ? 1 : 0;
} finally {
  if (sunucu.exitCode === null) { sunucu.kill(); await new Promise(r => sunucu.once('exit', r)); }
  rmSync(klasor, { recursive: true, force: true });
}
process.exit(kod);
