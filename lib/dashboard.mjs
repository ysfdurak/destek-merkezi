// Dashboard hesapları: destek kaydı ve kişi sayıları, bölümler arası destek matrisi ve (isteğe bağlı) uyumsuz destek özeti.
// Saat veya adam-saat hesabı yapılmaz. Tarayıcıda çalışır; ileride MCP aracı da aynı fonksiyonu çağırabilir.
import { addDays, attendanceIndex, counted, isActive, mismatches, today as localDay } from './domain.mjs';
import { asDate, asPercent } from './excel.mjs';

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const dayLabel = d => +d.slice(8) + ' ' + MONTHS[+d.slice(5, 7) - 1];
const weekStart = d => { const w = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; return addDays(d, -w); };

// Seçili aralığı gün, hafta (pazartesi başlar) veya ay dilimlerine böler.
export function periods(from, to, grain) {
  const out = [];
  let d = from;
  while (d <= to) {
    let end;
    if (grain === 'day') end = d;
    else if (grain === 'week') end = addDays(weekStart(d), 6);
    else { const [y, m] = d.split('-').map(Number); end = addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); }
    if (end > to) end = to;
    const label = grain === 'day' ? dayLabel(d) : grain === 'week' ? dayLabel(d) + '–' + dayLabel(end) : MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4);
    out.push({ key: d, from: d, to: end, label });
    d = addDays(end, 1);
  }
  return out;
}
// Tarih aralığı denetimi (pano ve rapor merkezi). Klavyeyle yıl yazılırken alan önce 0002, 0020, 0202 yılını verir;
// 9999'dan sonraki gün ISO biçiminden çıktığı için hesap "Invalid time value" ile bütün sayfayı boşaltıyordu (ön test, 18 Aralık 2026).
export const RANGE_MAX_DAYS = 3660;
export function rangeProblem(from, to) {
  const ok = d => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && d >= '2000-01-01' && d <= '2099-12-31' && !isNaN(Date.parse(d + 'T00:00:00Z'));
  if (!ok(from) || !ok(to)) return 'Tarihleri 2000–2099 arasında, gün.ay.yıl olarak tam girin.';
  if (from > to) return 'Başlangıç bitişten sonra olamaz.';
  if ((Date.parse(to) - Date.parse(from)) / 864e5 + 1 > RANGE_MAX_DAYS) return 'Aralık en çok 10 yıl olabilir.';
  return '';
}
export const autoGrain = (from, to) => {
  const days = (Date.parse(to) - Date.parse(from)) / 864e5 + 1;
  return days <= 31 ? 'day' : days <= 190 ? 'week' : 'month';
};

// Kayıt sınıfı: kesinleşen (onaylı ve gerçekleşen), onay bekleyen, planlanan (onaylı ama gerçekleşmedi), reddedilen, iptal edilen.
export function supportClass(s, r, index) {
  if (r.status === 'rejected') return 'rejected';
  if (r.status === 'cancelled') return 'cancelled';
  if (r.status === 'pending') return 'pending';
  return counted(s, r, index) ? 'final' : 'planned';
}

// Kayıt, başlangıç tarihine göre döneme atanır.
export function dashboard(s, { from, to, deptIds, grain = autoGrain(from, to) }, index = attendanceIndex(s)) {
  const depts = deptIds?.length ? deptIds : s.departments.map(d => d.id);
  const day = r => r.start.slice(0, 10);
  const supports = s.supports.filter(r => (depts.includes(r.fromDept) || depts.includes(r.toDept)) && day(r) >= from && day(r) <= to);
  const cls = new Map(supports.map(r => [r.id, supportClass(s, r, index)]));
  const of = (list, k) => list.filter(r => cls.get(r.id) === k).length;
  const people = list => new Set(list.flatMap(r => r.personIds)).size;
  const series = periods(from, to, grain).map(p => {
    const list = supports.filter(r => day(r) >= p.from && day(r) <= p.to);
    return { ...p, total: list.length, final: of(list, 'final'), pending: of(list, 'pending'), planned: of(list, 'planned'), rejected: of(list, 'rejected'), cancelled: of(list, 'cancelled'), people: people(list.filter(isActive)) };
  });

  // Veren → alan matrisi: kesinleşen destek kaydı sayısı
  const matrix = {};
  for (const r of supports) {
    if (cls.get(r.id) !== 'final') continue;
    matrix[r.fromDept] ??= {};
    matrix[r.fromDept][r.toDept] = (matrix[r.fromDept][r.toDept] ?? 0) + 1;
  }
  const order = id => s.departments.findIndex(d => d.id === id);
  const matrixDepts = [...new Set([...Object.keys(matrix), ...Object.values(matrix).flatMap(Object.keys)])].sort((a, b) => order(a) - order(b));

  // Bölüm özeti: verilen ve alınan kayıtlar, destek veren kişi sayısı
  const byDept = depts.map(id => {
    const given = supports.filter(r => r.fromDept === id), received = supports.filter(r => r.toDept === id);
    // Bekleyen, reddedilen ve iptal: birimin veren ya da alan olduğu kayıtlar, her kayıt bir kez. Üst düzeyde aynı
    // birim içindeki kayıt iki tarafta da olduğu için toplama aynı kaydı iki kez sayıyordu (M85).
    const involved = supports.filter(r => r.fromDept === id || r.toDept === id);
    return {
      deptId: id,
      // Birim raporu veren ve alan tarafı ayrı sayar; sütun toplamı kayıt sayısına eşittir (M85 kararı).
      given: Object.fromEntries(['pending', 'rejected', 'cancelled'].map(k => [k, of(given, k)])), received: Object.fromEntries(['pending', 'rejected', 'cancelled'].map(k => [k, of(received, k)])),
      givenFinal: of(given, 'final'), receivedFinal: of(received, 'final'), pending: of(involved, 'pending'),
      rejected: of(involved, 'rejected'), cancelled: of(involved, 'cancelled'),
      people: people(given.filter(r => cls.get(r.id) === 'final'))
    };
  });

  const count = Object.fromEntries(['final', 'pending', 'planned', 'rejected', 'cancelled'].map(k => [k, of(supports, k)]));
  const decided = supports.filter(r => r.status === 'approved' || r.status === 'rejected').length;

  // Uyumsuz destek özeti (kullanıcı açarsa gösterilir)
  const mm = supports.filter(isActive).map(r => ({ r, list: mismatches(s, r, index) })).filter(x => x.list.length);
  const mismatch = {
    count: mm.length, open: mm.filter(x => !x.r.issueResolved).length, people: new Set(mm.flatMap(x => x.list.map(i => i.personId))).size,
    byCode: ['absent', 'outside', 'shift', 'exceeds'].map(code => ({ code, count: mm.filter(x => x.list.some(i => i.code === code)).length })),
    byDept: depts.map(id => ({ deptId: id, count: mm.filter(x => x.r.toDept === id || x.r.fromDept === id).length })).filter(x => x.count)
  };

  return {
    from, to, grain, depts, series, matrix, matrixDepts, byDept, count, mismatch,
    kpi: {
      total: supports.length, final: count.final, pending: count.pending, planned: count.planned,
      people: people(supports.filter(r => cls.get(r.id) === 'final')),
      rejectRate: decided ? supports.filter(r => r.status === 'rejected').length / decided : null,
      cancelled: count.cancelled
    }
  };
}

// ---------- Ek analizler: ısı haritası, vardiya, giriş gecikmesi, onay süresi, personel ----------

const median = list => { if (!list.length) return null; const a = [...list].sort((x, y) => x - y), m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const avg = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
export const DELAY_BUCKETS = [['0', 'Aynı gün', 0, 0], ['1', 'Ertesi gün', 1, 1], ['2-3', '2–3 gün', 2, 3], ['4-7', '4–7 gün', 4, 7], ['8+', '8 gün ve üzeri', 8, Infinity]];

// filters: { from, to, deptIds, shiftId } — shiftId: 'none' vardiyasız kayıtlar
export function scopeSupports(s, { from, to, deptIds, shiftId }) {
  const depts = deptIds?.length ? deptIds : s.departments.map(d => d.id);
  return s.supports.filter(r => (depts.includes(r.fromDept) || depts.includes(r.toDept))
    && (!from || r.start.slice(0, 10) >= from) && (!to || r.start.slice(0, 10) <= to)
    && (!shiftId || shiftId === 'all' || (shiftId === 'none' ? !r.shiftId : r.shiftId === shiftId)));
}

export function analytics(s, filters, index = attendanceIndex(s)) {
  const depts = filters.deptIds?.length ? filters.deptIds : s.departments.map(d => d.id);
  const list = scopeSupports(s, filters);
  const active = list.filter(isActive);
  const cls = r => supportClass(s, r, index);

  // Gün × bölüm ısı haritası (iptal/ret hariç): alınan ve verilen kayıt sayısı
  const days = [];
  for (let d = filters.from; d <= filters.to; d = addDays(d, 1)) days.push(d);
  const heat = { days, rows: depts.map(id => ({ deptId: id, received: days.map(d => active.filter(r => r.toDept === id && r.start.slice(0, 10) === d).length), given: days.map(d => active.filter(r => r.fromDept === id && r.start.slice(0, 10) === d).length) })) };

  const shifts = [...(s.shifts ?? []).map(x => ({ id: x.id, name: x.name })), { id: '', name: 'Vardiyasız' }]
    .map(x => ({ ...x, total: active.filter(r => (r.shiftId ?? '') === x.id).length, final: active.filter(r => (r.shiftId ?? '') === x.id && cls(r) === 'final').length }))
    .filter(x => x.total > 0 || x.id);

  // Giriş gecikmesi: desteğin başladığı gün ile sisteme ilk girildiği gün arası (planlanan kayıtlar hariç)
  const delayOf = r => Math.max(0, dayDiff(r.start.slice(0, 10), localDay(new Date(r.createdAt))));
  const entered = list.filter(r => r.realized && r.createdAt);
  const delays = entered.map(delayOf);
  const bucket = d => DELAY_BUCKETS.find(([, , lo, hi]) => d >= lo && d <= hi)[0];
  const delay = {
    count: delays.length, average: avg(delays), median: median(delays),
    buckets: DELAY_BUCKETS.map(([id, name]) => ({ id, name, count: delays.filter(d => bucket(d) === id).length })),
    byDept: depts.map(id => { const v = entered.filter(r => r.fromDept === id).map(delayOf); return { deptId: id, count: v.length, average: avg(v), median: median(v), late: v.filter(x => x >= 4).length }; }).filter(x => x.count)
  };

  // Onay süresi: onaya gönderim → karar (saat). Sistem onayları ayrı sayılır.
  const decided = list.filter(r => r.decidedAt && r.submittedAt && ['approved', 'rejected'].includes(r.status) || (r.status === 'cancelled' && r.cancelledFrom === 'approved' && r.decidedAt));
  const hoursOf = r => Math.max(0, (Date.parse(r.decidedAt) - Date.parse(r.submittedAt)) / 3600000);
  const manual = decided.filter(r => r.source !== 'auto');
  const approval = {
    count: decided.length, auto: decided.filter(r => r.source === 'auto').length,
    averageHours: avg(manual.map(hoursOf)), medianHours: median(manual.map(hoursOf)),
    waiting: list.filter(r => r.status === 'pending').length,
    // Karar verilmiş ama karar zamanı olmayan kayıt (eski veri) süreye katılamaz; rapor bunu söyler (M3).
    missing: list.filter(r => ['approved', 'rejected'].includes(r.status) && !(r.decidedAt && r.submittedAt)).length,
    byDept: depts.map(id => { const v = manual.filter(r => r.toDept === id).map(hoursOf); return { deptId: id, count: decided.filter(r => r.toDept === id).length, auto: decided.filter(r => r.toDept === id && r.source === 'auto').length, averageHours: avg(v), medianHours: median(v) }; }).filter(x => x.count)
  };

  // Personel: kesinleşen destek sayısı ve gün
  const people = new Map();
  for (const r of list.filter(r => cls(r) === 'final')) for (const id of r.personIds) {
    const p = people.get(id) ?? { personId: id, count: 0, days: new Set(), toDepts: new Set() };
    p.count++; p.days.add(r.start.slice(0, 10)); p.toDepts.add(r.toDept); people.set(id, p);
  }
  const mmPeople = new Map();
  // "Personel bazında kesinleşen destek" tablosunun sütunu: yalnız kesinleşen kayıtların uyumsuzluğu. Bekleyen
  // planlı kaydın uyumsuzluğu bu sütunda sayılıyordu (M52).
  for (const r of list.filter(r => cls(r) === 'final')) for (const i of mismatches(s, r, index)) mmPeople.set(i.personId, (mmPeople.get(i.personId) ?? 0) + 1);
  // filters.personIds: kişi bazlı sıralamada görünecekler (domain.rankablePeople); verilmezse herkes
  const rank = filters.personIds ? new Set(filters.personIds) : null;
  const persons = [...people.values()].filter(p => !rank || rank.has(p.personId)).map(p => ({ personId: p.personId, count: p.count, days: p.days.size, toDepts: [...p.toDepts], mismatches: mmPeople.get(p.personId) ?? 0 }))
    .sort((a, b) => b.count - a.count || b.days - a.days);

  return { heat, shifts, delay, approval, persons };
}

// ---------- Dashboard Excel'i ----------
// Sayfa adları ve başlıklar dizi içinde metin olarak yazılır: derleme onları sözlükten çevirir (İngilizce arayüzde
// İngilizce iner). Nesne anahtarı olarak yazılınca çevrilmiyordu ve dosya tamamen Türkçe iniyordu (M9). Tarih ve
// oran gerçek tarih/yüzde hücresi olarak yazılır (M23). groupName: gruplama düzeyinin adı (kullanıcının verisi).
export const MISMATCH_NAMES = { absent: 'İşe gelmediği gün', outside: 'Puantaj saatleri dışında', exceeds: 'Çalışma süresini aşan', shift: 'Farklı vardiya' };
export function dashboardSheets(d, { from, to, scope, groupName, deptName, mismatch = false }) {
  const sheets = [
    ['Özet', {
      columns: ['Başlangıç', 'Bitiş', 'Kapsam', 'Gruplama düzeyi', 'Toplam kayıt', 'Kesinleşen', 'Onay bekleyen', 'Planlanan', 'Reddedilen', 'İptal edilen', 'Destek veren kişi', 'Ret oranı'],
      rows: [[asDate(from), asDate(to), scope, groupName, d.kpi.total, d.kpi.final, d.kpi.pending, d.kpi.planned, d.count.rejected, d.count.cancelled, d.kpi.people, d.kpi.rejectRate == null ? '' : asPercent(d.kpi.rejectRate)]]
    }],
    ['Dönemler', {
      columns: ['Dönem', 'Başlangıç', 'Bitiş', 'Toplam', 'Kesinleşen', 'Onay bekleyen', 'Planlanan', 'Reddedilen', 'İptal', 'Destek veren kişi (ret ve iptal hariç)'],
      rows: d.series.map(p => [p.label, asDate(p.from), asDate(p.to), p.total, p.final, p.pending, p.planned, p.rejected, p.cancelled, p.people])
    }],
    ['Birimler', {
      columns: [groupName, 'Verilen (kesinleşen)', 'Alınan (kesinleşen)', 'Destek veren kişi', 'Onay bekleyen', 'Reddedilen', 'İptal'],
      rows: d.byDept.map(x => [deptName(x.deptId), x.givenFinal, x.receivedFinal, x.people, x.pending, x.rejected, x.cancelled])
    }],
    ['Destek matrisi', {
      // Ekrandaki matristeki gibi satır toplamı (M43).
      columns: ['Veren \\ Alan', ...d.matrixDepts.map(deptName), 'Toplam'],
      rows: d.matrixDepts.map(f => { const row = d.matrixDepts.map(t => d.matrix[f]?.[t] ?? 0); return [deptName(f), ...row, row.reduce((a, b) => a + b, 0)]; })
    }]
  ];
  if (mismatch) sheets.push(['Uyumsuz destek', {
    columns: ['Kayıt', 'İnceleme bekleyen', 'Kişi', ...d.mismatch.byCode.map(c => MISMATCH_NAMES[c.code])],
    rows: [[d.mismatch.count, d.mismatch.open, d.mismatch.people, ...d.mismatch.byCode.map(c => c.count)]]
  }]);
  return Object.fromEntries(sheets);
}
