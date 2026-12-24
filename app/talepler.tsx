// Destek talepleri: ihtiyacı olan bölüm kaç kişi istediğini yazar, bölümler kendi personelinden gönderir (lib/talep.mjs).
import React from 'react';
import { ArrowRight, Megaphone } from 'lucide-react';
import { today, addDays, writable } from '../lib/domain.mjs';
import { TALEP_EN_FAZLA, gonderebilir, gonderilen, kalan, talepDurumu } from '../lib/talep.mjs';

const DURUM: any = { acik: ['pending', 'Kişi bekliyor'], karsilandi: ['approved', 'Karşılandı'], gecti: ['rejected', 'Eksik kaldı'], kapandi: ['rejected', 'Kapatıldı'] };

export function talepProblem(f: any) {
  if (!f.toDept) return 'Desteğe ihtiyacı olan bölümü seçin.';
  if (!f.date) return 'Tarih seçin.';
  if (!f.shiftId) return 'Vardiya seçin.';
  const n = Number(f.count);
  if (!(Number.isInteger(n) && n >= 1 && n <= TALEP_EN_FAZLA)) return `Kişi sayısı 1–${TALEP_EN_FAZLA} arasında tam sayı olmalı.`;
  return '';
}

export function TalepForm({ s, u, form, setForm, L1, onSubmit }: any) {
  const old = form.id && (s.requests || []).find((q: any) => q.id === form.id), gelen = old ? gonderilen(s, old) : 0;
  const depts = s.departments.filter((d: any) => d.active !== false), from = form.fromDepts || [];
  const loc = s.departments.find((d: any) => d.id === form.toDept)?.locationId;
  const shifts = (s.shifts || []).filter((x: any) => x.active !== false && (!x.locationId || !loc || x.locationId === loc));
  return <form id="modalform" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
    {gelen > 0 && <p className="footnote" role="status">{`Bu talebe ${gelen} kişi gönderildi: bölüm, tarih ve vardiya değişmez; sayı ${gelen} altına inemez.`}</p>}
    <div className="form-grid">
      <label>{`Desteğe ihtiyacı olan ${L1.toLocaleLowerCase('tr')}`}<select required disabled={gelen > 0} value={form.toDept} onChange={e => setForm({ ...form, toDept: e.target.value, fromDepts: from.filter((d: string) => d !== e.target.value) })}><option value="">Bölüm seçin</option>{depts.filter((d: any) => writable(u, d.id)).map((d: any) => <option key={d.id} value={d.id}>{d.name} · {d.locationId}</option>)}</select></label>
      <label>Kaç kişi lazım?<input required type="number" inputMode="numeric" min={Math.max(1, gelen)} max={TALEP_EN_FAZLA} step="1" value={form.count} onChange={e => setForm({ ...form, count: e.target.value })} /></label>
      <label>Tarih<input required disabled={gelen > 0} type="date" min={today()} max={addDays(today(), 60)} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
      <label>Vardiya<select required disabled={gelen > 0} value={form.shiftId} onChange={e => setForm({ ...form, shiftId: e.target.value })}><option value="">Vardiya seçin</option>{shifts.map((x: any) => <option key={x.id} value={x.id}>{x.name} · {x.start}–{x.end}</option>)}</select></label>
    </div>
    <fieldset className="talep-kimden"><legend>Kimden isteniyor?</legend><p className="footnote">Hiçbirini seçmezsen bütün bölümler görür. Gönderilenlerin toplamı istenen sayıyı aşamaz.</p>
      <div>{depts.filter((d: any) => d.id !== form.toDept).map((d: any) => <label key={d.id}><input type="checkbox" checked={from.includes(d.id)} onChange={e => setForm({ ...form, fromDepts: e.target.checked ? [...from, d.id] : from.filter((x: string) => x !== d.id) })} />{d.name}</label>)}</div></fieldset>
    <label>Açıklama (isteğe bağlı)<textarea rows={2} maxLength={500} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Ne iş yapılacak, nerede bekleniyor?" /></label>
  </form>;
}

export default function Talepler({ s, u, busy, deptName, shiftName, dateLabel, open, onSend, onClose }: any) {
  const [hepsi, setHepsi] = React.useState(false), [adet, setAdet] = React.useState(30);
  const list = (s.requests || []).map((q: any) => ({ q, d: talepDurumu(s, q) }));
  const acik = list.filter((x: any) => x.d === 'acik').sort((a: any, b: any) => a.q.date.localeCompare(b.q.date) || a.q.code.localeCompare(b.q.code));
  const biten = list.filter((x: any) => x.d !== 'acik').sort((a: any, b: any) => b.q.date.localeCompare(a.q.date));
  const rows = hepsi ? biten : acik;
  return <>
    <div className="sub-tabs"><button className={hepsi ? '' : 'selected'} onClick={() => setHepsi(false)}>Kişi bekleyen <b>{acik.length}</b></button><button className={hepsi ? 'selected' : ''} onClick={() => setHepsi(true)}>Karşılanan ve biten <b>{biten.length}</b></button></div>
    {rows.length ? <div className="talep-liste">{rows.slice(0, adet).map(({ q, d }: any) => {
      const gelen = gonderilen(s, q), eksik = kalan(s, q), benim = writable(u, q.toDept), gonderir = d === 'acik' && s.departments.some((x: any) => writable(u, x.id) && gonderebilir(q, x.id));
      return <section className="panel talep" key={q.id}>
        <div className="approval-top"><span className="code">{q.code}</span><span className={'badge ' + DURUM[d][0]}><i />{DURUM[d][1]}</span><span className="muted">{dateLabel(q.date)} · {`${shiftName(q.shiftId)} vardiyası`}</span></div>
        <h2>{deptName(q.toDept)}: {q.count} kişi</h2>
        <div className="talep-cubuk" role="img" aria-label={`${q.count} kişiden ${gelen} kişi gönderildi`}><div style={{ width: Math.min(100, gelen / q.count * 100) + '%' }} /></div>
        <p><strong>{`${gelen} / ${q.count} kişi gönderildi`}</strong>{eksik > 0 && ` · ${eksik} kişi eksik`}<br /><span className="muted">{q.fromDepts?.length ? 'İstenen bölümler: ' + q.fromDepts.map(deptName).join(', ') : 'Bütün bölümler gönderebilir'}</span></p>
        {q.note && <p>{q.note}</p>}
        {(gonderir || (benim && !q.closed)) && <div className="approval-actions"><div>{benim && !q.closed && d !== 'gecti' && <button className="button small" disabled={busy} onClick={() => open('request', { ...q, count: String(q.count) })}>Düzenle</button>}{benim && !q.closed && d === 'acik' && <button className="button small" disabled={busy} onClick={() => onClose(q)}>Talebi kapat</button>}</div>{gonderir && <button className="button primary" disabled={busy} onClick={() => onSend(q)}>Kişi gönder<ArrowRight size={15} /></button>}</div>}
      </section>;
    })}{rows.length > adet && <button className="button" onClick={() => setAdet(adet + 60)}>Daha fazla göster</button>}</div>
      : <section className="panel"><div className="empty"><Megaphone size={28} /><strong>{hepsi ? 'Biten talep yok.' : 'Kişi bekleyen talep yok.'}</strong><span>{hepsi ? 'Karşılanan, kapatılan ve günü geçen talepler burada kalır.' : 'Desteğe ihtiyacın olduğunda kişi seçmeden yalnız sayıyı yaz; bölümler kendi personelinden gönderir.'}</span></div></section>}
  </>;
}
