import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './ui';
import './globals.css';
// Odaktaki sayı alanının üstünde fare tekerleği sayfayı kaydırırken değeri değiştirmesin (ekran testi › düzen › tekerlek).
document.addEventListener('wheel', e => { const a = document.activeElement as HTMLInputElement | null; if (a && a.type === 'number' && e.target === a) a.blur(); }, { passive: true });
const root = document.getElementById('root')!;
// Demoda sunucu giriş kartını hazır gönderir (app/giris.tsx). Kart silinip yeniden çizilmez, devralınır: yeniden çizilen
// metin tarayıcı için yeni bir öğedir, ilk açılış (LCP) yine app.js'i bekler gibi ölçülür.
if (root.firstElementChild) {
  root.querySelectorAll('button[disabled]').forEach(b => b.removeAttribute('disabled'));
  hydrateRoot(root, <App />);
} else createRoot(root).render(<App />);
