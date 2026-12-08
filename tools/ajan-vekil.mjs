// Ajan için yerel HTTPS vekil: Destek demo kipinde (DESTEK_BASE_URL https) istek kaynağını denetler; ajan http ile
// girince "Geçersiz istek kaynağı" alır. Bu vekil self-signed sertifikayla https://localhost:<dinle> sunar ve isteği
// X-Forwarded-Proto: https ile uygulamaya iletir (VPS'te Caddy'nin yaptığı iş). Kullanım: node tools/ajan-vekil.mjs 9117 9116
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs';
const [,, dinle, hedef] = process.argv;
https.createServer({key: fs.readFileSync(process.env.VEKIL_ANAHTAR || '/tmp/tls/k.pem'), cert: fs.readFileSync(process.env.VEKIL_SERTIFIKA || '/tmp/tls/c.pem')}, (q, s) => {
  const r = http.request({host: '127.0.0.1', port: hedef, path: q.url, method: q.method,
    headers: {...q.headers, 'x-forwarded-proto': 'https', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-host': q.headers.host}}, y => { s.writeHead(y.statusCode, y.headers); y.pipe(s); });
  r.on('error', () => { s.writeHead(502); s.end(); }); q.pipe(r);
}).listen(Number(dinle), '127.0.0.1');
