// Demo verisi ortak evrenle (ysfdurak.com/sablonlar/evren) tutarlı olmalı: örnek kişiler ve
// sorumlular evrende aynı adla, aynı birimde ve aynı depoda bulunur (hata defteri: demo tutarlılığı).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seed } from '../lib/domain.mjs';

const evren = JSON.parse(readFileSync(new URL('../lib/evren/evren.json', import.meta.url), 'utf8'));
const kisi = new Map(evren.kisiler.map(k => [k.ad, k]));
const BIRIM = { TOP: 'Depolama ve Toplama', SEV: 'Sevkiyat', MAL: 'Mal Kabul', STK: 'Tuzla Aktarma' };
const DEPO = { IST: 'GBZ', BUR: 'TZL' };

test('örnek alan evrenin depolarını ve kişilerini kullanır', () => {
  const s = seed('u-admin', 'admin@example.com', new Date('2026-12-18T09:00:00+03:00'));
  for (const l of s.locations) assert.equal(l.name, evren.depolar.find(d => d.kod === DEPO[l.id]).ad, l.id);
  for (const p of s.people) {
    const k = kisi.get(p.name);
    assert.ok(k, p.name + ' evrende yok');
    assert.equal(k.birim, BIRIM[p.deptId], p.name);
    const dept = s.departments.find(d => d.id === p.deptId);
    assert.equal(k.depo, DEPO[dept.locationId], p.name);
  }
  for (const u of s.users.filter(u => u.role === 'manager')) {
    const ad = u.name.split(' · ')[0], k = kisi.get(ad);
    assert.ok(k, ad + ' evrende yok');
    assert.equal(k.depo, DEPO[s.departments.find(d => d.id === u.deptIds[0]).locationId], ad);
  }
});

// İngilizce demo kişi adlarını da çevirir (kullanıcı kararı, 23 Aralık 2026): yeni eklenen kişi sözlükte yoksa burada kırılır.
test('İngilizce örnek alanda kişi adları evrendeki İngilizce karşılığıdır', async () => {
  const { translateState } = await import('../server/i18n.mjs');
  const { sampleHistory } = await import('../lib/domain.mjs');
  const s = seed('u-admin', 'admin@example.com', new Date('2026-12-18T09:00:00+03:00'));
  sampleHistory(s, new Date('2026-12-18T09:00:00+03:00'));
  const en = translateState('en', s), metin = JSON.stringify(en);
  s.people.forEach((p, i) => assert.equal(en.people[i].name, kisi.get(p.name).ad_en));
  assert.deepEqual([...kisi.keys()].filter((ad) => metin.includes(ad)), []);
});
