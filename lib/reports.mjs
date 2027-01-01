// Rapor merkezi: hazır raporlar. Her rapor { title, sections: [{ title, note?, columns, rows }] } döndürür.
// Aynı çıktı ekranda tablo, Excel'de sayfa, yazdırmada (PDF) bölüm olarak gösterilir.
import { attendanceIndex, isActive, mismatches, normalHours, numText, overtimeIndex, overtimeOf, personHours, timed, totalHours, whenText, dateText, today as localDay } from './domain.mjs';
import { dashboard, analytics, scopeSupports, supportClass } from './dashboard.mjs';
import { levels, levelName, rollup, ancestorAt, pathNames, plural, lower } from './org.mjs';
import { asDate, asPercent } from './excel.mjs';

export const REPORTS = [
  { id: 'ozet', name: 'Dönem özeti', description: 'Kayıt sayıları, günlük dağılım ve vardiya' },
  { id: 'bolum', name: 'Birim raporu', description: 'Seçilen düzeyde (bölüm, müdürlük…) verilen/alınan destek ve veren–alan matrisi' },
  { id: 'uyumsuz', name: 'Uyumsuz destek raporu', description: 'Puantajla çelişen kayıtlar, türü ve durumu' },
  { id: 'personel', name: 'Personel raporu', description: 'Kim kaç kez, kaç gün, hangi bölümlere destek verdi' },
  { id: 'mesai', name: 'Mesaili destek raporu', description: 'Günlük normal süreyi aşan destek: kim, hangi gün, kaç saat' },
  { id: 'gecikme', name: 'Giriş gecikmesi ve onay süresi', description: 'Kayıtların kaç gün sonra girildiği, kaç saatte onaylandığı' },
  { id: 'liste', name: 'Destek kayıt listesi', description: 'Filtreye uyan tüm kayıtlar, ayrıntılı' }
];

const STATUS = { pending: 'Onay bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
const CLASS = { final: 'Kesinleşen', pending: 'Onay bekliyor', planned: 'Planlanan', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
const CODE = { absent: 'İşe gelmediği gün', outside: 'Puantaj saatleri dışında', exceeds: 'Çalışma süresini aşan', shift: 'Farklı vardiya' };
const r1 = x => x == null ? '' : Math.round(x * 10) / 10;
// Tarih, saat, süre ve yüzde tür bilgisiyle taşınır: ekranda metin, Excel'de gerçek tarih/sayı hücresi (M23, lib/excel.mjs).
const pct = x => x == null ? '' : asPercent(x);

// filters: { from, to, deptIds (1. düzey), shiftId, groupLevel (1 = en alt düzey) }
export function buildReport(kind, base, filters, index = attendanceIndex(base)) {
  const level = Math.min(Math.max(1, Number(filters.groupLevel ?? 1)), levels(base).length);
  const G = levelName(base, level), U = levelName(base, 1);
  const baseDepts = filters.deptIds?.length ? filters.deptIds : base.departments.map(d => d.id);
  // Önce 1. düzey filtre uygulanır, sonra kayıtlar seçilen düzeye toplanır.
  const scoped = { ...base, supports: base.supports.filter(r => baseDepts.includes(r.fromDept) || baseDepts.includes(r.toDept)) };
  const s = rollup(scoped, level);
  filters = { ...filters, deptIds: [...new Set(baseDepts.map(id => level > 1 ? (ancestorAt(base, id, level) ?? '__none__') : id))] };
  const deptName = id => s.departments.find(d => d.id === id)?.name ?? id;
  const personName = id => s.people.find(p => p.id === id)?.name ?? id;
  const shiftName = id => s.shifts?.find(x => x.id === id)?.name ?? '';
  const depts = filters.deptIds?.length ? filters.deptIds : s.departments.map(d => d.id);
  const subtitle = [dateText(filters.from) + ' – ' + dateText(filters.to), (baseDepts.length === base.departments.length ? 'Tüm ' + lower(plural(U)) : baseDepts.length <= 6 ? baseDepts.map(id => base.departments.find(d => d.id === id)?.name ?? id).join(', ') : baseDepts.length + ' ' + lower(U)) + (level > 1 ? ' · ' + G + ' düzeyinde' : ''), filters.shiftId && filters.shiftId !== 'all' ? (filters.shiftId === 'none' ? 'Vardiyasız' : shiftName(filters.shiftId) + ' vardiyası') : 'Tüm vardiyalar'].join(' · ');
  const list = scopeSupports(s, filters);
  const d = dashboard({ ...s, supports: list }, { from: filters.from, to: filters.to, deptIds: depts }, index);
  const a = analytics(s, filters, index);
  // Kartta "Birim raporu", önizlemede "Bölüm raporu" yazıyordu (M42): tek ad; düzey alt başlıkta.
  const title = REPORTS.find(r => r.id === kind)?.name ?? 'Rapor';
  const over = overtimeIndex(base), hours = x => Math.round(x * 100) / 100;
  const when = r => shiftName(r.shiftId) || (timed(r) ? whenText(r) : '');
  const sum = (rows, f) => hours(rows.reduce((n, r) => n + f(r), 0));
  const isFinal = r => supportClass(s, r, index) === 'final';
  const out = { kind, title, subtitle, sections: [] };
  // Excel sayfa adı her bölümde açıkça verilir (en fazla 31 karakter). Başlık İngilizce arayüzde çevrildiği için
  // SHEET_NAMES (Türkçe anahtar) tutmuyor, sayfa adı başlığın 31 karakterde kesilmiş hâli oluyordu (M36).
  const add = (title, columns, rows, note, sheet) => out.sections.push({ title, columns, rows, note, sheet: String(sheet ?? SHEET_NAMES[title] ?? title).slice(0, 31) });

  if (kind === 'ozet') {
    add('Özet', ['Gösterge', 'Değer'], [
      ['Toplam destek kaydı', d.kpi.total], ['Kesinleşen (onaylı ve gerçekleşen)', d.kpi.final], ['Onay bekleyen', d.kpi.pending],
      ['Planlanan', d.kpi.planned], ['Reddedilen', d.count.rejected], ['İptal / geri çekilen', d.count.cancelled],
      ['Mesai saati (kesinleşen)', sum(list.filter(isFinal), r => overtimeOf(over, r))],
      ['Destek veren kişi (kesinleşen)', d.kpi.people], ['Ret oranı', pct(d.kpi.rejectRate)],
      ['Uyumsuz destek (açık)', d.mismatch.open], ['Uyumsuz destek (toplam)', d.mismatch.count],
      ['Ortalama giriş gecikmesi (gün)', r1(a.delay.average)], ['Ortalama onay süresi (saat)', r1(a.approval.averageHours)]
    ], undefined, 'Özet');
    // Günlük sütun ret ve iptal dışındaki bütün kayıtların kişisini sayar; Özet'teki "(kesinleşen)" ile aynı adı taşıyordu (M40).
    add('Güne göre', ['Tarih', 'Toplam', 'Kesinleşen', 'Onay bekleyen', 'Planlanan', 'Reddedilen', 'İptal', 'Destek veren kişi (ret ve iptal hariç)'],
      dashboard({ ...s, supports: list }, { from: filters.from, to: filters.to, deptIds: depts, grain: 'day' }, index).series.filter(p => p.total).map(p => [asDate(p.from), p.total, p.final, p.pending, p.planned, p.rejected, p.cancelled, p.people]), undefined, 'Günlük');
    add('Vardiyaya göre', ['Vardiya', 'Kayıt (iptal/ret hariç)', 'Kesinleşen'], a.shifts.map(x => [x.name, x.total, x.final]), undefined, 'Vardiya');
  }
  if (kind === 'bolum') {
    add(G + ' bazında destek', [G, 'Verilen (kesinleşen)', 'Alınan (kesinleşen)', 'Destek veren kişi', 'Onay bekleyen (veren)', 'Onay bekleyen (alan)', 'Reddedilen (veren)', 'Reddedilen (alan)', 'İptal (veren)', 'İptal (alan)'],
      d.byDept.map(x => [deptName(x.deptId), x.givenFinal, x.receivedFinal, x.people, x.given.pending, x.received.pending, x.given.rejected, x.received.rejected, x.given.cancelled, x.received.cancelled]),
      (level > 1 ? 'Aynı ' + lower(G) + ' içindeki ' + lower(plural(U)) + ' arasındaki destek hem verilen hem alınan olarak sayılır.' + ' ' : '')
        + 'Veren sütunları birimin gönderdiği, alan sütunları birime gelen desteği sayar; her kayıt veren tarafta bir, alan tarafta bir kez sayılır.', plural(G).slice(0, 31));
    add('Veren → alan (kesinleşen kayıt)', ['Veren \\ Alan', ...d.matrixDepts.map(deptName), 'Toplam'],
      d.matrixDepts.map(f => { const row = d.matrixDepts.map(t => d.matrix[f]?.[t] ?? 0); return [deptName(f), ...row, row.reduce((x, y) => x + y, 0)]; }), undefined, 'Veren-alan matrisi');
    add('Uyumsuz destek (' + lower(G) + ' bazında)', [G, 'Uyumsuz kayıt'], d.mismatch.byDept.map(x => [deptName(x.deptId), x.count]), undefined, 'Uyumsuz - ' + lower(G).slice(0, 20));
  }
  if (kind === 'uyumsuz') {
    // Uyumsuz destekler ekranı ve dönem özetiyle aynı kural: reddedilen ve geri çekilen kayıt uyumsuzluk sayılmaz
    // (hiçbir hesaba girmez); uyumsuzluk nedeniyle iptal edilen ayrıca "İptal edildi" olarak listelenir (M30).
    const rows = list.map(r => ({ r, m: mismatches(s, r, index) })).filter(x => (isActive(x.r) && x.m.length) || (x.r.status === 'cancelled' && x.r.cancelKind === 'mismatch'));
    add('Türe göre', ['Uyumsuzluk türü', 'Kayıt'], Object.entries(CODE).map(([k, n]) => [n, rows.filter(x => isActive(x.r) && x.m.some(i => i.code === k)).length]), undefined, 'Uyumsuz - tür');
    add('Kayıtlar', ['Kayıt', 'Tarih', 'Vardiya', 'Veren', 'Alan', 'Personel', 'Uyumsuzluk', 'Durum', 'İnceleme / iptal notu'],
      rows.map(({ r, m }) => [r.code, dateText(r.start), when(r), deptName(r.fromDept), deptName(r.toDept), r.personIds.map(personName).join(', '),
        m.map(i => i.name + ': ' + i.message).join(' | '), r.status === 'cancelled' ? 'İptal edildi' : r.issueResolved ? 'İncelendi · ' + STATUS[r.status] : 'Açık · ' + STATUS[r.status], r.cancelReason || r.issueNote || '']),
      'Açık: incelenmemiş. İncelendi: açıklama yazılıp kabul edilmiş. Reddedilen ve geri çekilen kayıtlar hiçbir hesaba girmediği için uyumsuzluk sayılmaz ve listelenmez.', 'Uyumsuz kayıtlar');
  }
  if (kind === 'personel') {
    add('Personel bazında kesinleşen destek', ['Personel', 'Sicil', 'Bağlı ' + lower(G), 'Destek kaydı', 'Destek günü', 'Destek saati', 'Mesai saati', 'Destek verdiği bölümler', 'Uyumsuz kayıt'],
      a.persons.map(p => { const pr = s.people.find(x => x.id === p.personId), own = list.filter(r => isFinal(r) && r.personIds.includes(p.personId)); return [pr?.name ?? p.personId, pr?.code ?? '', deptName(pr?.deptId), p.count, p.days, sum(own, r => personHours(r, p.personId)), sum(own, r => over.get(r.id + ':' + p.personId) ?? 0), p.toDepts.map(deptName).join(', '), p.mismatches]; }), undefined, 'Personel');
  }
  if (kind === 'mesai') {
    const lines = list.filter(isActive).flatMap(r => r.personIds.filter(id => over.has(r.id + ':' + id)).map(id => ({ r, id, o: over.get(r.id + ':' + id) })));
    const note = `Bir kişinin aynı günkü desteklerinin toplamı ${numText(normalHours(base), 2)} saati aşınca aşan kısım mesaidir ve günün son girilen kaydına yazılır. Reddedilen ve iptal edilen kayıtlar sayılmaz.`;
    const byPerson = [...new Set(lines.map(x => x.id))].map(id => { const own = lines.filter(x => x.id === id), p = s.people.find(x => x.id === id); return [p?.name ?? id, p?.code ?? '', deptName(p?.deptId), new Set(own.map(x => x.r.start.slice(0, 10))).size, sum(own, x => x.o), sum(own.filter(x => isFinal(x.r)), x => x.o)]; }).sort((x, y) => y[4] - x[4]);
    add('Personel bazında mesai', ['Personel', 'Sicil', 'Bağlı ' + lower(G), 'Mesaili gün', 'Mesai saati', 'Kesinleşen mesai'], byPerson, note, 'Mesai - personel');
    add('Mesaili kayıtlar', ['Kayıt', 'Tarih', 'Vardiya', 'Personel', 'Veren', 'Alan', 'Destek saati', 'Mesai saati', 'Durum'],
      lines.map(({ r, id, o }) => [r.code, asDate(r.start.slice(0, 10)), when(r), personName(id), deptName(r.fromDept), deptName(r.toDept), hours(personHours(r, id)), o, STATUS[r.status]]), undefined, 'Mesai - kayıtlar');
  }
  if (kind === 'gecikme') {
    add('Giriş gecikmesi (desteğin günü → kaydın girildiği gün)', ['Gecikme', 'Kayıt', 'Pay'], a.delay.buckets.map(b => [b.name, b.count, pct(a.delay.count ? b.count / a.delay.count : null)]),
      // Şablon metin: İngilizcede değer 1 ise "1 day" yazılır ("median 1 days" yazıyordu, M35). Ondalık Türkçede
      // virgülle (Dönem özetiyle aynı yazım; "1.9 gün" yazıyordu, M41).
      `Ortalama ${numText(a.delay.average)} gün, ortanca ${numText(a.delay.median)} gün. Planlanan kayıtlar hariç.`, 'Giriş gecikmesi');
    add(G + ' bazında giriş gecikmesi', ['Veren ' + lower(G), 'Kayıt', 'Ortalama (gün)', 'Ortanca (gün)', '4 gün ve üzeri'], a.delay.byDept.map(x => [deptName(x.deptId), x.count, r1(x.average), r1(x.median), x.late]), undefined, 'Gecikme - ' + lower(G).slice(0, 20));
    add(G + ' bazında onay süresi', ['Alan ' + lower(G), 'Karar verilen', 'Sistem onayı', 'Ortalama (saat)', 'Ortanca (saat)'], a.approval.byDept.map(x => [deptName(x.deptId), x.count, x.auto, r1(x.averageHours), r1(x.medianHours)]),
      'Süre, onaya gönderimden karara kadardır; sistem onayları ortalamaya katılmaz. Şu an ' + a.approval.waiting + ' kayıt onay bekliyor.' + (a.approval.missing ? ' Karar zamanı olmayan ' + a.approval.missing + ' kayıt hariç.' : ''), 'Onay süresi');
  }
  if (kind === 'liste') {
    // Liste her zaman 1. düzey kayıtlarla verilir; üst düzeyler ayrı sütunlarda.
    const upper = levels(base).slice(1).map((n, i) => ({ level: i + 2, name: n }));
    const bName = id => base.departments.find(d => d.id === id)?.name ?? id;
    const rows = scopeSupports(base, { ...filters, deptIds: baseDepts });
    add('Destek kayıtları', ['Kayıt', 'Tarih', 'Vardiya', 'Veren ' + lower(U), ...upper.map(x => 'Veren ' + lower(x.name)), 'Alan ' + lower(U), ...upper.map(x => 'Alan ' + lower(x.name)), 'Personel', 'Kişi', 'Toplam saat', 'Mesai saati', 'Tür', 'Durum', 'Sınıf', 'Girildi', 'Karar', 'Gerekçe / not'],
      rows.map(r => { const pf = pathNames(base, r.fromDept), pt = pathNames(base, r.toDept); return [r.code, asDate(r.start.slice(0, 10)), when(r), bName(r.fromDept), ...upper.map(x => pf[x.level]), bName(r.toDept), ...upper.map(x => pt[x.level]), r.personIds.map(personName).join(', '), r.personIds.length, hours(totalHours(r)), hours(overtimeOf(over, r)),
        r.realized ? 'Gerçekleşen' : 'Planlanan', STATUS[r.status], CLASS[supportClass(base, r, index)], r.createdAt ? asDate(localDay(new Date(r.createdAt))) : '', r.status === 'cancelled' ? (r.cancelledBy ?? '') : r.source === 'auto' ? 'Sistem' : (r.decidedBy ?? ''), r.reason || r.cancelReason || r.note || '']; }), undefined, 'Kayıt listesi');
    // Baskıda (A4 yatay) üst birim sütunları gizlenir: 20 sütun sayfaya sığmıyordu (M18). Excel'de hepsi kalır.
    const sec = out.sections.at(-1);
    sec.printHide = upper.flatMap((x, i) => [4 + i, 4 + upper.length + 1 + i]);
    if (sec.printHide.length) sec.printNote = 'Baskıda üst birim sütunları (' + upper.map(x => lower(x.name)).join(', ') + ') gizlendi; Excel çıktısında yer alır.';
    // Puantajla sicil ve tarihten eşleştirmek için kişi başına bir satır (M29): liste satırı birden çok kişiyi tek
    // hücrede virgülle yazıyor, sicil vermiyordu. Ekranda ve baskıda gösterilmez (excelOnly), Excel'de ayrı sayfa.
    const person = id => base.people.find(p => p.id === id);
    add('Kişi bazında kayıtlar', ['Kayıt', 'Sicil', 'Personel', 'Tarih', 'Vardiya', 'Destek saati', 'Mesai saati', 'Veren ' + lower(U), 'Alan ' + lower(U), 'Tür', 'Durum', 'Sınıf'],
      rows.flatMap(r => r.personIds.map(id => [r.code, person(id)?.code ?? '', person(id)?.name ?? id, asDate(r.start.slice(0, 10)), when(r), hours(personHours(r, id)), over.get(r.id + ':' + id) ?? 0,
        bName(r.fromDept), bName(r.toDept), r.realized ? 'Gerçekleşen' : 'Planlanan', STATUS[r.status], CLASS[supportClass(base, r, index)]])),
      'Her kişi her kayıt için ayrı satırda; puantajla sicil ve tarihten eşleştirilir.', 'Kişi bazında');
    out.sections.at(-1).excelOnly = true;
  }
  return out;
}

// Excel sayfa adları (en fazla 31 karakter)
export const SHEET_NAMES = {
  'Özet': 'Özet', 'Güne göre': 'Günlük', 'Vardiyaya göre': 'Vardiya',
  'Bölüm bazında destek': 'Bölümler', 'Veren → alan (kesinleşen kayıt)': 'Veren-alan matrisi', 'Uyumsuz destek (bölüme göre)': 'Uyumsuz - bölüm',
  'Türe göre': 'Uyumsuz - tür', 'Kayıtlar': 'Uyumsuz kayıtlar', 'Personel bazında kesinleşen destek': 'Personel',
  'Giriş gecikmesi (desteğin günü → kaydın girildiği gün)': 'Giriş gecikmesi', 'Bölüme göre giriş gecikmesi': 'Gecikme - bölüm',
  'Bölüme göre onay süresi': 'Onay süresi', 'Destek kayıtları': 'Kayıt listesi'
};

export const buildAll = (s, filters, index = attendanceIndex(s)) => REPORTS.map(r => buildReport(r.id, s, filters, index));
