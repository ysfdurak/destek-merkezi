// Destek kaydı formu. Sahada "kaçtan kaça" bilgisi yoktur: hangi gün, hangi vardiyada, kim kaç saat destek verdi yazılır.
// Seçilen kişi üstteki saatle (varsayılan normal süre, 7,5) gelir; "Hepsine uygula" seçili herkesi eşitler, kişinin
// saati tek tek de değiştirilebilir. Normal süreyi aşan kısım mesaidir ve ayrı izlenir.
import { gonderebilir, gonderilen, kalan } from '../lib/talep.mjs';
import React, { useState } from 'react';
import { TriangleAlert, UsersRound } from 'lucide-react';
import PersonSearch, { ARAMA_ESIGI } from './person-search';
import { lower } from '../lib/org.mjs';
import { attendanceNote, availableOn, dateText, deptOn, instant, issues, today, keepsApproval, warnings, normalHours, numText, secimListesi, otherHours, parseHours, personHours, duplicateOf, shiftTimes, timed, unchangedResubmit, whenText, writable } from '../lib/domain.mjs';

/** Formun başlangıç değeri. Eski kayıtta kişi saatleri kayıttaki süreden gelir. */
export function supportValue(s: any, r: any, fromDept = '') {
  const top = String(normalHours(s));
  if (!r) return { fromDept, toDept: '', personIds: [], date: '', start: '', end: '', breakMinutes: 0, realized: false, note: '', shiftId: null, hours: {}, top };
  const hours = r.hours || r.shiftId ? Object.fromEntries(r.personIds.map((id: string) => [id, String(Math.round(personHours(r, id) * 100) / 100)])) : null;
  return withType({ ...r, date: r.start.slice(0, 10), hours, top });
}
// Saat bilinmediği için vardiya sürerken kaydın türünü kullanıcı seçer; başlamamış ve bitmiş vardiyada tür bellidir.
const started = (f: any) => !!f.start && instant(f.hours ? f.start : f.end) <= new Date();
const ended = (f: any) => !!f.end && instant(f.end) <= new Date();
const withType = (f: any) => ({ ...f, realized: ended(f) || (started(f) && !!f.realized) });

export function supportProblem(s: any, f: any) {
  if (!f.fromDept || !f.toDept) return 'Destek veren ve alan bölümü seçin.';
  if (f.fromDept === f.toDept) return 'Destek veren ve alan bölüm farklı olmalı.';
  const q = f.requestId && (s.requests || []).find((x: any) => x.id === f.requestId);
  if (q && f.personIds?.length > kalan(s, q, f.id)) return `${q.code} için ${q.count} kişi istendi; en çok ${kalan(s, q, f.id)} kişi daha gönderilebilir.`;
  if (f.hours && !f.date) return 'Tarih seçin.';
  if (f.hours && !f.shiftId) return 'Vardiya seçin.';
  if (!f.personIds?.length) return 'En az bir personel seçin.';
  for (const id of f.personIds) {
    const name = s.people.find((x: any) => x.id === id)?.name ?? 'Personel';
    if (f.hours) { const h = parseHours(f.hours[id]); if (!(h > 0 && h <= 24)) return `${name} için destek saati 0'dan büyük, en çok 24 olmalı.`; }
    const twin = f.hours && duplicateOf(s, id, { date: f.date, shiftId: f.shiftId, toDept: f.toDept }, f.id);
    if (twin) return `${name} için bu gün, bu vardiyada aynı bölüme destek zaten girilmiş (${twin.code}). Saati değişecekse o kaydı düzenleyin.`;
  }
  return '';
}

export default function SupportForm({ s, u, form, setForm, original, L1, onSubmit }: any) {
  const loc = (id: string) => s.departments.find((d: any) => d.id === id)?.locationId;
  const shiftsOf = (dept: string) => (s.shifts || []).filter((x: any) => (x.active !== false || x.id === form.shiftId) && (!x.locationId || x.locationId === loc(dept)));
  const shifts = shiftsOf(form.fromDept), people = s.people.filter((p: any) => availableOn(p, form.date || today()) && deptOn(p, form.date || today()) === form.fromDept);
  // Tarih ya da vardiya değişince vardiya penceresi yeniden kurulur (kayıt türü ve dönem denetimi buna bakar).
  const place = (patch: any) => {
    const f = { ...form, ...patch }, sh = (s.shifts || []).find((x: any) => x.id === f.shiftId);
    setForm(withType(sh && f.date ? { ...f, ...shiftTimes(sh, f.date) } : { ...f, start: '', end: '' }));
  };
  const limit = normalHours(s), hoursOf = (id: string) => form.hours ? parseHours(form.hours[id]) || 0 : personHours(form, id);
  const overOf = (id: string) => { const before = otherHours(s, form, id); return Math.max(0, before + hoursOf(id) - limit) - Math.max(0, before - limit); };
  const toggle = (id: string, on: boolean) => {
    const hours = { ...form.hours };
    if (on) hours[id] = form.top; else delete hours[id];
    setForm({ ...form, personIds: on ? [...form.personIds, id] : form.personIds.filter((x: string) => x !== id), ...(form.hours ? { hours } : {}) });
  };
  const applyAll = () => setForm({ ...form, hours: Object.fromEntries(form.personIds.map((id: string) => [id, form.top])) });
  const topBad = !(parseHours(form.top) > 0 && parseHours(form.top) <= 24);
  const differs = !!form.hours && form.personIds.some((id: string) => parseHours(form.hours[id]) !== parseHours(form.top));
  const total = form.personIds.reduce((a: number, id: string) => a + hoursOf(id), 0), over = form.personIds.reduce((a: number, id: string) => a + overOf(id), 0);
  const [sorgu, setSorgu] = useState(''), liste = secimListesi(people, form.personIds, sorgu);
  const ready = !!form.start, view = { ...form, hours: form.hours ? Object.fromEntries(form.personIds.map((id: string) => [id, hoursOf(id)])) : null };
  const notes = ready ? issues(s, view) : [], labor = ready ? warnings(s, view) : [];
  const q = form.requestId ? (s.requests || []).find((x: any) => x.id === form.requestId) : null, yer = q ? kalan(s, q, form.id) : 0;
  return <form id="modalform" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
    {q && <div className={'inline-warning' + (form.personIds.length > yer ? '' : ' bilgi')} role="status"><UsersRound size={15} /><span>{`${q.code}: ${q.count} kişi istendi, ${gonderilen(s, q, form.id)} kişi gönderildi. En çok ${yer} kişi seç; ${form.personIds.length} seçili.`}</span></div>}
    <div className="form-grid">
      <label>{'Destek veren ' + lower(L1)}<select required value={form.fromDept} onChange={e => { const f = e.target.value; const keep = shiftsOf(f).some((x: any) => x.id === form.shiftId); setSorgu(''); place({ fromDept: f, personIds: [], ...(form.hours ? { hours: {} } : {}), toDept: form.toDept === f && !q ? '' : form.toDept, ...(form.hours && !keep && !q ? { shiftId: null } : {}) }); }}><option value="">Bölüm seçin</option>{s.departments.filter((d: any) => writable(u, d.id) && (!q || gonderebilir(q, d.id))).map((d: any) => <option key={d.id} value={d.id}>{d.name} · {d.locationId}</option>)}</select></label>
      <label>{'Destek alan ' + lower(L1)}<select required disabled={!!q} value={form.toDept} onChange={e => setForm({ ...form, toDept: e.target.value })}><option value="">Bölüm seçin</option>{s.departments.filter((d: any) => d.id !== form.fromDept).map((d: any) => <option key={d.id} value={d.id}>{d.name} · {d.locationId}</option>)}</select></label>
      {form.hours ? <>
        <label>Tarih<input required disabled={!!q} type="date" value={form.date} onChange={e => place({ date: e.target.value })} /></label>
        <label>Vardiya<select required disabled={!!q} value={form.shiftId || ''} onChange={e => place({ shiftId: e.target.value || null })}><option value="">Vardiya seçin</option>{shifts.map((x: any) => <option key={x.id} value={x.id}>{x.name} · {x.start}–{x.end}</option>)}</select></label>
        {!shifts.length && <p className="footnote">Tanımlı vardiya yok. Yönetici, Tanımlar ve kullanıcılar ekranından vardiya ekleyebilir.</p>}
      </> : <div className="shift-fixed"><strong>{dateText(form.date)} · {whenText(form)}</strong><span>Saat aralığıyla girilmiş eski kayıt.</span><button type="button" className="button small" onClick={() => setForm({ ...form, hours: Object.fromEntries(form.personIds.map((id: string) => [id, String(Math.round(personHours(form, id) * 100) / 100)])) })}>Vardiya ve saate çevir</button></div>}
      <label>Kayıt türü<select value={form.realized ? 'actual' : 'plan'} onChange={e => setForm({ ...form, realized: e.target.value === 'actual' })}><option value="actual" disabled={!started(form)}>Gerçekleşen destek</option><option value="plan" disabled={ended(form)}>Planlanan destek</option></select></label>
    </div>
    <label className="field-label">Destek veren personeller <span>{form.personIds.length} seçildi</span></label>
    {form.hours && <div className="hours-all"><label>Kişi başı destek saati<input type="number" inputMode="decimal" step="any" min="0" max="24" value={form.top} onChange={e => setForm({ ...form, top: e.target.value })} /></label><button type="button" className="button small" disabled={topBad || !differs} onClick={applyAll}>Hepsine uygula</button><span role="status">{form.personIds.length > 0 && differs ? 'Bazı kişilerin saati farklı.' : 'Seçtiğin kişiye bu saat yazılır.'}</span></div>}
    {people.length > ARAMA_ESIGI && <PersonSearch value={sorgu} onChange={setSorgu} />}
    <div className="person-picker">{!form.fromDept && <p className="footnote">Önce destek veren bölümü seçin.</p>}{[...liste.secili, ...liste.diger].map((p: any) => { const on = form.personIds.includes(p.id), o = on && ready ? overOf(p.id) : 0; const other = o > 0 ? otherHours(s, form, p.id) : 0; return <div className={'person-item' + (on ? ' checked' : '')} key={p.id}><label><input type="checkbox" checked={on} onChange={e => toggle(p.id, e.target.checked)} /><span className="avatar">{p.name.split(' ').map((n: string) => n[0]).join('')}</span><span>{p.name}<small>Sicil {p.code}</small>{(() => { const a = attendanceNote(s, p.id, form.date); return a ? <em className={'att-tag ' + a.code}>{a.text}</em> : null; })()}</span></label>{on && form.hours && <span className="person-hours"><input type="number" inputMode="decimal" step="any" min="0" max="24" required aria-label={`${p.name} destek saati`} value={form.hours[p.id] ?? ''} onChange={e => setForm({ ...form, hours: { ...form.hours, [p.id]: e.target.value } })} /> sa</span>}{o > 0 && <span className="person-over">{other > 0 && <small>{`O gün ${numText(other, 2)} sa desteği daha var`}</small>}<em className="over-tag">{`${numText(o, 2)} sa mesai`}</em></span>}</div>; })}{people.length > ARAMA_ESIGI && !liste.diger.length && !!sorgu.trim() && <p className="footnote" role="status">Bu aramaya uyan başka personel yok.</p>}</div>
    <label>Açıklama<textarea rows={3} maxLength={1000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Destek ihtiyacını veya çalışma bilgisini yaz…" /></label>
    <div className="calculation"><UsersRound size={21} /><div><strong>{`${form.personIds.length} kişi · toplam ${numText(total, 2)} saat`}</strong><span>{over > 0 ? `${numText(over, 2)} saati mesai` : 'Mesai yok'}</span></div><span>Karşı bölüm onayından sonra kesinleşir</span></div>
    {notes.length > 0 && <div className="inline-warning"><TriangleAlert size={17} />{notes.map((i: any) => i.name + ': ' + i.message).join(' · ')}</div>}
    {labor.length > 0 && <div className="inline-warning" role="status"><TriangleAlert size={15} /><span>{labor.map((i: any) => i.name + ': ' + i.message).join(' · ')}</span></div>}
    <p className="footnote">{`Bir kişinin gün içindeki destek toplamı ${numText(limit, 2)} saati aşarsa aşan kısım mesai sayılır. ${s.settings.entryBackDays ?? 7} günden eski tarihler için yöneticinin dönem açması gerekir.`}{s.settings.weeklyClose ? ' Haftalık kapanıştan sonra önceki haftalar da kilitlenir.' : ''} {keepsApproval(original, form) ? 'Saatler, kişiler ve bölümler aynı: onay korunur.' : 'Değiştirilen kayıt yeniden onaya gönderilir.'}</p>
    {unchangedResubmit(original, form) && <p className="footnote" role="status">Henüz bir alan değiştirilmedi; kayıt olduğu gibi kalır.</p>}
  </form>;
}
