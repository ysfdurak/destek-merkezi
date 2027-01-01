// Excel/CSV satırlarını sunucunun beklediği biçime çevirir. Tarayıcıda çalışır, testlerde Node ile denenir.
import { benzerIletisi, ikizIletisi, sicilDizini } from './domain.mjs';
import { asDate, fileText } from './excel.mjs';
import { tabloOku, metinCoz, ayracBul, csvAyristir, basliklariEsle, baslikSatiriBul, ornekSatirMi, sayiCoz, kodMetni, uyariMetni, IceAktarmaHatasi } from './ice-aktarma.mjs';
// İki kaynak (readImport): metin dosyası (CSV, sekmeli) ortak içe aktarma paketiyle okunur, hücreler metin kalır
// (baştaki sıfır, "7,5", "4/11/2026" olduğu gibi gelir). Gerçek Excel (.xlsx/.xls) SheetJS ile { raw:true } okunur:
// tarih ve saat hücreleri Excel seri sayısı olarak gelir, metinler metin olarak. Aşağıdaki çeviriler ikisini de okur.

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

// Hücre değerlerini (durum kodu, vardiya) karşılaştırmak için. Başlıklar bununla değil, ortak paketin baslikAnahtari'yla
// eşlenir (guessMapping): toLocaleLowerCase('tr') "STAFF ID"yi "staff ıd" yapıyordu.
export const norm = v => String(v ?? '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const dilNow = () => (globalThis.__DIL === 'en' ? 'en' : 'tr');

// Şablonların örnek satırları gerçek sicil taşımaz ve içe aktarmada reddedilir: değiştirilmeden yüklenen şablon
// gerçek puantajı ezmesin (çok gözlü tarama M21). Kural ortak paketin ornekSatirMi'si; sunucu da onu uygular
// (lib/domain.mjs → import).
export const SAMPLE_ROW_ERROR = 'Şablondaki örnek satır. Silin ya da kendi verinizle değiştirin.';
const DATE_AMBIGUOUS = v => 'Tarih belirsiz (' + String(v ?? '') + '): gün ve ay yer değiştirebilir. YYYY-AA-GG ya da GG.AA.YYYY yazın.';
// Başlıklar arayüz dilinde; ikisi de FIELDS/SUPPORT_FIELDS eş adlarındadır, dolayısıyla indirilen şablon iki dilde de geri yüklenir.
const head = (tr, en) => fileText(tr, en);
const templateHead = () => ({ code: head('Sicil', 'Staff ID'), date: head('Tarih', 'Date'), status: head('Durum', 'Status'), start: head('Giriş', 'Start'),
  end: head('Çıkış', 'End'), worked: head('Çalışma süresi', 'Working time'), shift: head('Vardiya', 'Shift'), hours: head('Saat', 'Hours') });
export const attendanceTemplate = date => {
  const h = templateHead();
  const row = (code, status, start, end, worked) => ({ [h.code]: code, [h.date]: asDate(date), [h.status]: status, [h.start]: start, [h.end]: end, [h.worked]: worked });
  return [row('ÖRNEK-1', 'Geldi', '07:30', '18:30', '10:00'), row('ÖRNEK-2', 'Geldi', '', '', '03:30'), row('ÖRNEK-3', 'İzinli', '', '', '')];
};
// Örnek satırlar ertesi gün için ve gerçek tarih hücresiyle (metin değil); Excel'de tarih olarak düzenlenir (M71).
export const supportTemplate = (date, shiftId = '') => {
  const h = templateHead();
  const row = (code, hours) => ({ [h.date]: asDate(addDay(date)), [h.code]: code, [h.shift]: shiftId, [h.hours]: hours });
  return [row('ÖRNEK-1', 7.5), row('ÖRNEK-2', 3)];
};
// Toplu destek şablonu dosyası: veri sayfası ve nasıl doldurulacağını anlatan "Açıklama" sayfası (M71). Vardiya için
// açılır liste SheetJS topluluk sürümünde yazılamıyor; geçerli kodlar açıklamada listelenir.
// Sütun adları veri sayfasının başlıklarından alınır: açıklama her zaman dosyadaki başlığı söyler.
export const supportTemplateBook = (rows, shifts = []) => { const [kT, kS, kV, kH] = Object.keys(rows[0]); return {
  [fileText('Veri', 'Data')]: rows,
  [fileText('Açıklama', 'Notes')]: { columns: ['Sütun', 'Nasıl doldurulur'], rows: [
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
// Başlık satırı ortak paketin kuralıyla (baslikSatiriBul) bulunur; fields verilirse en çok alan eşleyen satır.
const filled = v => String(v ?? '').trim() !== '';
const aliasMap = fields => Object.fromEntries(fields.map(f => [f.key, f.aliases]));
const fieldsOf = kind => (Array.isArray(kind) ? kind : FIELDS[kind]);
export function detectHeaderRow(aoa, kind = null) {
  const i = baslikSatiriBul(aoa.map(r => (r ?? []).map(c => String(c ?? ''))), kind ? aliasMap(fieldsOf(kind)) : null);
  return i < 0 ? 0 : i;
}
const columnLetter = i => (i >= 26 ? columnLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
// Excel (.xlsx) satır dizisi için (metin dosyasında aynı işi ortak paketin tabloOku'su yapar, bkz. textTable).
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

// Başlık ve eş adlar aynı işlevden (paketin baslikAnahtari) geçer: "STAFF ID", "SHIFT", "İl", BOM'lu başlık tanınır.
// Önce tam eşleşme, sonra ön ek ("Net Saat" → net); her sütun bir alana gider.
export function guessMapping(headers, kind) {
  const fields = fieldsOf(kind);
  const { eslesme } = basliklariEsle(headers.map(h => String(h ?? '')), aliasMap(fields));
  return Object.fromEntries(fields.map(f => [f.key, f.key in eslesme ? headers[eslesme[f.key]] : '']));
}

// ---------- Dosya okuma ----------
// Metin dosyası (PK/OLE imzası yok) ortak paketle okunur; yalnız gerçek Excel dosyası SheetJS'e gider. CSV'yi SheetJS'e
// vermek BOM'suz UTF-8'i ("Ayşe Işık" → "AyÅe IÅÄ±k") ve Windows-1254'ü bozuyor, hücreleri sayıya çeviriyordu:
// "7,5" → 75, sicil 00123 → 123, "4/11/2026" → ABD sırasıyla 11 Nisan (sessizce).
const IMPORT_ERRORS = {
  'bos': 'Dosya boş: okunacak satır yok.',
  'metin-degil': 'Dosya metin ya da Excel değil.',
  'kodlama': 'Dosyanın karakter kodlaması bozuk.',
  'bayt-siniri': 'Dosya çok büyük.',
  'baslik-yok': 'Başlık satırı bulunamadı.',
  'satir': 'Dosyada sınırdan fazla satır var; hiçbiri alınmadı, dosyayı bölün.'
};
// rowLimitText: projenin satır sınırı iletisi (arayüzdeki "Dosya 1–300 satır içermeli." ile aynı).
export function importErrorText(e, rowLimitText) {
  if (!(e instanceof IceAktarmaHatasi)) return e?.message ?? String(e);
  if (e.kod === 'satir-siniri') return rowLimitText ?? IMPORT_ERRORS.satir;
  return IMPORT_ERRORS[e.kod] ?? (e.ayrinti?.dosyaSatiri ? (dilNow() === 'en' ? 'Row ' : 'Satır ') + e.ayrinti.dosyaSatiri + ': ' : '') + kodMetni(e.kod, dilNow());
}
// Metin mi Excel mi: paketin metinCoz'u imzaya bakar (xlsx: PK, xls: OLE).
export function isTextFile(bytes) {
  try { metinCoz(bytes); return true; }
  catch (e) { if (e instanceof IceAktarmaHatasi && (e.kod === 'xlsx' || e.kod === 'xls')) return false; throw e; }
}
const NOT_KINDS = new Set(['alan-dolduruldu', 'onay-gerekir', 'ayrac-belirsiz', 'baslik-iki-katli', 'ters-bolu-kacis']);
// Metin dosyası → { headers, records, rowOffset, headerRow, aoa, problems }. Kayıtlar Excel satır sırasıyla: aradaki boş
// satır boş kayıt olur ki satır numarası (rowOffset) Excel'deki satırla aynı kalsın. Alınmayan uzun hücreli satır
// problems'a yazılır (sessiz atma yok).
export function textTable(bytes, { kind = null, headerRow = null, maxRows } = {}) {
  const t = tabloOku(bytes, { ornekDenetimi: false, ...(maxRows ? { enCokSatir: maxRows } : {}),
    ...(kind ? { alanlar: aliasMap(fieldsOf(kind)) } : {}), ...(headerRow != null ? { baslikSatiri: headerRow + 1 } : {}) });
  const bi = t.baslikSatiri - 1, empty = () => Object.fromEntries(t.basliklar.map(h => [h, '']));
  const records = [];
  for (const r of t.satirlar) records[r.satir - bi - 2] = Object.fromEntries(t.basliklar.map((h, i) => [h, r.hucreler[i]]));
  for (const a of t.atlananlar) if (a.neden !== 'bos-satir') records[a.satir - bi - 2] = empty();
  for (let i = 0; i < records.length; i++) records[i] ??= empty();
  const problems = t.atlananlar.filter(a => a.neden === 'uzun-hucre').map(a => 'Satır ' + a.satir + ': Hücre çok uzun (' + a.sutun + '), satır alınmadı.')
    // Okuyucunun gördüğü her sorun söylenir: kayan ya da yutulan satır hatadır (kişi ya da saat eksik girerdi), boş son
    // sütunu yazılmamış satır gibi sağlam olabilecek durum nottur, aktarmayı durdurmaz.
    .concat(t.uyarilar.filter(u => !NOT_KINDS.has(u.kod)).map(u => uyariMetni(u, dilNow())));
  const notes = t.uyarilar.filter(u => NOT_KINDS.has(u.kod)).map(u => uyariMetni(u, dilNow()));
  const aoa = csvAyristir(metinCoz(bytes).metin, t.ayrac, 20);
  return { headers: t.basliklar, records, rowOffset: bi + 2, headerRow: bi, aoa, problems, notes, encoding: t.kodlama };
}
// Seçilen kaynaktan tablo: { text: baytlar } ya da { aoa: Excel satırları }. Başlık satırı değişince de çağrılır.
export function tableFrom(src, { kind = null, headerRow = null, maxRows } = {}) {
  if (src.text) return { ...textTable(src.text, { kind, headerRow, maxRows }), src };
  const h = headerRow ?? detectHeaderRow(src.aoa, kind);
  return { ...recordsFrom(src.aoa, h), headerRow: h, aoa: src.aoa.slice(0, 20), problems: [], notes: [], src };
}
// Kullanıcının seçtiği dosya. loadXLSX yalnız gerçek Excel dosyasında çağrılır (SheetJS ayrı parçada iner).
export async function readImport(bytes, { kind = null, maxRows, loadXLSX } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (isTextFile(b)) return tableFrom({ text: b }, { kind, maxRows });
  const XLSX = await loadXLSX();
  const wb = XLSX.read(b, { type: 'array' });
  return tableFrom({ aoa: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }) }, { kind, maxRows });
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

// Tarih: Excel seri sayısı, 2026-11-04, 04.11.2026, 4/11/2026, 4.11.26 → { date: 'YYYY-AA-GG' } | { ambiguous } | {}.
// Arayüz dilinin yazımıyla: Türkçede gün önce. Noktalı tarih her dilde gün önce. İngilizcede eğik çizgili tarihin iki
// parçası da 12 ve altındaysa (4/11/2026: 4 Kasım mı 11 Nisan mı) tahmin edilmez: ambiguous, satır bildirilir.
export function parseDate(value, dil = dilNow(), order = '') {
  // Şablonun gerçek tarih hücresi ({ type: 'date', value }, lib/excel.mjs) de okunur (M71).
  if (value && typeof value === 'object' && !(value instanceof Date) && 'value' in value) value = value.value;
  if (value instanceof Date && !isNaN(value)) return { date: value.toISOString().slice(0, 10) };
  if (typeof value === 'number') return value >= 1 && value < 2958466 ? { date: serialParts(value).date } : {};
  const v = String(value ?? '').trim().split(/[ T]/)[0];
  const ok = s => (s ? { date: s } : {});
  let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(v);
  if (m) return ok(check(m[1], m[2], m[3]));
  m = /^(\d{1,2})([-./])(\d{1,2})\2(\d{2}|\d{4})$/.exec(v);
  if (!m) return {};
  const y = m[4].length === 2 ? '20' + m[4] : m[4], a = +m[1], b = +m[3];
  if (dil !== 'en' || m[2] === '.' || a > 12 || a === b) return ok(check(y, b, a));
  if (b > 12 || order === 'mdy') return ok(check(y, a, b));
  if (order === 'dmy') return ok(check(y, b, a));
  return { ambiguous: true };
}
// Sütunun kendi kanıtı (22 Aralık 2026): ABD dökümünde "11/02/2026" tek başına belirsizdir ama aynı sütundaki "11/25/2026" ayın
// önce yazıldığını gösterir. Kanıt yoksa ya da çelişiyorsa '' döner ve belirsiz satır eskisi gibi bildirilir.
export function dateOrder(values) {
  let dmy = false, mdy = false;
  for (const x of values) {
    const m = /^(\d{1,2})([-/])(\d{1,2})\2(\d{2}|\d{4})(?:[ T]|$)/.exec(String(x ?? '').trim());
    if (!m) continue;
    if (+m[1] > 12 && +m[3] <= 12) dmy = true;
    if (+m[3] > 12 && +m[1] <= 12) mdy = true;
  }
  return dmy === mdy ? '' : dmy ? 'dmy' : 'mdy';
}
export const toDate = (value, dil) => parseDate(value, dil).date ?? '';
function check(y, mo, d) {
  const s = y + '-' + pad(mo) + '-' + pad(d);
  const t = new Date(s + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().startsWith(s) ? s : '';
}

// Saat: Excel kesir/seri sayısı, '7:30', '07:30:00', '04.11.2026 07:30' → { date?, time }
export function toTime(value, dil = dilNow()) {
  if (value === '' || value == null) return null;
  if (typeof value === 'number' && value >= 0) {
    const p = serialParts(value);
    return { time: p.time, date: p.hasDate ? p.date : null };
  }
  const v = String(value).trim();
  const m = /(\d{1,2})[:;.](\d{2})(?:[:;]\d{2})?\s*$/.exec(v);
  if (!m || +m[1] > 24 || +m[2] > 59) return undefined;
  const hasDate = /\d{1,4}[-./]\d{1,2}[-./]\d{1,4}/.test(v);
  return { time: pad(+m[1] === 24 ? 0 : +m[1]) + ':' + m[2], date: hasDate ? toDate(v, dil) || null : null, nextDay: +m[1] === 24 };
}
// Çalışma süresi → saat (ondalık). '07:30', '07;30', '7:30:00' saat:dakika; ondalık saat arayüz dilinin yazımıyla
// (paketin sayiCoz'u: tr '7,5'; '7.5' tek okunuşlu); Excel süre hücresi (gün kesri, ör. 0,3125) da kabul edilir.
// hoursOf → { hours } | { empty } | { ambiguous, candidates } | {}. İki türlü okunabilen ('1,500') tahmin edilmez.
export function hoursOf(value, dil = dilNow()) {
  if (value === '' || value == null) return { empty: true };
  let h;
  if (typeof value === 'number') h = value < 1 ? value * 24 : value;
  else {
    const v = String(value).trim();
    if (!v) return { empty: true };
    const m = /^(\d{1,2})[:;](\d{2})(?:[:;]\d{2})?$/.exec(v);
    if (m) { if (+m[2] > 59) return {}; h = +m[1] + +m[2] / 60; }
    else {
      const n = sayiCoz(v, dil);
      if (n.durum === 'belirsiz') return { ambiguous: true, candidates: n.adaylar };
      if (n.durum !== 'sayi' || n.yuzde) return {};
      h = n.deger;
    }
  }
  h = Math.round(h * 60) / 60;
  return h >= 0 && h <= 24 ? { hours: h } : {};
}
// Dönüş: sayı, boşsa null, okunamaz ya da belirsizse undefined.
export function toHours(value, dil) { const r = hoursOf(value, dil); return r.empty ? null : r.hours; }
const ambiguousText = (v, c, dil) => '"' + v + '" iki türlü okunabilir (' + c.map(n => dil === 'en' ? String(n) : String(n).replace('.', ',')).join(' ya da ') + '). Sayıyı tek okunur yazın.';
const addDay = d => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

// Ham satırları dönüştürür. rowOffset: başlık satırı 1 ise ilk veri satırı Excel'de 2'dir.
// Dönüş: { rows, errors, skipped }
export function buildRows(records, mapping, kind, statusMap = {}, rowOffset = 2, dil = dilNow()) {
  const rows = [], errors = [];
  let skipped = 0;
  const order = mapping.date ? dateOrder(records.map(rec => rec[mapping.date])) : '';
  records.forEach((rec, i) => {
    const excelRow = i + rowOffset;
    const get = key => mapping[key] ? rec[mapping[key]] : '';
    if (Object.values(rec).every(v => String(v ?? '').trim() === '')) { skipped++; return; }
    const err = m => errors.push('Satır ' + excelRow + ': ' + m);
    if (ornekSatirMi(Object.values(rec))) return err(SAMPLE_ROW_ERROR);
    const pd = parseDate(get('date'), dil, order), date = pd.date;
    if (pd.ambiguous) return err(DATE_AMBIGUOUS(get('date')));
    if (!date) return err('Tarih okunamadı (' + String(get('date') ?? '') + ').');
    if (kind === 'attendance') {
      const code = String(get('code') ?? '').trim();
      if (!code) return err('Sicil boş.');
      const label = String(get('status') ?? '').trim();
      const status = statusMap[norm(label)] ?? guessStatus(label);
      if (status === 'skip') { skipped++; return; }
      if (!status) return err('Durum kodu eşleştirilmedi: "' + label + '".');
      const row = { _row: excelRow, code, date, status, label };
      const s = toTime(get('start'), dil), e = toTime(get('end'), dil);
      if (s === undefined || e === undefined) return err('Giriş/çıkış saati okunamadı.');
      const ho = hoursOf(get('hours'), dil), hours = ho.empty ? null : ho.hours;
      if (ho.ambiguous) return err('Çalışma süresi belirsiz: ' + ambiguousText(get('hours'), ho.candidates, dil));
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
// people: destek veren bölümün kişileri; tumu: sicilin aranacağı bütün kişiler (aynı görünen sicil başka bölümdeyse satır alınmaz).
// notes: yazımı farklı sicille eşleşen kişiler; satır alınır ama ekranda söylenir.
export function buildSupportRows(records, mapping, people, shifts, rowOffset = 2, dil = dilNow(), tumu = people) {
  const rows = [], errors = [], notes = new Map(), bolumde = new Set(people.map(p => p.id)), sicildenKisi = sicilDizini(tumu);
  const order = mapping.date ? dateOrder(records.map(rec => rec[mapping.date])) : '';
  records.forEach((rec, i) => {
    const excelRow = i + rowOffset;
    const get = key => mapping[key] ? rec[mapping[key]] : '';
    if (Object.values(rec).every(v => String(v ?? '').trim() === '')) return;
    const err = m => errors.push('Satır ' + excelRow + ': ' + m);
    if (ornekSatirMi(Object.values(rec))) return err(SAMPLE_ROW_ERROR);
    const pd = parseDate(get('date'), dil, order), date = pd.date;
    if (pd.ambiguous) return err(DATE_AMBIGUOUS(get('date')));
    if (!date) return err('Tarih okunamadı.');
    const code = String(get('code') ?? '').trim();
    const { kisi: person, benzer, ikizler } = sicildenKisi(code);
    if (ikizler) return err(ikizIletisi(code, ikizler));
    if (!person || !bolumde.has(person.id)) return err('Sicil bulunamadı veya bu bölümde değil: ' + (code || 'boş'));
    const shiftText = norm(get('shift'));
    const shift = shiftText ? shifts.find(x => norm(x.id) === shiftText || norm(x.name) === shiftText) : null;
    if (!shiftText) return err('Vardiya boş.');
    if (!shift) return err('Bilinmeyen vardiya: ' + get('shift'));
    const s = toTime(get('start'), dil), e = toTime(get('end'), dil);
    if (s === undefined || e === undefined) return err('Saat okunamadı.');
    const raw = get('hours');
    // Excel'de 12:00 süresi de yarım saat için yazılan 0,5 de aynı sayıdır (0,5 gün); hangisi olduğu bilinemez.
    if (typeof raw === 'number' && [0.25, 0.5, 0.75].includes(raw)) return err('Saat belirsiz: ' + String(raw).replace('.', ',') + '. Bir saatten kısa süreyi 0:30 gibi yazın.');
    const ho = hoursOf(raw, dil);
    if (ho.ambiguous) return err('Destek saati belirsiz: ' + ambiguousText(raw, ho.candidates, dil));
    let hours = ho.empty ? null : ho.hours;
    if (hours === undefined || hours === 0) return err('Destek saati okunamadı (' + String(raw) + '). Örnek: 3 ya da 7,5.');
    const bn = sayiCoz(get('break'), dil), brk = bn.durum === 'bos' ? 0 : bn.deger;
    if (bn.durum === 'belirsiz') return err('Mola belirsiz: ' + ambiguousText(get('break'), bn.adaylar, dil));
    if (!Number.isFinite(brk) || brk < 0) return err('Mola dakika olarak sayı olmalı.');
    if (hours === null && (s || e)) {
      if (!s || !e) return err('Başlangıç ve bitiş birlikte girilmeli ya da Saat sütunu doldurulmalı.');
      const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
      hours = Math.round((((mins(e.time) - mins(s.time) + 1440) % 1440 || 1440) - brk) / 60 * 100) / 100;
      if (!(hours > 0)) return err('Mola destek süresinden uzun.');
    }
    if (benzer) notes.set(person.id, benzerIletisi(code, person));
    rows.push({ _row: excelRow, date, shiftId: shift.id, hours, personId: person.id });
  });
  return { rows, errors, notes: [...notes.values()] };
}
