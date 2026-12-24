// EM-GZIP türdeşi (24 Aralık 2026): betik ve stil dosyaları düz gidiyordu; kurumun ters vekilinde sıkıştırma kapalıysa
// telefonda ilk açılış saniyelerce uzuyordu. fetch gövdeyi kendiliğinden açar; başlık ve boy node:http ile okunur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { once } from 'node:events';
import { createApplication } from '../server/main.mjs';

const iste = (port, path, headers = {}, method = 'GET') => new Promise((coz, hata) => {
  request({ port, host: '127.0.0.1', path, method, headers }, (r) => {
    const p = [];
    r.on('data', (d) => p.push(d)).on('end', () => coz({ durum: r.statusCode, b: r.headers, govde: Buffer.concat(p) }));
  }).on('error', hata).end();
});

test('Arayüz dosyaları sıkıştırılmış gider, değişmediyse yeniden inmez; açılış yanıtı sıkıştırılmaz', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-statik-'));
  const bos = createServer().listen(0, '127.0.0.1'); await once(bos, 'listening');
  const { port } = bos.address(); await new Promise((r) => bos.close(r));
  const app = createApplication({ port, database: join(dir, 'd.sqlite'), yedek: { acik: false } });
  app.server.listen(port, '127.0.0.1'); await once(app.server, 'listening');
  t.after(async () => { await new Promise((r) => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const TUM = { 'accept-encoding': 'gzip, deflate, br' };

  for (const yol of ['/app.css', '/app.js']) {
    const duz = await iste(port, yol);
    assert.equal(duz.durum, 200, yol);
    assert.equal(duz.b['content-encoding'], undefined, `${yol}: istemeyene düz gider`);
    assert.equal(duz.b.vary, 'Accept-Encoding', `${yol}: ara önbellek sıkıştırılmışı istemeyene vermesin`);
    const gz = await iste(port, yol, { 'accept-encoding': 'gzip' });
    assert.equal(gz.b['content-encoding'], 'gzip', yol);
    assert.deepEqual(gunzipSync(gz.govde), duz.govde);
    const br = await iste(port, yol, TUM);
    assert.equal(br.b['content-encoding'], 'br', yol);
    assert.deepEqual(brotliDecompressSync(br.govde), duz.govde);
    assert.equal(Number(br.b['content-length']), br.govde.length);
    assert.equal(br.b['content-type'], duz.b['content-type']);
    if (yol === '/app.js') assert.ok(br.govde.length < duz.govde.length * 0.45, `${br.govde.length} / ${duz.govde.length}`);

    const ayni = await iste(port, yol, { ...TUM, 'if-none-match': br.b.etag });
    assert.deepEqual([ayni.durum, ayni.govde.length], [304, 0], `${yol}: değişmeyen dosya yeniden inmez`);
    assert.equal(ayni.b.vary, 'Accept-Encoding');
    assert.equal(ayni.b['cache-control'], br.b['cache-control']);
    assert.equal((await iste(port, yol, { ...TUM, 'if-none-match': 'W/"eski"' })).durum, 200);
  }
  assert.equal((await iste(port, '/app.js', { 'accept-encoding': 'gzip;q=0, br;q=0' })).b['content-encoding'], undefined);

  const sayfa = await iste(port, '/', TUM);
  assert.equal((await iste(port, '/', { ...TUM, 'if-none-match': sayfa.b.etag })).durum, 304);
  const api = await iste(port, '/api/startup', TUM);
  assert.equal(api.durum, 200);
  assert.equal(api.b['content-encoding'], undefined, 'API yanıtı sıkıştırılmaz (BREACH)');
  assert.equal(api.b.etag, undefined);
});
