import { canDecide, normalHours, numText, overtimeIndex, personHours, timed, writable } from '../lib/domain.mjs';

const PAGE_SIZE = 50;
const field = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, ' ');
const line = values => values.map(field).join('\t');

export function accessResponse(data, requestUrl) {
  if (data.error) return line(['ERROR', data.error]);
  if (!data.state || !data.actor) return 'OK';
  const { state, actor } = data;
  const params = new URL(requestUrl, 'http://localhost').searchParams;
  const decidable = row => canDecide(actor,row);
  const records = state.supports.filter(row => params.get('view') !== 'inbox' || decidable(row));
  const pages = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const requested = Number(params.get('page'));
  const page = Math.max(1,Math.min(pages,Number.isSafeInteger(requested) ? requested : 1));
  const departments = new Map(state.departments.map(dept => [dept.id,dept.name]));
  const people = new Map(state.people.map(person => [person.id,person.name]));
  // Mesai kayıt ayrıntısında kişi başına gösterilir (21 Aralık 2026 kararı); yetkili görünümde r.overtime sunucudan gelir.
  const over = overtimeIndex(state);
  const hoursText = (row,id) => { const o = over.get(row.id+':'+id); return ' ('+numText(personHours(row,id),2)+' sa'+(o ? ', '+numText(o,2)+' sa mesai' : '')+')'; };
  // M satırının 8. alanı normal destek süresi: Access yeni kayıtta saati bununla doldurur.
  const rows = [line(['M',data.revision,actor.name,actor.role,page,pages,records.length,String(normalHours(state)).replace('.',',')])];
  // Vardiyalar (16 Aralık 2026 kararı): destek vardiya + kişi başı saatle girilir.
  for (const sh of state.shifts ?? []) if (sh.active !== false) rows.push(line(['S',sh.id,sh.name,sh.start,sh.end]));
  for (const dept of state.departments) rows.push(line(['D',dept.id,dept.name,writable(actor,dept.id)?1:0]));
  for (const person of state.people) {
    // Ayrılış tarihi girilmiş pasif kişi de listelenir: ayrılmadan önceki günleri girilebilir; sonrasını sunucu reddeder.
    if ((person.active || person.leaveDate) && writable(actor,person.deptId)) rows.push(line(['P',person.id,person.deptId,person.name]));
  }
  for (const row of records.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE)) {
    rows.push(line(['R',row.id,row.code,departments.get(row.fromDept),departments.get(row.toDept),
      row.start,row.end,row.status,decidable(row)?1:0,row.note,row.reason,
      row.personIds.map(id=>(people.get(id)??id)+(timed(row)?'':hoursText(row,id))).join(', '),row.realized?'1':'0',row.breakMinutes,
      row.shiftId ? (state.shifts ?? []).find(x=>x.id===row.shiftId)?.name ?? row.shiftId : '',timed(row)?'':'1']));
  }
  return rows.join('\n');
}
