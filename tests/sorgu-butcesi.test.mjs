// Sorgu bütçesi: durum okuma ve kaydetmenin (GET/POST /api/state; yük senaryosunun her ekranı bunlarla açılır ve kaydeder) SQL
// sayısı veriden bağımsızdır ve tests/sorgu-butcesi.json'daki bütçeyi aşmaz. Şablon: ysfdurak.com/sablonlar/sorgu-butcesi.
//
// Neden (25 Aralık 2026): Zimmet'te satır başına sorgu PR testlerinden geçip gece 1000 kullanıcıda p95'i 11 → 433 ms yaptı.
// Sorgu sayısı gürültüsüzdür ve PR'da sayılabilir. Durum her istekte tablo başına bir sorguyla okunur (satır sayısıyla
// büyüyen iş ayrıştırmadır, sorgu değil); burada sayılan, satır başına atılan ek sorgulardır. İki çalışma alanı: 12 kişi,
// 200 gün, 70 destek ve 60 kişi, 500 gün, 700 destek. Demo alanı önbelleksizdir (her istek okur), kurum önbellekli.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as D from '../lib/domain.mjs';
import { openStore } from '../server/store.mjs';
import { sorguSayaci, nodeSqliteSay, butceDenetle, butceOku } from './sorgu-butcesi.mjs';

const bugun = D.today(), once = (n) => D.addDays(bugun, -n);

/** tests/buyuk-puantaj.test.mjs ile aynı üretim: kişi × gün puantaj ve geçmişe yayılmış destek kayıtları. */
function durum(KISI, GUN, DESTEK) {
  let t = 11; const rnd = () => (t = (t * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const s = D.seed('u1', 'a@b.c'), ilk = [...s.people];
  for (let i = ilk.length; i < KISI; i++) s.people.push({ ...ilk[i % ilk.length], id: 'k' + i, code: String(90000 + i), name: 'Kişi ' + i });
  s.attendance = [];
  for (let g = GUN; g >= 1; g--) for (const p of s.people) {
    if (rnd() < 0.03) continue;
    const yok = rnd() < 0.08, d = once(g);
    s.attendance.push({ id: p.id + ':' + d, personId: p.id, date: d, status: yok ? 'absent' : 'present', label: yok ? 'Raporlu' : 'Geldi', start: yok ? null : d + 'T07:30',
      end: yok ? null : d + 'T16:30', hours: yok ? null : 7.5, importedAt: '2026-01-01T00:00:00Z', shiftId: 'A' });
  }
  const ornek = s.supports.find((r) => r.status === 'approved') ?? s.supports[0];
  for (let i = 0; i < DESTEK; i++) {
    const p = s.people[Math.floor(rnd() * s.people.length)], d = once(1 + Math.floor(rnd() * GUN));
    s.supports.push({ ...ornek, id: 'z' + i, code: 'DST-' + (5000 + i), fromDept: p.deptId, personIds: [p.id], start: d + 'T07:30', end: d + 'T16:30', shiftId: 'A', breakMinutes: 60, realized: true,
      status: ['approved', 'approved', 'pending', 'rejected'][i % 4], hours: { [p.id]: 7.5 }, createdAt: d + 'T18:00:00.000Z', submittedAt: d + 'T18:00:00.000Z', issueResolved: false });
  }
  return s;
}

function kur(buyuk) {
  const dosya = join(mkdtempSync(join(tmpdir(), 'destek-sorgu-')), 'a.sqlite');
  openStore(dosya).initialize('u1', buyuk ? durum(60, 500, 700) : durum(12, 200, 70), 'x');
  return { demo: openStore(dosya, { onbellek: false }), kurum: openStore(dosya) };
}

const UCLAR = {
  // Demo alanı (önbelleksiz): her GET /api/state durumu baştan okur
  'GET /api/state (demo)': (o) => o.demo.read(),
  // Kurum: ilk okuma veritabanından, sonraki aynı sürümde bellekten
  'GET /api/state (kurum, ilk)': (o) => o.kurum.read(),
  'GET /api/state (kurum, önbellekte)': (o) => o.kurum.read(),
  // POST /api/state: okur, değişen satırı yazar (destek notu düzeltmesi)
  'POST /api/state': (o) => o.demo.update((d) => { d.state.supports[0].note = 'Not düzeltildi ' + d.meta.revision; }),
  // "Tümünü getir": bütün puantaj
  'GET /api/state?tum=1': (o) => o.demo.read(true),
};

test('durum okuma ve kaydetme: sorgu sayısı veriyle büyümez ve bütçede kalır', async (t) => {
  const sayac = sorguSayaci();
  await nodeSqliteSay(sayac);
  t.after(() => sayac.kaldir());
  const { olcum, hatalar } = await butceDenetle({ sayac, uclar: UCLAR, butce: butceOku(new URL('./sorgu-butcesi.json', import.meta.url)), kur });
  assert.equal(olcum.length, 5);
  assert.deepEqual(hatalar, []);
});
