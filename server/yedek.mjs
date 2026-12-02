// Yedek aracı (kurum kurulumu). Sunucu her gece kendisi yedek alır (server/backup.mjs); bu araç elle yedek,
// doğrulama ve geri yükleme içindir.
//   node server/yedek.mjs al [klasör]          → çalışırken tutarlı kopya (varsayılan: $DATA_DIR/backups)
//   node server/yedek.mjs dogrula <dosya>       → bütünlük denetimi + çalışma alanı kaydı var mı
//   node server/yedek.mjs geri <dosya>          → SUNUCU DURMUŞKEN: mevcut veriyi kenara alır, yedeği yerine koyar
// Docker'da: docker exec destek node server/yedek.mjs al
//            docker compose stop destek && docker compose run --rm destek node server/yedek.mjs geri /data/backups/<dosya>
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';

const VERI = resolve(process.env.DATA_DIR ?? '/data');
const ANA = join(VERI, 'destek.sqlite');
const [islem, hedef] = process.argv.slice(2);
const zaman = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

export function dogrula(dosya) {
  if (!existsSync(dosya)) throw new Error(`Dosya yok: ${dosya}`);
  const db = new DatabaseSync(dosya, { readOnly: true });
  try {
    const sonuc = db.prepare('PRAGMA integrity_check').get();
    if (Object.values(sonuc)[0] !== 'ok') throw new Error('Bütünlük denetimi geçmedi: ' + JSON.stringify(sonuc));
    const meta = db.prepare("SELECT revision FROM meta WHERE id='main'").get();
    if (!meta) throw new Error('Dosyada kurulu bir çalışma alanı yok.');
    const say = t => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    return { revizyon: meta.revision, kullanici: say('users'), personel: say('people'), destek: say('supports'), boyut: statSync(dosya).size };
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (islem === 'al') {
      const klasor = resolve(hedef ?? join(VERI, 'backups'));
      mkdirSync(klasor, { recursive: true });
      const dosya = join(klasor, `destek-elle-${zaman()}.sqlite`);
      const store = openStore(ANA);
      store.backup(dosya);
      store.db.close();
      const d = dogrula(dosya);
      console.log(`Yedek alındı: ${dosya} (${d.destek} destek kaydı, ${d.personel} personel, ${d.kullanici} kullanıcı)`);
    } else if (islem === 'dogrula' && hedef) {
      const d = dogrula(resolve(hedef));
      console.log(`Yedek sağlam: ${d.destek} destek kaydı, ${d.personel} personel, ${d.kullanici} kullanıcı, revizyon ${d.revizyon}, ${d.boyut} bayt`);
    } else if (islem === 'geri' && hedef) {
      const kaynak = resolve(hedef);
      dogrula(kaynak);
      if (existsSync(ANA)) {
        const kenar = `${ANA}.onceki-${zaman()}`;
        renameSync(ANA, kenar);
        console.log(`Mevcut veri kenara alındı: ${kenar}`);
      }
      for (const ek of ['-wal', '-shm']) rmSync(ANA + ek, { force: true });
      copyFileSync(kaynak, ANA);
      console.log(`Geri yüklendi: ${kaynak} → ${ANA}. Sunucuyu başlatın.`);
    } else {
      console.error('Kullanım: node server/yedek.mjs al [klasör] | dogrula <dosya> | geri <dosya>');
      process.exitCode = 64;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
