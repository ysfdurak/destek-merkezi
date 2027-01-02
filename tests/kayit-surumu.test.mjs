// Düzenlenen kaydın sürümü kişinin gördüğü veriden gider (2 Ocak 2027). Ekrandaki akış: tests/yuk/test_kayit_surumu.py (iki gerçek sekme).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { candidates } from '../ceviri/ortak.mjs';
import { toJs } from '../ceviri/donustur.mjs';
import { eskiYanit, formDurumu, gorulenKayit, surumler } from '../lib/kayit-surumu.mjs';

const veri = (rev, days = 7) => ({ settings: { days, rev }, locations: [{ id: 'L', name: 'A', rev }], supports: [{ id: 's', rev }], windows: [{ id: 'w', rev }], requests: [{ id: 'q', rev }], orgUnits: [{ id: 'o' }] });

test('her eylem kendi kaydının sürümünü taşır; yeni kayıt boş gider', () => {
  const s = veri(3);
  assert.deepEqual(surumler(s, 'definition', { kind: 'locations', value: { id: 'L' } }), { 'locations:L': 3 });
  for (const a of ['support', 'decision', 'undoDecision', 'cancel', 'resolve']) assert.deepEqual(surumler(s, a, { id: 's' }), { 'supports:s': 3 }, a);
  assert.deepEqual(surumler(s, 'closeWindow', { id: 'w' }), { 'windows:w': 3 });
  for (const a of ['request', 'closeRequest']) assert.deepEqual(surumler(s, a, { id: 'q' }), { 'requests:q': 3 });
  assert.deepEqual(surumler(s, 'deleteOrgUnit', { id: 'o' }), { 'orgUnits:o': 0 });
  for (const a of ['settings', 'orgLevels']) assert.deepEqual(surumler(s, a, {}), { 'settings:config': 3 });
  for (const [a, p] of [['definition', { kind: 'locations', value: { name: 'yeni' } }], ['support', {}], ['window', {}], ['supportBatch', { items: [] }], ['import', {}]]) assert.deepEqual(surumler(s, a, p), {}, a);
  assert.equal(gorulenKayit(s, 'decision', { id: 's' }).rev, 3);
});

test('sunucunun sürüm istediği eylemlerin hepsi istemcide de var', () => {
  const tablo = f => readFileSync(new URL(f, import.meta.url), 'utf8').match(/\{ ?(support: ?'supports'.*?)\}/)[1].matchAll(/(\w+): ?'(\w+)'/g);
  const sunucu = Object.fromEntries([...tablo('../server/main.mjs')].map(m => [m[1], m[2]])), istemci = Object.fromEntries([...tablo('../lib/kayit-surumu.mjs')].map(m => [m[1], m[2]]));
  const { settings, orgLevels, ...kalan } = sunucu;
  assert.equal(settings, 'settings'); assert.equal(orgLevels, 'settings');
  assert.deepEqual(istemci, kalan);
});

test('sayfa içi form: yazılan ve ilk görülen sürüm yenilemede durur; dokunulmamış ya da kaydedilmiş form yenilenir', () => {
  const oku = s => s.settings.days, g = { state: veri(1) };
  assert.equal(formDurumu(g, 7, veri(2, 5), oku), 'yenile');
  assert.equal(g.state.settings.rev, 2);
  assert.equal(formDurumu(g, '9', veri(3, 6), oku), 'kalsin');
  assert.equal(g.state.settings.rev, 2, 'ötekinin kaydı görülmedi: sürüm ilerlemez');
  g.kaydedildi = true;
  assert.equal(formDurumu(g, '9', veri(4, 9), oku), 'yenile');
  assert.equal(formDurumu(g, 9, veri(5, 8), oku), 'yenile', 'kayıttan sonra form yeniden izler');
});

test('kayıt sırasında yolda olan eski yenileme yok sayılır; yedekten dönen küçük sürüm olağan yenilemede alınır', () => {
  const v = (revision, id = 'u') => ({ revision, actor: { id } });
  assert.equal(eskiYanit(v(5), v(4), true), true);
  assert.equal(eskiYanit(v(5), v(5), true), false);
  assert.equal(eskiYanit(v(5), v(4), false), false);
  assert.equal(eskiYanit(v(5), v(4, 'baska'), true), false);
  assert.equal(eskiYanit(null, v(4), true), false);
});

test('çakışma uyarıları İngilizcede de çevrilir', () => {
  const EN = JSON.parse(readFileSync(new URL('../lib/i18n/en.json', import.meta.url), 'utf8')), ui = readFileSync(new URL('../app/ui.tsx', import.meta.url), 'utf8');
  const uyari = candidates(toJs(ui, 'ui.tsx')).map(x => x.key).filter(k => /Yazdıkların duruyor|Pencere yenilendi|Liste yenilendi/.test(k));
  assert.equal(uyari.length, 4);
  for (const k of uyari) assert.ok(EN[k], `sözlükte bu hâliyle yok: ${JSON.stringify(k)}`);
});
