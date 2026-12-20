// Giriş yolunda oturum tablosu (Kalkan gece yük testi, 19-20 Aralık 2026). Kalkan'da kurum kipinde p95 600 ms'ye çıktı:
// her girişte süresi geçmiş oturum silme dizinsiz tam tarama yapıyordu ve silme ile yeni oturum ayrı yazmalardı (ayrı diske
// eşitleme). Destek Merkezi'nde newSession aynı kalıptaydı. Bu test eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server/main.mjs';
import { openStore } from '../server/store.mjs';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return port;
}

test('giriş oturum tablosunu taramaz; süresi geçmiş oturum silme ve yeni oturum tek işlemde', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-oturum-'));
  const port = await freePort();
  const app = createApplication({ port, database: join(dir, 'app.sqlite'), yedek: { acik: false } }, { send: { mode: 'off', send: async () => {} } });
  app.server.listen(port, '127.0.0.1');
  await once(app.server, 'listening');
  t.after(async () => { await new Promise(r => app.server.close(r)); app.store.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const kok = app.baseUrl.origin;
  const post = (yol, govde) => fetch(kok + yol, { method: 'POST', headers: { origin: kok, 'content-type': 'application/json' }, body: JSON.stringify(govde) });
  assert.equal((await post('/api/setup', { name: 'Yönetici', email: 'admin@example.com', password: 'Ilk-Parola-123456', demo: false })).status, 201);

  const { db } = app.store;
  const sahip = db.prepare('SELECT user_id FROM accounts').get().user_id;
  const an = Date.now();
  db.exec('BEGIN');
  const ekle = db.prepare('INSERT INTO sessions VALUES (?,?,?)');
  for (let i = 0; i < 5000; i++) ekle.run(`eski-${i}`, sahip, an + (i % 2 ? 1 : -1) * 3_600_000);
  db.exec('COMMIT');

  // sessions tablosuna giden her yazmayı ve o anda işlem içinde olup olmadığını kaydet
  const yazmalar = [];
  const eskiPrepare = db.prepare.bind(db);
  db.prepare = sql => {
    const st = eskiPrepare(sql);
    if (!/^\s*(INSERT|UPDATE|DELETE)\b[^;]*\bsessions\b/i.test(sql)) return st;
    return { run: (...p) => { yazmalar.push({ sql, islemde: db.isTransaction }); return st.run(...p); } };
  };
  let islem = 0;
  const eskiIslem = app.store.transaction;
  app.store.transaction = (...a) => { islem++; return eskiIslem(...a); };
  t.after(() => { db.prepare = eskiPrepare; });

  assert.equal((await post('/api/login', { email: 'admin@example.com', password: 'Ilk-Parola-123456' })).status, 200);
  assert.equal(yazmalar.length, 2, 'silme + yeni oturum');
  assert.ok(yazmalar.every(y => y.islemde) && islem === 1, `giriş yazmaları tek işlemde olmalı: ${JSON.stringify(yazmalar)}, işlem: ${islem}`);
  assert.equal(eskiPrepare('SELECT count(*) n FROM sessions WHERE expires<=?').get(an).n, 0, 'süresi geçmiş oturumlar silindi');
  const plan = eskiPrepare('EXPLAIN QUERY PLAN DELETE FROM sessions WHERE expires<=?').all(an).map(r => r.detail);
  assert.ok(!plan.some(d => /^SCAN sessions/.test(d)), `oturum silme tam tarama: ${plan.join(' | ')}`);
});

test('dizinsiz eski veritabanı açılınca sessions_expires kurulur', () => {
  const dir = mkdtempSync(join(tmpdir(), 'destek-oturum-eski-'));
  try {
    const yol = join(dir, 'app.sqlite');
    let s = openStore(yol);
    s.db.exec('DROP INDEX sessions_expires');   // önceki sürümün dosyası
    s.db.close();
    s = openStore(yol);
    assert.ok(s.db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='sessions_expires'").get());
    s.db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
