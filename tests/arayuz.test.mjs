// Arayüz kuralları (Aralık 2026 portföy taraması).
// Tablo başlığındaki ekran okuyucu metni (.sr-only, position:absolute) en yakın konumlu ataya göre yerleşir. Kaydırılan
// tablo kapsayıcısı konumlu değilse bu metin kapsayıcıdan taşar ve telefonda bütün sayfa 391 px yana kayar (ortak ajan,
// telefon personası). Koruma: .table-scroll konumlu olmalı.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

test('kaydırılan tablo kapsayıcısı konumlu: .sr-only sayfayı yana kaydırmaz', () => {
  const kural = css.match(/\.table-scroll\{([^}]*)\}/);
  assert.ok(kural, '.table-scroll kuralı yok');
  assert.match(kural[1], /position:\s*relative/);
});
