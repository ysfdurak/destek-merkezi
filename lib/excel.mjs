// Excel çıktısı ve rapor hücreleri: tarih, saat, süre ve yüzde gerçek sayı/tarih hücresi olarak yazılır (M23).
// Rapor satırları ham değeri tür bilgisiyle taşır ({ type, value }); ekran (ve baskı) display() ile metne çevirir,
// Excel cell() ile biçimli sayı hücresine. Böylece Excel'de toplanır, kronolojik sıralanır, tarihle süzülür.
import { durationText, dateText, dateTimeText } from './domain.mjs';

const DAY = 'dd.mm.yyyy';
// İngilizce arayüzde ay adıyla: hücre gerçek tarih kalır, "02.03.2026" gün mü ay mı diye okunmaz.
const isEn = () => globalThis.__DIL === 'en';
const DAY_EN = 'd mmm yyyy';
export const formatOf = type => (isEn() && type === 'date' ? DAY_EN : isEn() && type === 'datetime' ? DAY_EN + ' hh:mm' : FORMATS[type]);
/** İndirilen dosyanın adı arayüz dilinde. */
export const fileText = (tr, en) => (isEn() ? en : tr);
export const FORMATS = { date: DAY, datetime: DAY + ' hh:mm', duration: '[h]:mm', percent: '0.0%' };
const typed = (type, value) => value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value)) ? '' : { type, value };
/** 'YYYY-AA-GG' */
export const asDate = d => typed('date', d);
/** 'YYYY-AA-GGTSS:DD' (Türkiye saati, duvar saati) */
export const asDateTime = d => typed('datetime', d);
/** saat (ondalık), ör. 7.5 → 7:30 */
export const asHours = h => typed('duration', h);
/** oran (0–1), ör. 0.138 → %13,8 */
export const asPercent = x => typed('percent', x);
export const isTyped = v => !!v && typeof v === 'object' && typeof v.type === 'string' && 'value' in v;

// Excel tarih seri numarası (1900 sistemi) duvar saatinden doğrudan hesaplanır: saat dilimi dönüşümü yok,
// Türkiye saatiyle girilen 23:30 Excel'de de 23:30'dur.
const DT = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;
function serial(text) {
  const m = DT.exec(String(text));
  if (!m) return null;
  return (Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) - Date.UTC(1899, 11, 30)) / 864e5;
}

/** Excel (SheetJS) hücre nesnesi. */
export function cell(v) {
  if (isTyped(v)) {
    if (v.type === 'date' || v.type === 'datetime') {
      const n = serial(v.value);
      return n == null ? { t: 's', v: String(v.value) } : { t: 'n', v: n, z: formatOf(v.type) };
    }
    if (v.type === 'duration') return { t: 'n', v: Number(v.value) / 24, z: FORMATS.duration };
    if (v.type === 'percent') return { t: 'n', v: Number(v.value), z: FORMATS.percent };
  }
  if (typeof v === 'number' && Number.isFinite(v)) return { t: 'n', v };
  if (typeof v === 'boolean') return { t: 'b', v };
  return { t: 's', v: v == null ? '' : String(v) };
}

const pctText = x => {
  const n = Math.round(x * 1000) / 10;
  return globalThis.__DIL === 'en' ? n.toLocaleString('en-GB') + '%' : '%' + n.toLocaleString('tr-TR');
};
/** Ekranda ve baskıda gösterilecek metin. */
export function display(v) {
  if (isTyped(v)) {
    // Ekranda ve baskıda kişinin okuduğu tarih gg.aa.yyyy (ISO "2026-12-15" listedeki "15 Ara" ile karışıyordu, M67).
    if (v.type === 'date') return dateText(v.value);
    if (v.type === 'datetime') return dateTimeText(v.value);
    if (v.type === 'duration') return durationText(Number(v.value));
    if (v.type === 'percent') return pctText(Number(v.value));
  }
  if (typeof v === 'number') return v.toLocaleString(isEn() ? 'en-GB' : 'tr' + '-TR');
  return String(v ?? '');
}

/** Sütun başlıkları ve satırlardan çalışma sayfası. */
export function sheetOf(XLSX, columns, rows) {
  const ws = XLSX.utils.aoa_to_sheet([columns.map(c => ({ t: 's', v: String(c) })), ...rows.map(r => columns.map((_, i) => cell(r[i])))]);
  ws['!cols'] = columns.map((c, i) => ({ wch: Math.min(60, Math.max(String(c).length, ...rows.slice(0, 200).map(r => display(r[i]).length), 8) + 2) }));
  // Başlık satırında süzgeç düğmeleri (M81). Kalın başlık ve bölmeleri dondurma SheetJS topluluk sürümünde yazılamıyor.
  if (columns.length && rows.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } }) };
  return ws;
}

/** Dışa aktarılan dosyanın ilk sayfası: rapor, dönem, filtre, oluşturan ve zaman (M81). Dönem önceden yalnız dosya adındaydı. */
export function infoSheet(entries) {
  return { columns: ['Bilgi', 'Değer'], rows: entries.filter(([, v]) => v != null && v !== '') };
}

// sheets: { 'Sayfa adı': { columns, rows } } ya da { 'Sayfa adı': [ { Başlık: değer } ] } ya da tek dizi.
// Sayfa adları en fazla 31 karakter, Excel'in yasakladığı karakterler olmadan ve benzersiz.
export function workbookOf(XLSX, sheets) {
  const wb = XLSX.utils.book_new(), used = new Set();
  const list = Array.isArray(sheets) ? { [fileText('Veri', 'Data')]: sheets } : sheets;
  for (const [raw, data] of Object.entries(list)) {
    let name = String(raw).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    for (let i = 2; used.has(name); i++) name = name.slice(0, 28) + ' ' + i;
    used.add(name);
    let columns, rows;
    if (Array.isArray(data)) {
      columns = [...new Set(data.flatMap(o => Object.keys(o)))];
      rows = data.map(o => columns.map(c => o[c]));
    } else ({ columns, rows } = data);
    XLSX.utils.book_append_sheet(wb, sheetOf(XLSX, columns, rows), name);
  }
  return wb;
}
