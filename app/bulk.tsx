// Toplu destek girişi.
// 1) Kişileri sabitle: kişileri ve tarih aralığını (ör. 3 gün) seç, vardiyayı seç → her kişi ve gün için satır oluşur.
// 2) Satırları kontrol et: her satır bir kişidir; saat normal süreyle (7,5) dolu gelir, üstteki sayı hepsine uygulanabilir.
// Aynı tarih ve vardiyadaki kişiler tek destek kaydında birleşir, saatleri ayrı kalır.
import React, { useState } from 'react';
import { Copy, Trash2, Upload, Download, X, Pin, Plus } from 'lucide-react';
import PersonSearch, { ARAMA_ESIGI } from './person-search';
import { secimListesi, addDays, instant, today, writable, isActive, shiftTimes, normalHours, numText, parseHours, personHours, duplicateOf } from '../lib/domain.mjs';
import { SUPPORT_FIELDS, readImport, importErrorText, guessMapping, buildSupportRows, supportTemplate, supportTemplateBook } from '../lib/import.mjs';
import { fileText } from '../lib/excel.mjs';

let rowKey = 0;
const newRow = (date: string, extra: any = {}) => ({ key: ++rowKey, date, shiftId: '', hours: '', personId: '', ...extra });
const MAX_DAYS = 31;

export default function BulkEntry({ s, u, busy, error, onSubmit, onClose, download }: any) {
  const myDepts = s.departments.filter((d: any) => writable(u, d.id));
  const [head, setHead] = useState({ fromDept: myDepts[0]?.id ?? '', toDept: s.departments.find((d: any) => d.id !== myDepts[0]?.id)?.id ?? '', realized: true, note: '' });
  const [rows, setRows] = useState<any[]>([]);
  const [sorgu, setSorgu] = useState('');
  const [pin, setPin] = useState<any>({ personIds: [], from: addDays(today(), -2), to: today(), shiftId: '', skipSunday: false });
  const limit = normalHours(s), [top, setTop] = useState(String(limit));
  const [copyDate, setCopyDate] = useState(today());
  const [localError, setLocalError] = useState(''), [skipped, setSkipped] = useState<string[]>([]), [matched, setMatched] = useState<string[]>([]);
  const loc = s.departments.find((d: any) => d.id === head.fromDept)?.locationId;
  const shifts = (s.shifts ?? []).filter((x: any) => x.active !== false && (!x.locationId || x.locationId === loc));
  const shiftOf = (id: string) => shifts.find((x: any) => x.id === id);
  // Bölüm değiştiren kişi eski bölümünde de listelenir; hangi günün kime ait olduğunu sunucu denetler (deptOn).
  const people = s.people.filter((p: any) => (p.active || p.leaveDate) && (p.deptId === head.fromDept || (p.deptHistory ?? []).some((h: any) => h.deptId === head.fromDept)));
  const set = (key: number, patch: any) => setRows(rows.map(r => r.key === key ? { ...r, ...patch } : r));

  const hoursOk = (v: any) => { const h = parseHours(v); return h > 0 && h <= 24; };
  // Çift giriş: aynı kişi, gün ve vardiya ikinci kez (alan bölüm tabloda tektir) ya da sistemde zaten kayıtlı.
  const twin = (r: any) => rows.some(x => x.key !== r.key && x.personId === r.personId && x.date === r.date && x.shiftId === r.shiftId);
  const existing = (r: any) => duplicateOf(s, r.personId, { date: r.date, shiftId: r.shiftId, toDept: head.toDept });
  const rowProblem = (r: any) => !r.personId ? '' : !r.date ? 'Tarih seçin' : !shiftOf(r.shiftId) ? 'Vardiya seçin' : !hoursOk(r.hours) ? 'Saat 0–24 arasında olmalı' : twin(r) ? 'Bu kişinin aynı gün ve vardiyada başka satırı var' : existing(r) ? 'Bu gün ve vardiyada zaten kaydı var (' + existing(r).code + ')' : '';
  // Satırın mesaisi: kişinin o günkü kayıtlı destekleri ve tablodaki önceki satırlarıyla birlikte normal süreyi aşan kısım.
  const overOf = (r: any) => {
    if (!r.personId || !r.date || !hoursOk(r.hours)) return 0;
    const saved = s.supports.filter((x: any) => isActive(x) && x.start.slice(0, 10) === r.date && x.personIds.includes(r.personId)).reduce((a: number, x: any) => a + personHours(x, r.personId), 0);
    const before = saved + rows.slice(0, rows.findIndex(x => x.key === r.key)).filter(x => x.personId === r.personId && x.date === r.date).reduce((a, x) => a + (parseHours(x.hours) || 0), 0);
    return Math.max(0, before + parseHours(r.hours) - limit) - Math.max(0, before - limit);
  };

  function applyPin() {
    setLocalError('');
    if (!pin.personIds.length) return setLocalError('Sabitlenecek en az bir kişi seçin.');
    if (!pin.from || !pin.to || pin.from > pin.to) return setLocalError('Tarih aralığını kontrol edin.');
    const days: string[] = [];
    for (let d = pin.from; d <= pin.to && days.length <= MAX_DAYS; d = addDays(d, 1)) if (!(pin.skipSunday && new Date(d + 'T00:00:00Z').getUTCDay() === 0)) days.push(d);
    if (days.length > MAX_DAYS) return setLocalError('En fazla ' + MAX_DAYS + ' gün seçilebilir.');
    if (!shiftOf(pin.shiftId)) return setLocalError('Vardiya seçin.');
    if (!hoursOk(top)) return setLocalError('Kişi başı destek saati 0–24 arasında olmalı.');
    const extra = { shiftId: pin.shiftId, hours: top };
    setRows([...rows.filter(r => r.personId), ...days.flatMap(d => pin.personIds.map((personId: string) => newRow(d, { ...extra, personId })))]);
  }
  function copyLastDay() {
    const mine = s.supports.filter((r: any) => r.fromDept === head.fromDept && isActive(r));
    if (!mine.length) return setLocalError('Bu bölümün kopyalanacak kaydı yok.');
    const last = mine.map((r: any) => r.start.slice(0, 10)).sort().at(-1);
    const copied = mine.filter((r: any) => r.start.slice(0, 10) === last).flatMap((r: any) => r.personIds.map((personId: string) => newRow(copyDate, { shiftId: r.shiftId ?? '', hours: String(Math.round(personHours(r, personId) * 100) / 100), personId })));
    setHead({ ...head, toDept: mine.find((r: any) => r.start.slice(0, 10) === last).toDept });
    setRows([...rows.filter(r => r.personId), ...copied]);
    setLocalError('');
  }
  async function fromExcel(f: File) {
    setLocalError(''); setSkipped([]); setMatched([]);
    try {
      // CSV ortak içe aktarma paketiyle (hücreler metin, kodlama denenir); SheetJS yalnız gerçek Excel dosyasında iner.
      const { headers, records, rowOffset, problems, notes } = await readImport(await f.arrayBuffer(), { kind: SUPPORT_FIELDS, maxRows: 300, loadXLSX: () => import('xlsx') });
      if (!records.length || records.length > 300) throw new Error('Dosya 1–300 satır içermeli.');
      const mapping: any = guessMapping(headers, SUPPORT_FIELDS);
      const missing = SUPPORT_FIELDS.filter(x => x.required && !mapping[x.key]).map(x => x.label);
      if (missing.length) throw new Error('Sütun bulunamadı: ' + missing.join(', ') + '. Şablondaki başlıkları kullanın.');
      const built = buildSupportRows(records, mapping, people, shifts, rowOffset, undefined, s.people);
      const parsed = built.rows, errors = [...problems, ...built.errors];
      // Hatalı satır geçerli satırları engellemez: geçerliler tabloya gelir, atlananlar listelenir (M63). Kayıt yine
      // "Onaya gönder"de topluca denetlenir.
      if (!parsed.length) throw new Error(errors.slice(0, 15).join('\n') || 'Dosyada alınacak satır yok.');
      setSkipped([...notes, ...errors]);
      setMatched(built.notes);
      setRows([...rows.filter(r => r.personId), ...parsed.map((p: any) => newRow(p.date, { ...p, hours: String(p.hours ?? limit) }))]);
    } catch (e: any) { setLocalError(importErrorText(e, 'Dosya 1–300 satır içermeli.')); }
  }
  function submit() {
    setLocalError('');
    const filled = rows.filter(r => r.personId);
    if (!filled.length) return setLocalError('En az bir satırda personel olmalı.');
    const bad = filled.map((r, i) => rowProblem(r) && 'Satır ' + (i + 1) + ': ' + rowProblem(r)).filter(Boolean);
    if (bad.length) return setLocalError(bad.slice(0, 15).join('\n'));
    const groups = new Map<string, any>();
    filled.forEach((r, i) => {
      const k = r.date + '|' + r.shiftId, t = shiftTimes(shiftOf(r.shiftId), r.date);
      // Başlamamış vardiya gerçekleşmiş olamaz; bitmiş vardiya planlanan olamaz.
      const realized = instant(t.end) <= new Date() || (head.realized && instant(t.start) <= new Date());
      if (!groups.has(k)) groups.set(k, { _row: i + 1, fromDept: head.fromDept, toDept: head.toDept, personIds: [], hours: {}, date: r.date, ...t, realized, shiftId: r.shiftId, note: head.note });
      groups.get(k).hours[r.personId] = parseHours(r.hours);
      groups.get(k).personIds.push(r.personId);
    });
    onSubmit([...groups.values()]);
  }
  const filled = rows.filter(r => r.personId);
  const groupsCount = new Set(filled.map(r => r.date + '|' + r.shiftId)).size;
  const total = filled.reduce((a, r) => a + (parseHours(r.hours) || 0), 0), over = filled.reduce((a, r) => a + overOf(r), 0);
  return <div className="modal-backdrop" onClick={() => !busy && onClose()}><section className="modal wide bulk" role="dialog" aria-modal="true" aria-label="Toplu destek girişi" onClick={e => e.stopPropagation()}>
    <header><div><span className="eyebrow">DESTEK MERKEZİ</span><h2>Toplu destek girişi</h2></div><button className="icon-button" aria-label="Kapat" onClick={onClose}><X size={19} /></button></header>
    <div className="modal-content">
      <div className="form-grid">
        <label>Destek veren bölüm<select value={head.fromDept} onChange={e => { setHead({ ...head, fromDept: e.target.value }); setRows([]); setPin({ ...pin, personIds: [] }); setSorgu(''); }}>{myDepts.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>Destek alan bölüm<select value={head.toDept} onChange={e => setHead({ ...head, toDept: e.target.value })}>{s.departments.filter((d: any) => d.id !== head.fromDept).map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>Kayıt türü<select value={head.realized ? '1' : '0'} onChange={e => setHead({ ...head, realized: e.target.value === '1' })}><option value="1">Gerçekleşen (başlamamış vardiya planlanan girilir)</option><option value="0">Planlanan</option></select></label>
        <label>Açıklama (tüm kayıtlara)<input value={head.note} maxLength={300} onChange={e => setHead({ ...head, note: e.target.value })} /></label>
      </div>

      <div className="pin-box">
        <div className="pin-title"><Pin size={15} /><strong>Kişileri sabitle, günleri seç</strong><span>Seçilen her kişi için seçilen her güne satır oluşur.</span></div>
        {people.length > ARAMA_ESIGI && <PersonSearch value={sorgu} onChange={setSorgu} />}
        <div className="pin-people">{(l => [...l.secili, ...l.diger])(secimListesi(people, pin.personIds, sorgu)).map((p: any) => <label key={p.id} className={pin.personIds.includes(p.id) ? 'checked' : ''}><input type="checkbox" checked={pin.personIds.includes(p.id)} onChange={e => setPin({ ...pin, personIds: e.target.checked ? [...pin.personIds, p.id] : pin.personIds.filter((x: string) => x !== p.id) })} />{p.name}<small>{p.code}</small></label>)}{!people.length && <span className="muted">Bu bölümde aktif personel yok.</span>}</div>
        <div className="pin-row">
          <label>Başlangıç<input type="date" value={pin.from} onChange={e => setPin({ ...pin, from: e.target.value })} /></label>
          <label>Bitiş<input type="date" value={pin.to} onChange={e => setPin({ ...pin, to: e.target.value })} /></label>
          <label>Vardiya<select value={pin.shiftId} onChange={e => setPin({ ...pin, shiftId: e.target.value })}><option value="">Vardiya seçin</option>{shifts.map((x: any) => <option key={x.id} value={x.id}>{x.name} · {x.start}–{x.end}</option>)}</select></label>
          <label>Kişi başı destek saati<input type="number" inputMode="decimal" step="any" min="0" max="24" value={top} onChange={e => setTop(e.target.value)} /></label>
          <label className="checkbox-line"><input type="checkbox" checked={pin.skipSunday} onChange={e => setPin({ ...pin, skipSunday: e.target.checked })} />Pazarları atla</label>
          <button className="button primary small" onClick={applyPin}><Plus size={14} />Satırları oluştur</button>
        </div>
      </div>

      <div className="bulk-tools">
        <span className="bulk-copy"><input type="date" aria-label="Kopyalanacak tarih" value={copyDate} onChange={e => setCopyDate(e.target.value)} /><button className="button small" onClick={copyLastDay}><Copy size={14} />Son günü bu tarihe kopyala</button></span>
        <label className="button small"><Upload size={14} />Excel'den doldur<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={e => { const f = e.target.files?.[0]; if (f) fromExcel(f); e.target.value = ''; }} /></label>
        <button className="button small" onClick={() => download(fileText('toplu-destek-sablon.xlsx', 'bulk-support-template.xlsx'), supportTemplateBook(supportTemplate(today(), shifts[0]?.id ?? ''), shifts))}><Download size={14} />Şablon</button>
        <button className="button small" onClick={() => setRows([...rows, newRow(rows.at(-1)?.date ?? today(), rows.at(-1) ? { shiftId: rows.at(-1).shiftId, hours: top } : { hours: top })])}><Plus size={14} />Boş satır</button>
        {rows.length > 0 && <button className="button small" disabled={!hoursOk(top) || rows.every(r => parseHours(r.hours) === parseHours(top))} onClick={() => setRows(rows.map(r => ({ ...r, hours: top })))}>{`${numText(parseHours(top), 2)} saati hepsine uygula`}</button>}
      </div>
      {rows.length > 0 ? <div className="table-scroll"><table className="bulk-table"><thead><tr><th>TARİH</th><th>VARDİYA</th><th>SAAT</th><th>PERSONEL</th><th><span className="sr-only">İşlemler</span></th></tr></thead><tbody>
        {rows.map(r => { const problem = rowProblem(r), o = overOf(r); return <tr key={r.key} className={problem ? 'row-problem' : ''}>
          <td><input type="date" value={r.date} onChange={e => set(r.key, { date: e.target.value })} /></td>
          <td><select value={r.shiftId} onChange={e => set(r.key, { shiftId: e.target.value })}><option value="">—</option>{shifts.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>
          <td><input type="number" inputMode="decimal" step="any" min="0" max="24" aria-label="Destek saati" value={r.hours} onChange={e => set(r.key, { hours: e.target.value })} />{o > 0 && <em className="over-tag">{`${numText(o, 2)} sa mesai`}</em>}</td>
          <td><select value={r.personId} onChange={e => set(r.key, { personId: e.target.value })}><option value="">Personel seçin</option>{people.map((p: any) => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}</select>{problem && <small>{problem}</small>}</td>
          <td className="row-actions"><button className="icon-button" aria-label="Satırı çoğalt" title="Satırı çoğalt" onClick={() => { const i = rows.findIndex(x => x.key === r.key); const c = [...rows]; c.splice(i + 1, 0, { ...r, key: ++rowKey, personId: '' }); setRows(c); }}><Copy size={15} /></button><button className="icon-button" aria-label="Satırı sil" onClick={() => setRows(rows.filter(x => x.key !== r.key))}><Trash2 size={15} /></button></td>
        </tr>; })}
      </tbody></table></div> : <div className="empty"><strong>Henüz satır yok.</strong><span>Kişileri sabitleyip günleri seçin, son günü kopyalayın veya Excel'den doldurun.</span></div>}
      {matched.length > 0 && <div className="alert" role="status" style={{ whiteSpace: 'pre-line' }}>{matched.slice(0, 15).join('\n')}{matched.length > 15 ? '\n…' : ''}</div>}
      {skipped.length > 0 && <div className="alert" role="status" style={{ whiteSpace: 'pre-line' }}>{`${skipped.length} satır alınmadı; düzeltip dosyayı yeniden yükleyebilir ya da satırı elle ekleyebilirsin.`}{'\n' + skipped.slice(0, 15).join('\n')}</div>}
    </div>
    {(localError || error) && <div className="alert danger form-hatasi" role="alert">{localError || error}</div>}
    <div className="modal-footer"><span className="muted">{`${filled.length} satır → ${groupsCount} destek kaydı (aynı tarih ve vardiyadaki kişiler tek kayıtta birleşir) · toplam ${numText(total, 2)} saat, mesai ${numText(over, 2)} saat.`} Tek satırda hata varsa hiçbiri kaydedilmez.</span><div className="detail-buttons">{rows.length > 0 && <button className="button" onClick={() => setRows([])}>Satırları temizle</button>}<button className="button" onClick={onClose}>Vazgeç</button><button className="button primary" disabled={busy || !filled.length} onClick={submit}>Onaya gönder</button></div></div>
  </section></div>;
}
