// Hazır (değerleri yerleştirilmiş) bir Türkçe metni sözlükle çevirir: önce birebir, sonra {0} kalıplarıyla, sonra kodda
// değere eklenen parçalarla ('Bilinmeyen sicil: ' + sicil). Parçaya eklenen değer kullanıcının verisidir, çevrilmez.
// Hem sunucu (sayfalar, hata iletileri, demo verisi) hem arayüz (sunucudan gelen iletiler) kullanır.
const cache = new WeakMap();
// Kalıba gelen değer kullanıcının yazdığıdır (kişi, vardiya, gerekçe) ve çevrilmez: "Onaylandı" adlı vardiya "Approved" olmasın.
// Yalnız burada adı geçen yer tutucuya bizim sözümüz gelir: satır hatasının iletisi, parametrenin adı,
// rol adı (yetki geçmişi, userChange; kapsamdaki bölüm adı kullanıcınındır).
const ICERI = { 'Satır {0}: {1}': [1], '{0} {1}–{2} arasında olmalı.': [0],
  'yeni: {0} · kapsam: {1}': [0], '{0} · kapsam: {1}': [0], '{0} (pasif)': [0] };
function patterns(dict) {
  let p = cache.get(dict);
  if (p) return p;
  p = [];
  for (const [k, v] of Object.entries(dict)) {
    if (!/\{\d+\}/.test(k)) continue;
    const parts = k.split(/(\{\d+\})/);
    const order = [];
    const lits = parts.filter((x) => { const m = x.match(/^\{(\d+)\}$/); if (m) order.push(+m[1]); return !m; });
    p.push({ lits, order, v, len: k.length, iceri: ICERI[k] ?? [] });
  }
  // Önce sabit sözle başlayan kalıplar: 'Satır {0}: {1}', içindeki '{0} için …' iletisinden önce denenmezse 'Row 2: Ali' ad sanılır.
  p.sort((a, b) => !a.lits[0] - !b.lits[0] || b.len - a.len);
  cache.set(dict, p);
  return p;
}
// Kalıbın değerleri; uymuyorsa null. Sabit parçalar sondan başa, olabildiğince sağa oturur: açgözlü düzenli ifadeyle aynı
// bölünüş, ama geri izleme yok. Düzenli ifade uzun metinde karesel (iki sabit parçada küpsel) sürüyor, sunucuyu tutuyordu.
function degerler(lits, s) {
  const ilk = lits[0], son = lits.at(-1);
  if (s.length < ilk.length + son.length || !s.startsWith(ilk) || !s.endsWith(son)) return null;
  const vals = [];
  let bitis = s.length - son.length;
  for (let i = lits.length - 2; i > 0; i--) {
    const yer = bitis - lits[i].length < ilk.length ? -1 : s.lastIndexOf(lits[i], bitis - lits[i].length);
    if (yer < ilk.length) return null;
    vals.unshift(s.slice(yer + lits[i].length, bitis));
    bitis = yer;
  }
  vals.unshift(s.slice(ilk.length, bitis));
  return vals;
}
// Kendi iletilerimiz bunların çok altında; daha uzunu kalıba sokulmaz, olduğu gibi kalır.
const EN_UZUN_SATIR = 2000, EN_UZUN_ILETI = 50000;
// Kalıptaki sabit parçaların metinde oturabildiği bütün bölünüşler: "Satır {0}: {1}" için "Satır 2: Bilinmeyen sicil: 55" iki
// türlü bölünür. Ardışık parça sayısı azdır; yine de uzun metinde patlamasın diye sınırlı.
function bolunusler(lits, s, sinir) {
  const out = [], son = lits.at(-1);
  let adim = 0;
  const gez = (i, bas, vals) => {
    if (out.length >= sinir || ++adim > 500) return;
    if (i === lits.length - 1) {
      if (s.length - son.length >= bas && s.endsWith(son)) out.push([...vals, s.slice(bas, s.length - son.length)]);
      return;
    }
    for (let j = s.indexOf(lits[i], bas); j >= 0 && out.length < sinir && adim <= 500; j = s.indexOf(lits[i], j + 1)) {
      gez(i + 1, j + lits[i].length, [...vals, s.slice(bas, j)]);
      if (!lits[i]) break;
    }
  };
  if (s.startsWith(lits[0]) && s.endsWith(son)) gez(1, lits[0].length, []);
  return out;
}
const parcaCache = new WeakMap();
function parcalar(dict) {
  let p = parcaCache.get(dict);
  if (!p) {
    const k = Object.keys(dict).filter((x) => !/\{\d+\}/.test(x)).sort((a, b) => b.length - a.length);
    parcaCache.set(dict, p = { bas: k.filter((x) => /^\S[\s\S]*(: |\()$/.test(x)), son: k.filter((x) => /^[).]/.test(x) && x.length > 2) });
  }
  return p;
}
/** ornek: kalıba gelen her değer de çevrilir; yalnız örnek veride (translateDeep), oradaki adlar da bizimdir. */
export function translateText(dict, s, depth = 0, ornek = false) {
  if (typeof s !== 'string' || !s || s.length > EN_UZUN_ILETI) return s;
  if (Object.prototype.hasOwnProperty.call(dict, s)) return dict[s];
  const { bas, son } = parcalar(dict), b = bas.find((x) => s.startsWith(x));
  // Çok satırlı ileti (ör. toplu girişte satır hataları): satır satır
  if (s.includes('\n') && depth < 2 && !b?.includes('\n')) {
    const lines = s.split('\n');
    if (lines.length > 1) {
      return lines.map((l) => translateText(dict, l, depth + 1, ornek)).join('\n');
    }
  }
  if (s.length > EN_UZUN_SATIR) return s;
  for (const { lits, order, v, iceri } of patterns(dict)) {
    if (b && lits[0].length < b.length) continue;   // 'Sütun bulunamadı: ' parçası 'Sütun {0}' kalıbından belirgindir
    const m = degerler(lits, s);
    if (!m) continue;
    // Metin birden çok yerden bölünebiliyorsa içindeki iletinin en uzununu çevirebilen bölünüş alınır; eşitse ilk eşleşme kalır.
    let vals = m, puan = -1;
    const cevrilir = order.map((no) => ornek || iceri.includes(no));
    for (const aday of depth < 2 && cevrilir.includes(true) ? [vals, ...(order.length > 1 ? bolunusler(lits, s, depth ? 5 : 20) : [])] : []) {
      const cev = aday.map((x, i) => (cevrilir[i] ? translateText(dict, x, depth + 1, ornek) : x)), n = cev.reduce((a, x, i) => a + (x !== aday[i] ? aday[i].length : 0), 0);
      if (n > puan) { puan = n; vals = cev; }
    }
    return fill(v, order.reduce((a, idx, i) => { a[idx] = vals[i]; return a; }, []));
  }
  if (!b) return s;
  const deger = s.slice(b.length), e = son.find((x) => deger.endsWith(x)) ?? (b.endsWith('(') ? deger.match(/\)?\.?$/)[0] : '');
  const veri = deger.slice(0, deger.length - e.length);
  return dict[b] + (veri === 'boş' ? dict[veri] ?? veri : veri) + (dict[e] ?? e);   // 'boş' değer yokluğunu söyleyen kendi sözümüz
}
/** Nesnenin içindeki tüm dizgileri çevirir (örnek veri için). Anahtarlara dokunmaz. */
export function translateDeep(dict, o, skip = new Set()) {
  if (typeof o === 'string') return translateText(dict, o, 0, true);
  if (Array.isArray(o)) return o.map((x) => translateDeep(dict, x, skip));
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, skip.has(k) ? v : translateDeep(dict, v, skip)]));
  return o;
}

// İngilizcede sayı 1 ise ardından gelen çoğul ismi tekile çevirir ("1 tasks" → "1 task").
// Türkçede sayıdan sonra isim tekil kaldığı için kaynakta bu ayrım yoktur; yalnızca İngilizce çıktıda uygulanır.
export const PLURAL = {
  tasks: 'task', records: 'record', rows: 'row', days: 'day', errors: 'error', warnings: 'warning', hours: 'hour',
  levels: 'level', windows: 'window', months: 'month', units: 'unit', departments: 'department', weeks: 'week',
  actions: 'action', 'person-days': 'person-day', people: 'person', supports: 'support', items: 'item',
  comments: 'comment', members: 'member', teams: 'team', users: 'user', minutes: 'minute', files: 'file',
  notifications: 'notification', entries: 'entry', changes: 'change', steps: 'step', reports: 'report',
  projects: 'project', workspaces: 'workspace', checks: 'check', requests: 'request', approvals: 'approval',
  blockers: 'blocker', shifts: 'shift', sites: 'site', locations: 'location', times: 'time', subtasks: 'subtask',
  attachments: 'attachment', employees: 'employee', managers: 'manager', reviews: 'review', updates: 'update', followers: 'follower', templates: 'template', postponements: 'postponement',
};
/** Metnin ilk birkaç kelimesindeki ilk çoğul ismi tekile çevirir. */
export function singularize(text, maxWords = 3) {
  const parts = String(text).split(/(\s+)/);
  let seen = 0;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i] || /^\s+$/.test(parts[i])) continue;
    if (++seen > maxWords) break;
    const m = parts[i].match(/^([A-Za-z-]+)(.*)$/s);
    const s = m && PLURAL[m[1].toLowerCase()];
    if (s && s !== m[1].toLowerCase()) {
      parts[i] = (m[1][0] === m[1][0].toUpperCase() ? s[0].toUpperCase() + s.slice(1) : s) + m[2];
      return parts.join('');
    }
  }
  return text;
}
const isOne = (v) => v !== null && v !== undefined && v !== '' && String(v).trim() === '1';
/** "{0} tasks" biçimini değerlerle doldurur; değeri 1 olan yer tutucudan sonraki çoğul ismi tekile çevirir. */
export function fill(f, vals) {
  const parts = String(f).split(/(\{\d+\})/);
  for (let i = 1; i < parts.length; i += 2) {
    const v = vals[+parts[i].slice(1, -1)];
    if (isOne(v) && i + 1 < parts.length) parts[i + 1] = singularize(parts[i + 1]);
  }
  return parts.map((p) => { const m = p.match(/^\{(\d+)\}$/); return m ? (vals[+m[1]] === undefined ? p : String(vals[+m[1]])) : p; }).join('');
}
