// Yalnız test ve yük testi kabında: kurum kipinin veritabanını örnek organizasyonla doldurur, her role giriş hesabı verir.
// Kurum kipi PR testinde (ci.yml, ysfdurak.com#887 karar 8) senaryo bu hesaplarla e-posta + parola girer; veri boş kalırsa
// onay, uyumsuzluk ve rapor ekranları boş durumla açılır, ekranların asıl yolu denenmezdi.
//   YUK_KURUM_TOHUM=1 YUK_KURUM_PAROLA='…' DESTEK_CONFIG=tests/yuk/kurum.json node tools/yuk-kurum-tohum.mjs
// Hesaplar (tests/yuk/senaryo.py KURUM_EPOSTA ile aynı): yuk-yonetici@firma.test (sistem yöneticisi), yuk-toplama@,
// yuk-sevkiyat@, yuk-malkabul@, yuk-stok@ (bölüm yetkilileri), yuk-izleyici@firma.test (rapor izleyicisi).
// Güvenlik: YUK_KURUM_TOHUM=1 olmadan çalışmaz, demo açık ayarla çalışmaz, kurulmuş bir çalışma alanına dokunmaz.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/store.mjs';
import { passwordHash } from '../server/main.mjs';
import { seed } from '../lib/domain.mjs';

const KOK = fileURLToPath(new URL('../', import.meta.url));
const parola = process.env.YUK_KURUM_PAROLA || '';
if (process.env.YUK_KURUM_TOHUM !== '1' || parola.length < 12 || !process.env.DESTEK_CONFIG) {
  console.error('Yalnız test kabında: YUK_KURUM_TOHUM=1, DESTEK_CONFIG ve en az 12 karakterlik YUK_KURUM_PAROLA gerekli.');
  process.exit(1);
}
const ayar = JSON.parse(readFileSync(resolve(KOK, process.env.DESTEK_CONFIG), 'utf8'));
if (ayar.demo?.acik === true || !ayar.database || ayar.database === ':memory:') {
  console.error('Ayar kurum kipinde değil (demo açık ya da veritabanı dosyası yok): dokunulmadı.');
  process.exit(1);
}
const dosya = resolve(KOK, ayar.database);
mkdirSync(dirname(dosya), { recursive: true });
const depo = openStore(dosya);
if (depo.read()) {
  console.error('Bu veritabanında çalışma alanı var: dokunulmadı.');
  process.exit(1);
}
const EPOSTA = { 'u-top': 'yuk-toplama@firma.test', 'u-sev': 'yuk-sevkiyat@firma.test', 'u-mal': 'yuk-malkabul@firma.test', 'u-stk': 'yuk-stok@firma.test', 'u-read': 'yuk-izleyici@firma.test' };
const durum = seed('yuk-yonetici', 'yuk-yonetici@firma.test');
durum.isDemo = false;
durum.users[0].name = 'Yük Yönetici';
for (const u of durum.users) if (EPOSTA[u.id]) u.email = EPOSTA[u.id];
const ozet = passwordHash(parola);
depo.initialize('yuk-yonetici', durum, ozet);
depo.transaction(() => { for (const u of durum.users.slice(1)) depo.db.prepare('INSERT INTO accounts VALUES (?,?)').run(u.id, ozet); });
depo.db.close();
console.log(`Kurum kipi test verisi hazır: ${durum.users.length} hesap, ${durum.departments.length} bölüm, ${durum.supports.length} destek kaydı.`);
