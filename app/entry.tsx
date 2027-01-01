import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './ui';
import { sayiAlaniKoru } from '../lib/ortak-arayuz.mjs';
import { agKoru } from '../lib/ag.mjs';
import './globals.css';
window.fetch = agKoru(window.fetch.bind(window));
// Odaktaki sayı alanının üstünde fare tekerleği sayfayı kaydırırken değeri değiştirmesin (ekran testi › düzen › tekerlek).
sayiAlaniKoru();
const root = document.getElementById('root')!;
// Demoda sunucu giriş kartını hazır gönderir (app/giris.tsx). Kart silinip yeniden çizilmez, devralınır: yeniden çizilen
// metin tarayıcı için yeni bir öğedir, ilk açılış (LCP) yine app.js'i bekler gibi ölçülür.
if (root.firstElementChild) {
  root.querySelectorAll('button[disabled]').forEach(b => b.removeAttribute('disabled'));
  hydrateRoot(root, <App />);
} else createRoot(root).render(<App />);
