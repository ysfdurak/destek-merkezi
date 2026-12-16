// Excel/CSV satırlarını sunucunun beklediği biçime çevirir. Tarayıcıda çalışır, testlerde Node ile denenir.
import { asDate } from './excel.mjs';
// Dosya { raw:true } ile okunur: tarih ve saat hücreleri Excel seri sayısı olarak gelir, metinler metin olarak.

export const SUPPORT_FIELDS = [
  { key: 'date', label: 'Tarih', required: true, aliases: ['tarih', 'gün', 'gun', 'date'] },
  { key: 'code', label: 'Sicil', required: true, aliases: ['sicil', 'sicil no', 'sicilno', 'personel no', 'code', 'staff id'] },
  { key: 'shift', label: 'Vardiya', required: true, aliases: ['vardiya', 'vardiya kodu', 'shift'] },
  { key: 'hours', label: 'Saat', aliases: ['saat', 'destek ', 'kaç saat', 'süre', 'net süre', 'hours'] },
  // Eski şablonun sütunları: Saat boşsa süre bunlardan hesaplanır.
  { key: 'start', label: 'Başlangıç', aliases: ['başlangıç', 'baslangic', 'başlangıç saati', 'giriş', 'start'] },
  { key: 'end', label: 'Bitiş', aliases: ['bitiş', 'bitis', 'bitiş saati', 'çıkış', 'end'] },
  { key: 'break', label: 'Mola (dk)', aliases: ['mola', 'mola (dk)', 'mola dk', 'break'] }
];

export const FIELDS = {
  attendance: [
    { key: 'code', label: 'Sicil', required: true, aliases: ['sicil', 'sicil no', 'sicilno', 'personel no', 'personel kodu', 'code', 'staff id'] },
    { key: 'date', label: 'Tarih', required: true, aliases: ['tarih', 'gün', 'gun', 'date', 'çalışma tarihi'] },
    { key: 'status', label: 'Durum / puantaj kodu', required: true, aliases: ['durum', 'puantaj kodu', 'puantaj', 'devam', 'devam durumu', 'status', 'kod'] },
    { key: 'start', label: 'Giriş saati', aliases: ['giriş', 'giris', 'giriş saati', 'giris saati', 'başlangıç', 'start', 'in'] },
    { key: 'end', label: 'Çıkış saati', aliases: ['çıkış', 'cikis', 'çıkış saati', 'cikis saati', 'bitiş', 'end', 'out'] },
    { key: 'shift', label: 'Vardiya', aliases: ['vardiya', 'vardiya kodu', 'shift'] },
    { key: 'hours', label: 'Çalışma süresi', aliases: ['çalışma süresi', 'calisma suresi', 'çalışılan süre', 'çalışılan saat', 'çalışma saati', 'net süre', 'fiili süre', 'süre', 'sure', 'saat', 'working time', 'hours',
      // Ön ek: "Net Saat", "Net çalışma", "Fiili saat" (M65). Tam eşleşme önce denenir; yalnız bu alanda.
      'net ', 'fiili '] }
  ]
};

export const norm = v => String(v ?? '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

// Şablonların örnek satırları gerçek sicil taşımaz ve içe aktarmada reddedilir: değiştirilmeden yüklenen şablon
// gerçek puantajı ezmesin (çok gözlü tarama M21). Sunucu da aynı kuralı uygular (lib/domain.mjs → import).
export const isSampleCode = code => /^(örnek|ornek|sample)\b/.test(norm(code));
export const SAMPLE_ROW_ERROR = 'Şablondaki örnek satır. Silin ya da kendi verinizle değiştirin.';
export const attendanceTemplate = date => [
  { Sicil: 'ÖRNEK-1', Tarih: asDate(date), Durum: 'Geldi', 'Giriş': '07:30', 'Çıkış': '18:30', 'Çalışma süresi': '10:00' },
  { Sicil: 'ÖRNEK-2', Tarih: asDate(date), Durum: 'Geldi', 'Giriş': '', 'Çıkış': '', 'Çalışma süresi': '03:30' },
  { Sicil: 'ÖRNEK-3', Tarih: asDate(date), Durum: 'İzinli', 'Giriş': '', 'Çıkış': '', 'Çalışma süresi': '' }
];
// Örnek satırlar ertesi gün için ve gerçek tarih hücresiyle (metin değil); Excel'de tarih olarak düzenlenir (M71).
export const supportTemplate = (date, shiftId = '') => [
  { Tarih: asDate(addDay(date)), Sicil: 'ÖRNEK-1', Vardiya: shiftId, Saat: 7.5 },
  { Tarih: asDate(addDay(date)), Sicil: 'ÖRNEK-2', Vardiya: shiftId, Saat: 3 }
];
// Toplu destek şablonu dosyası: veri sayfası ve nasıl doldurulacağını anlatan "Açıklama" sayfası (M71). Vardiya için
// açılır liste SheetJS topluluk sürümünde yazılamıyor; geçerli kodlar açıklamada listelenir.
// Sütun adları veri sayfasının başlıklarından alınır: başlıklar (nesne anahtarı) iki dilde de aynı kalır.
export const supportTemplateBook = (rows, shifts = []) => { const [kT, kS, kV, kH] = Object.keys(rows[0]); return {
  Veri: rows,
  'Açıklama': { columns: ['Sütun', 'Nasıl doldurulur'], rows: [
    [kT, 'Desteğin günü (gg.aa.yyyy). Gece yarısını geçen destek başladığı güne yazılır.'],
    [kS, 'Destek veren personelin sicili. Personel, seçilen destek veren bölümde olmalı.'],
    [kV, shifts.length ? `Vardiya kodu: ${shifts.map(x => x.id).join(', ')}.` : 'Önce Tanımlar ekranından vardiya ekleyin.'],
    [kH, 'Kişinin kaç saat destek verdiği: 3 ya da 7,5. Boş bırakılırsa normal süre (7,5) yazılır; aşan kısım mesai olarak izlenir.'],
    ['ÖRNEK satırlar', 'ÖRNEK-… sicilli satırlar yalnız örnektir ve içe aktarılmaz; silin ya da kendi verinizle değiştirin.'],
    ['Birleşme', 'Aynı tarih ve vardiyadaki kişiler tek destek kaydında birleşir.']
  ] }
}; };

// Başlık adlarından alan eşleştirmesi tahmin eder: { code: 'Sicil No', date: 'Tarih', ... }
// ---------- Başlık satırı ----------
// Kurum çıktılarında başlıkların üstünde çoğu zaman bir başlık/açıklama satırı olur ("Aralık 2026 Puantaj Listesi").
// İlk satırı başlık saymak sütunları "__EMPTY" diye adlandırıyor, başlık satırını veri sayıyordu (M31).
// Varsayılan: ilk 20 satırda en az 3 dolu metin hücresi olan ilk satır. Kullanıcı başka satır seçebilir.
const filled = v => String(v ?? '').trim() !== '';
export function detectHeaderRow(aoa) {
  for (let i = 0; i < Math.min(aoa.length, 20); i++) if ((aoa[i] ?? []).filter(c => typeof c === 'string' && c.trim()).length >= 3) return i;
  return 0;
}
const columnLetter = i => (i >= 26 ? columnLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
// Seçilen başlık satırının altındaki satırlar kayıt olur. Boş başlık "Sütun C" adını alır (kütüphanenin yer tutucu
// adları gösterilmez), aynı başlık tekrarlanırsa " (2)" eklenir. Sondaki boş satırlar atılır; aradaki boş satırlar
// buildRows'ta atlanır, böylece hata iletilerindeki satır numarası Excel'deki satırla aynı kalır (rowOffset).
export function recordsFrom(aoa, headerRow = 0) {
  const head = aoa[headerRow] ?? [];
  const width = Math.max(head.length, ...aoa.slice(headerRow + 1).map(r => r?.length ?? 0), 0);
  const seen = new Map();
  const headers = Array.from({ length: width }, (_, i) => {
    const base = filled(head[i]) ? String(head[i]).trim() : `Sütun ${columnLetter(i)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? base + ' (' + n + ')' : base;
  });
  const body = aoa.slice(headerRow + 1);
  while (body.length && !(body.at(-1) ?? []).some(filled)) body.pop();
  const records = body.map(r => Object.fromEntries(headers.map((h, i) => [h, r?.[i] ?? ''])));
  return { headers, records, rowOffset: headerRow + 2 };
}

export function guessMapping(headers, kind) {
  const mapping = {};
  for (const field of (Array.isArray(kind) ? kind : FIELDS[kind])) {
    const hit = headers.find(h => field.aliases.includes(norm(h))) ?? headers.find(h => field.aliases.some(a => norm(h).startsWith(a)));
    mapping[field.key] = hit ?? '';
  }
  return mapping;
}

// Puantaj durum kodları: present = işe geldi, absent = işte değil (devamsızlık, izin, rapor, tatil), skip = satırı alma.
export function guessStatus(value) {
  const v = norm(value);
  if (!v) return '';
  // R/RP (rapor), Mİ (mazeret izni), ÜT/RT (resmî tatil) yaygın puantaj kodları; "R" eşleşmiyordu (M65).
  if (/^(gelmedi|yok|absent|d|ü|mazeretsiz|ht|yi|ri|üi|ui|r|rp|mi|üt|ut|rt)$/.test(v) || /(devamsız|devamsiz|izin|rapor|tatil|bayram|hasta)/.test(v)) return 'absent';
  if (/^(geldi|var|present|x|n|g|normal|çalıştı|calisti|mesai|tam|1|evet)$/.test(v)) return 'present';
  return '';
}
export const STATUS_OPTIONS = [['present', 'İşe geldi'], ['absent', 'İşte değil (devamsızlık, izin, rapor, tatil)'], ['skip', 'Satırı alma']];

const pad = n => String(n).padStart(2, '0');
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
function serialParts(serial) {
  const ms = Math.round(serial * 1440) * 60000; // dakikaya yuvarla (Excel 18:30'u 18:29:59,99 saklayabilir)
  const d = new Date(EXCEL_EPOCH + ms);
  return { date: d.toISOString().slice(0, 10), time: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()), hasDate: serial >= 1 };
}

// Tarih: Excel seri sayısı, 2026-11-04, 04.11.2026, 4/11/2026, 4.11.26 (gün önce) → 'YYYY-AA-GG'
export function toDate(value) {
  // Şablonun gerçek tarih hücresi ({ type: 'date', value }, lib/excel.mjs) de okunur (M71).
  if (value && typeof value === 'object' && !(value instanceof Date) && 'value' in value) value = value.value;
  if (value instanceof Date && !isNaN(value)) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && value >= 1 && value < 2958466) return serialParts(value).date;
  const v = String(value ?? '').trim().split(/[ T]/)[0];
  let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(v);
  if (m) return check(m[1], m[2], m[3]);
  m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})$/.exec(v);
  if (m) return check(m[3].length === 2 ? '20' + m[3] : m[3], m[2], m[1]);
  return '';
}
function check(y, mo, d) {
  const s = y + '-' + pad(mo) + '-' + pad(d);
  const t = new Date(s + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().startsWith(s) ? s : '';
}

// Saat: Excel kesir/seri sayısı, '7:30', '07:30:00', '04.11.2026 07:30' → { date?, time }
export function toTime(value) {
  if (value === '' || value == null) return null;
  if (typeof value === 'number' && value >= 0) {
    const p = serialParts(value);
    return { time: p.time, date: p.hasDate ? p.date : null };
  }
  const v = String(value).trim();
  const m = /(\d{1,2})[:;.](\d{2})(?:[:;]\d{2})?\s*$/.exec(v);
  if (!m || +m[1] > 24 || +m[2] > 59) return undefined;
  const hasDate = /\d{1,4}[-./]\d{1,2}[-./]\d{1,4}/.test(v);
  return { time: pad(+m[1] === 24 ? 0 : +m[1]) + ':' + m[2], date: hasDate ? toDate(v) || null : null, nextDay: +m[1] === 24 };
}
// Çalışma süresi → saat (ondalık). '07:30', '07;30', '7:30:00' saat:dakika; '7,5' veya '7.5' ondalık saat;
// Excel süre hücresi (gün kesri, ör. 0,3125) da kabul edilir. Dönüş: sayı, boşsa null, okunamazsa undefined.
export function toHours(value) {
  if (value === '' || value == null) return null;
  let h;
  if (typeof value === 'number') h = value < 1 ? value * 24 : value;
  else {
    const v = String(value).trim();
    let m = /^(\d{1,2})[:;](\d{2})(?:[:;]\d{2})?$/.exec(v);
    if (m) { if (+m[2] > 59) return undefined; h = +m[1] + +m[2] / 60; }
    else if (/^\d{1,2}([.,]\d+)?$/.test(v)) h = Number(v.replace(',', '.'));
    else return undefined;
  }
  h = Math.round(h * 60) / 60;
  return h >= 0 && h <= 24 ? h : undefined;
}
const addDay = d => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

// Ham satırları dönüştürür. rowOffset: başlık satırı 1 ise ilk veri satırı Excel'de 2'dir.
// Dönüş: { rows, errors, skipped }
export function buildRows(records, mapping, kind, statusMap = {}, rowOffset = 2) {
  const rows = [], errors = [];
  let skipped = 0;
  records.forEach((rec, i) => {
    const excelRow = i + rowOffset;
    const get = key => mapping[key] ? rec[mapping[key]] : '';
    if (Object.values(rec).every(v => String(v ?? '').trim() === '')) { skipped++; return; }
    const err = m => errors.push('Satır ' + excelRow + ': ' + m);
    const date = toDate(get('date'));
    if (!date) return err('Tarih okunamadı (' + String(get('date') ?? '') + ').');
    if (kind === 'attendance') {
      const code = String(get('code') ?? '').trim();
      if (!code) return err('Sicil boş.');
      if (isSampleCode(code)) return err(SAMPLE_ROW_ERROR);
      const label = String(get('status') ?? '').trim();
      const status = statusMap[norm(label)] ?? guessStatus(label);
      if (status === 'skip') { skipped++; return; }
      if (!status) return err('Durum kodu eşleştirilmedi: "' + label + '".');
      const row = { _row: excelRow, code, date, status, label };
      const s = toTime(get('start')), e = toTime(get('end'));
      if (s === undefined || e === undefined) return err('Giriş/çıkış saati okunamadı.');
      const hours = toHours(get('hours'));
      if (hours === undefined) return err('Çalışma süresi okunamadı (' + String(get('hours')) + '). Örnek: 07:30, 07;30 veya 7,5.');
      if (status === 'present' && hours !== null) row.hours = hours;
      const shift = String(get('shift') ?? '').trim();
      if (shift) row.shift = shift;
      if (status === 'present' && s && e) {
        const startDate = s.date ?? date;
        let endDate = e.date ?? startDate;
        // Çıkış girişten küçükse gece vardiyasıdır: çıkış ertesi gündür.
        if (!e.date && (e.time <= s.time || e.nextDay)) endDate = addDay(startDate);
        row.start = startDate + 'T' + s.time;
        row.end = endDate + 'T' + e.time;
      } else if (status === 'present' && (s || e)) return err('Giriş ve çıkış saatleri birlikte girilmeli.');
      rows.push(row);
    }
  });
  return { rows, errors, skipped };
}

// Puantaj durum sütunundaki farklı değerler (eşleştirme ekranı için).
export function distinctStatuses(records, column, limit = 40) {
  const seen = new Map();
  for (const r of records) {
    const label = String(r[column] ?? '').trim();
    if (!seen.has(norm(label))) seen.set(norm(label), label);
    if (seen.size >= limit) break;
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label }));
}

// Toplu destek girişi için Excel satırları → { date, shiftId, hours, personId }. Saat boşsa hours null döner (normal süre).
// Eski şablonla (Başlangıç, Bitiş, Mola) gelen dosyada süre aralıktan hesaplanır; 3 saatlik satır sessizce 7,5 olmasın.
export function buildSupportRows(records, mapping, people, shifts, rowOffset = 2) {
  const rows = [], errors = [];
  records.forEach((rec, i) => {
    const excelRow = i + rowOffset;
    const get = key => mapping[key] ? rec[mapping[key]] : '';
    if (Object.values(rec).every(v => String(v ?? '').trim() === '')) return;
    const err = m => errors.push('Satır ' + excelRow + ': ' + m);
    const date = toDate(get('date'));
    if (!date) return err('Tarih okunamadı.');
    const code = String(get('code') ?? '').trim();
    if (isSampleCode(code)) return err(SAMPLE_ROW_ERROR);
    const person = people.find(p => p.code === code);
    if (!person) return err('Sicil bulunamadı veya bu bölümde değil: ' + (code || 'boş'));
    const shiftText = norm(get('shift'));
    const shift = shiftText ? shifts.find(x => norm(x.id) === shiftText || norm(x.name) === shiftText) : null;
    if (!shiftText) return err('Vardiya boş.');
    if (!shift) return err('Bilinmeyen vardiya: ' + get('shift'));
    const s = toTime(get('start')), e = toTime(get('end'));
    if (s === undefined || e === undefined) return err('Saat okunamadı.');
    const raw = get('hours');
    // Excel'de 12:00 süresi de yarım saat için yazılan 0,5 de aynı sayıdır (0,5 gün); hangisi olduğu bilinemez.
    if (typeof raw === 'number' && [0.25, 0.5, 0.75].includes(raw)) return err('Saat belirsiz: ' + String(raw).replace('.', ',') + '. Bir saatten kısa süreyi 0:30 gibi yazın.');
    let hours = toHours(raw);
    if (hours === undefined || hours === 0) return err('Destek saati okunamadı (' + String(raw) + '). Örnek: 3 ya da 7,5.');
    const brk = get('break') === '' || get('break') == null ? 0 : Number(String(get('break')).replace(',', '.'));
    if (!Number.isFinite(brk) || brk < 0) return err('Mola dakika olarak sayı olmalı.');
    if (hours === null && (s || e)) {
      if (!s || !e) return err('Başlangıç ve bitiş birlikte girilmeli ya da Saat sütunu doldurulmalı.');
      const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
      hours = Math.round((((mins(e.time) - mins(s.time) + 1440) % 1440 || 1440) - brk) / 60 * 100) / 100;
      if (!(hours > 0)) return err('Mola destek süresinden uzun.');
    }
    rows.push({ _row: excelRow, date, shiftId: shift.id, hours, personId: person.id });
  });
  return { rows, errors };
}
