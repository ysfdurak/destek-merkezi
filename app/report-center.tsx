// Rapor merkezi: hazır raporları seçilen filtreyle üretir; ekranda önizler, Excel'e aktarır veya yazdırır (PDF olarak kaydedilebilir).
import { saatDilimi } from '../lib/saat-dilimi.mjs';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, FileSpreadsheet, Files } from 'lucide-react';
import { REPORTS, buildReport, buildAll, SHEET_NAMES } from '../lib/reports.mjs';
import { rangeProblem } from '../lib/dashboard.mjs';
import { display, fileText, infoSheet } from '../lib/excel.mjs';
import { access, addDays, dateText, rankablePeople, today } from '../lib/domain.mjs';
import DeptPicker from './dept-picker';
import Suzgec from './suzgec';
import OrgFilter, { orgDeptSet } from './org-filter';
import { levels, plural, lower } from '../lib/org.mjs';

const FILE_EN: any = { ozet: 'summary', bolum: 'units', uyumsuz: 'mismatches', personel: 'staff', mesai: 'overtime', gecikme: 'entry-delay', liste: 'records' };

// print: yazdırma görünümü. Bölümün baskıda gizlenecek sütunları (printHide) atılır; çok sütunlu tablo küçük yazıyla
// ve satır kaydırarak A4 yatay sayfaya sığar (globals.css @media print, M18).
function ReportView({ report, print = false }: any) {
  return <div className="report-doc">
    <h2>{report.title}</h2><p className="report-sub">{report.subtitle}</p>
    {report.sections.map((sec: any) => {
      if (sec.excelOnly) return <p key={sec.title} className="footnote">{`${sec.title}: ${sec.rows.length} satır, yalnız Excel çıktısında.`}</p>;
      const keep = sec.columns.map((_: string, i: number) => i).filter((i: number) => !(print && sec.printHide?.includes(i)));
      return <section key={sec.title} className="report-section">
      <h3>{sec.title}</h3>
      {sec.rows.length ? <div className="table-scroll"><table className={print && keep.length > 10 ? 'wide' : undefined}><thead><tr>{keep.map((i: number) => <th key={i}>{sec.columns[i]}</th>)}</tr></thead><tbody>{sec.rows.map((r: any[], k: number) => <tr key={k}>{keep.map((j: number) => { const v = r[j]; return <td key={j}>{display(v)}</td>; })}</tr>)}</tbody></table></div> : <p className="muted">Seçili dönem ve filtrede kayıt yok.</p>}
      {sec.note && <p className="footnote">{sec.note}</p>}
      {print && sec.printNote && <p className="footnote">{sec.printNote}</p>}
    </section>; })}
  </div>;
}

// Excel: her bölüm ayrı sayfa. Sayfa adları en fazla 31 karakter ve benzersiz olmalı.
// info: ilk sayfa "Bilgi" (rapor, dönem, kapsam, oluşturan, zaman; M81).
export function toSheets(reports: any[], info?: any) {
  const sheets: any = {}, used = new Set<string>(['Bilgi']);
  if (info) sheets['Bilgi'] = infoSheet([['Rapor', reports.map(r => r.title).join(', ')], ['Dönem', reports[0]?.subtitle], ['Oluşturan', info.by], ['Oluşturma zamanı', info.at]]);
  for (const r of reports) for (const sec of r.sections) {
    let name = (sec.sheet ?? (SHEET_NAMES as any)[sec.title] ?? sec.title).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    for (let i = 2; used.has(name); i++) name = name.slice(0, 28) + ' ' + i;
    used.add(name);
    sheets[name] = { columns: sec.columns, rows: sec.rows };
  }
  return sheets;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// route: adresteki seçim ({ rapor, bas, bit }); onRoute seçim değişince adrese yazar (M17).
export default function ReportCenter({ s, u, idx, download, route = {}, onRoute }: any) {
  const [from, setFrom] = useState(DAY.test(route.bas ?? '') ? route.bas : addDays(today(), -6)), [to, setTo] = useState(DAY.test(route.bit ?? '') ? route.bit : today());
  const [loc, setLoc] = useState('all'), [deptSel, setDeptSel] = useState<string[]>([]), [shift, setShift] = useState('all');
  // Personel raporu kişi bazlı sıralamadır: rapor izleyicisine gösterilmez, bölüm yetkilisi yalnız kendi personelini görür (18 Ara)
  const reports = u.role === 'auditor' ? REPORTS.filter(r => r.id !== 'personel') : REPORTS;
  const rank = rankablePeople(s, u);
  const [kind, setKind] = useState(reports.some(r => r.id === route.rapor) ? route.rapor : 'ozet'), [printing, setPrinting] = useState<any[] | null>(null);
  const lv = levels(s), [org, setOrg] = useState({ level: 0, ids: [] as string[] }), [groupLevel, setGroupLevel] = useState(1);
  const orgSet = orgDeptSet(s, org);
  const visible = s.departments.filter((d: any) => access(u, d.id) && (loc === 'all' || d.locationId === loc) && (!orgSet || orgSet.has(d.id)));
  const filters = { from, to, deptIds: deptSel.length ? deptSel.filter(id => visible.some((d: any) => d.id === id)) : visible.map((d: any) => d.id), shiftId: shift, groupLevel: Math.min(groupLevel, lv.length), personIds: rank ? [...rank] : undefined };
  const rangeError = rangeProblem(from, to), valid = !rangeError && filters.deptIds.length > 0;
  const report = useMemo(() => valid ? buildReport(kind, s, filters, idx) : null, [s, kind, from, to, loc, deptSel.join(','), shift, org.level, org.ids.join(','), groupLevel]);
  const stamp = from + '_' + to;
  useEffect(() => { onRoute?.({ rapor: kind, bas: from, bit: to }); }, [kind, from, to]);

  const meta = () => ({ by: u.name, at: new Date().toLocaleString('tr-TR', { timeZone: saatDilimi(), day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) });
  function print(reports: any[]) {
    setPrinting(reports);
    // Yazdırma görünümü çizildikten sonra tarayıcının yazdır penceresi açılır; "PDF olarak kaydet" seçilebilir.
    setTimeout(() => { window.print(); setPrinting(null); }, 150);
  }
  return <>
    <section className="panel"><Suzgec className="dash-filters" ozet={dateText(from) + ' – ' + dateText(to)}
      sayi={[loc !== 'all', shift !== 'all', org.ids.length > 0, deptSel.length > 0, groupLevel > 1].filter(Boolean).length}>
      <label>Başlangıç<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
      <label>Bitiş<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
      <label>Lokasyon<select value={loc} onChange={e => { setLoc(e.target.value); setDeptSel([]); }}><option value="all">Tüm lokasyonlar</option>{s.locations.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <OrgFilter s={s} value={org} onChange={(v: any) => { setOrg(v); setDeptSel([]); }} />
      <DeptPicker label={lv[0]} allText={'Tüm ' + lower(plural(lv[0]))} departments={visible} locations={s.locations} value={deptSel} onChange={setDeptSel} />
      {lv.length > 1 && <label>Gruplama düzeyi<select value={Math.min(groupLevel, lv.length)} onChange={e => setGroupLevel(+e.target.value)}>{lv.map((n: string, i: number) => <option key={i} value={i + 1}>{n}</option>)}</select></label>}
      {(s.shifts ?? []).length > 0 && <label>Vardiya<select value={shift} onChange={e => setShift(e.target.value)}><option value="all">Tüm vardiyalar</option>{s.shifts.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">Vardiyasız</option></select></label>}
      <div className="dash-quick">{[[7, 'Son 7 gün'], [30, 'Son 30 gün']].map(([n, t]: any) => <button key={n} className="button small" onClick={() => { setFrom(addDays(today(), -(n - 1))); setTo(today()); }}>{t}</button>)}{rangeError && <span className="footnote" role="status">{rangeError}</span>}<button className="button small" onClick={() => { const t = today(); setFrom(t.slice(0, 8) + '01'); setTo(t); }}>Bu ay</button></div>
    </Suzgec></section>
    <div className="report-cards">{reports.map(r => <button key={r.id} className={'report-card' + (kind === r.id ? ' selected' : '')} onClick={() => setKind(r.id)}><FileSpreadsheet size={18} /><strong>{r.name}</strong><span>{r.description}</span></button>)}</div>
    <section className="panel">
      <div className="panel-head"><div><h2>Önizleme</h2><p>Seçili rapor, yukarıdaki filtrelerle</p></div>
        <div className="detail-buttons">
          <button className="button" disabled={!report} onClick={() => download(fileText('rapor-' + (kind === 'bolum' ? 'birim' : kind), 'report-' + (FILE_EN[kind] ?? kind)) + '-' + stamp + '.xlsx', toSheets([report], meta()))}><Download size={15} />Excel'e aktar</button>
          <button className="button" disabled={!report} onClick={() => print([report])}><Printer size={15} />Yazdır / PDF</button>
          <button className="button primary" disabled={!valid} onClick={() => download(fileText('destek-raporlari-', 'support-reports-') + stamp + '.xlsx', toSheets(buildAll(s, filters, idx).filter((x: any) => reports.some(r => r.id === x.kind)), meta()))}><Files size={15} />Tümünü Excel'e aktar</button>
          <button className="button" disabled={!valid} onClick={() => print(buildAll(s, filters, idx).filter((x: any) => reports.some(r => r.id === x.kind)))}><Printer size={15} />Tümünü yazdır</button>
        </div></div>
      <div className="panel-pad">{report ? <ReportView report={report} /> : <div className="empty"><strong>Geçerli bir tarih aralığı ve bölüm seçin.</strong></div>}</div>
    </section>
    {printing && createPortal(<div className="print-root"><div className="print-head"><strong>Destek Merkezi</strong><span>Oluşturma: {new Date().toLocaleString('tr-TR', { timeZone: saatDilimi(), day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {u.name}</span></div>{printing.map((r: any) => <ReportView key={r.kind} report={r} print />)}</div>, document.body)}
  </>;
}
