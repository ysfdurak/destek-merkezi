import React from 'react';
import { renderToString } from 'react-dom/server';
import LocalAccess from './local-access';

// Demo giriş kartının hazır HTML'i (derlemede üretilir: ceviri/derle.mjs → public/giris-tr.html, giris-en.html).
// Sunucu bunu ilk kez gelen ziyaretçinin sayfasına koyar; kart app.js inmeden görünür. Kaynak aynı bileşendir, metin iki
// yerde durmaz. GUN: demo süresini sunucu yazar. Düğmeler app.js bağlanana kadar kapalıdır (tıklama boşa gitmesin).
export const GUN = 987;
export const html = renderToString(<LocalAccess onReady={() => {}} initial={{ setup: false, local: false, demo: true, hasDemo: false, ttlHours: GUN * 24 }}/>)
  .replaceAll('<button ', '<button disabled="" ');
