// Arayüzü derler (esbuild) ve derlerken Türkçe metinleri sözlüğe göre dile bağlı çağrılara çevirir.
// npm run build → public/app.js
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { donustur, toJs } from './donustur.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = path.join(root, 'app/i18n.js');
const dict = new Set(Object.keys(JSON.parse(readFileSync(path.join(root, 'lib/i18n/en.json'), 'utf8'))));

const ceviri = {
  name: 'ceviri',
  setup(b) {
    b.onLoad({ filter: /[\\/](app|lib)[\\/][^\\/]+\.(tsx?|mjs|js)$/ }, (args) => {
      const rel = path.relative(root, args.path);
      if (!/^(app|lib)[\\/][^\\/]+$/.test(rel) || args.path === runtime) return null;
      const src = readFileSync(args.path, 'utf8');
      const js = toJs(src, args.path);
      const out = donustur(js, dict, runtime);
      return { contents: out ?? js, loader: 'jsx', resolveDir: path.dirname(args.path) };
    });
  },
};

// Önceki derlemenin parçaları birikmesin.
rmSync(path.join(root, 'public/parca'), { recursive: true, force: true });
await build({
  entryPoints: { app: path.join(root, 'app/entry.tsx') },
  bundle: true, minify: true, legalComments: 'external', target: 'es2022',
  external: ['/fonts/*'], // yazı tipleri sunucudan /fonts/ adresiyle gelir (server/main.mjs)
  // Bölme: import('xlsx') gibi yalnız gerektiğinde kullanılan kitaplıklar ayrı parçaya (public/parca/) çıkar;
  // açılışta yalnız app.js iner. Excel içe/dışa aktarımında parça ilk kez o an yüklenir.
  outdir: path.join(root, 'public'), format: 'esm', splitting: true, chunkNames: 'parca/[name]-[hash]',
  plugins: [ceviri],
  logLevel: 'info',
});

// Demo giriş kartının hazır HTML'i (app/giris.tsx): aynı bileşen iki dilde bir kez çizilir, sunucu ilk sayfaya koyar.
const gecici = mkdtempSync(path.join(tmpdir(), 'destek-giris-'));
try {
  for (const dil of ['tr', 'en']) {
    const cikti = path.join(gecici, `giris-${dil}.cjs`);
    await build({
      entryPoints: [path.join(root, 'app/giris.tsx')], outfile: cikti,
      bundle: true, platform: 'node', format: 'cjs', target: 'es2022', logLevel: 'warning',
      define: { 'process.env.NODE_ENV': '"production"' },
      banner: { js: `globalThis.__DERLEME_DIL=${JSON.stringify(dil)};` }, plugins: [ceviri],
    });
    writeFileSync(path.join(root, `public/giris-${dil}.html`), createRequire(import.meta.url)(cikti).html);
  }
} finally {
  rmSync(gecici, { recursive: true, force: true });
}
