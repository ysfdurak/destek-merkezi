// Yük testi senaryosu (tools/yuk-testi/senaryo.js) çift kayıt göndermez (Aralık 2026).
// Bulunan: gece yük testinde her gece 25-31 "kaydet 400" hatası. Senaryo destek kaydının kişisini ve gününü rastgele
// seçiyor, demo alanındaki kayıtla çakışınca sunucu doğru olarak "zaten girilmiş" diyordu; uygulama hatası değildi
// ama hata bütçesini yiyor, gerçek hatayı gizleyebiliyordu. Senaryo artık formdaki şef gibi boş kişi/gün seçer.
// Bu test, senaryonun seçtiği her kaydı uygulamanın kendi kuralıyla (applyAction) açar: hiçbiri reddedilmemeli.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyAction, seed } from '../lib/domain.mjs';

async function senaryo() {
  // k6 modülleri Node'da yok: içe aktarma satırları boş taklitlerle değiştirilip dosya geçici klasörden yüklenir
  const kaynak = readFileSync(new URL('../tools/yuk-testi/senaryo.js', import.meta.url), 'utf8')
    .replace(/^import .* from 'k6.*';$/gm, '')
    .replace(/^/, "const http = {}; const sleep = () => {}; const check = () => {}; class Counter { add() {} }\n");
  globalThis.__ENV = {};
  const yol = join(mkdtempSync(join(tmpdir(), 'destek-senaryo-')), 'senaryo.mjs');
  writeFileSync(yol, kaynak);
  return import(pathToFileURL(yol));
}

test('senaryonun seçtiği her destek kaydı uygulamanın çift giriş kuralından geçer; boş yer kalmayınca kayıt açılmaz', async () => {
  const { bosSecim } = await senaryo();
  const simdi = new Date();
  const s = seed('owner', 'o@example.com', simdi);
  const top = s.users.find((x) => x.id === 'u-top');
  let acilan = 0;
  for (let i = 0; i < 20; i++) {
    const secim = bosSecim(s, () => 0.5);
    if (!secim) break;
    assert.doesNotThrow(() => applyAction(s, top, 'support', {
      fromDept: 'TOP', toDept: 'SEV', personIds: [secim.kisi], date: secim.tarih, shiftId: 'A',
      hours: { [secim.kisi]: 4 }, realized: false, note: 'yük testi',
    }, new Date(+simdi + i * 1000)), `seçilen ${secim.kisi} ${secim.tarih} reddedildi`);
    acilan++;
  }
  assert.ok(acilan > 0, 'en az bir kayıt açılmalı');
  assert.equal(bosSecim(s), null, 'boş kişi/gün kalmayınca senaryo kayıt açmaz');
});

test('iptal ya da ret edilmiş kayıt ve başka vardiya yeri doldurmaz', async () => {
  const { bosSecim } = await senaryo();
  const yarin = bosSecim({ supports: [] }, () => 0).tarih;
  const kayit = (x) => ({ personIds: ['p1'], start: `${yarin}T08:00`, toDept: 'SEV', shiftId: 'A', status: 'approved', ...x });
  const tumu = (st) => { const r = []; for (let i = 0; i < 10; i++) { const x = bosSecim(st, () => i / 10); if (x) r.push(`${x.kisi}|${x.tarih}`); } return r; };
  assert.ok(!tumu({ supports: [kayit()] }).includes(`p1|${yarin}`), 'onaylı kayıt yeri doldurur');
  assert.ok(!tumu({ supports: [kayit({ shiftId: null })] }).includes(`p1|${yarin}`), 'vardiyasız kayıt her vardiyayı doldurur');
  for (const x of [{ status: 'rejected' }, { status: 'cancelled' }, { shiftId: 'B' }, { toDept: 'MAL' }]) {
    assert.ok(tumu({ supports: [kayit(x)] }).includes(`p1|${yarin}`), `${JSON.stringify(x)} yeri doldurmamalı`);
  }
});
