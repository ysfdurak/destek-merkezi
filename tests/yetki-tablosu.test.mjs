// Yetki tablosu (18 Aralık 2026, kullanıcı kararı): rapor izleyicisi yalnız rapor ve pano görür, kişi bazlı sıralama
// yönetici + kendi bölümü, üst kademe yetkisi hiyerarşi biriminden verilir, yetki değişikliği "eski → yeni" kaydedilir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, rankablePeople, runRules, sampleHistory, scopeDepts, scoped, seed, withScope } from '../lib/domain.mjs';
import { analytics } from '../lib/dashboard.mjs';
import { buildReport } from '../lib/reports.mjs';

const now = new Date('2026-12-15T10:00:00Z');
function state() {
  const s = seed('owner', 'demo@ornek.test', now);
  sampleHistory(s, now);
  runRules(s, { id: null, name: 'Sistem' }, now);
  return s;
}
const user = (s, id) => s.users.find(u => u.id === id);
const admin = s => user(s, 'owner');

test('rapor izleyicisi: destekler ve personel açık; kullanıcı listesi, başkalarının işlem kaydı ve bildirimler kapalı', () => {
  const s = state();
  const v = scoped(s, user(s, 'u-read'));
  assert.equal(v.supports.length, s.supports.length);
  assert.deepEqual(v.users.map(u => u.id), ['u-read']);
  assert.ok(v.events.every(e => e.userId === 'u-read' || (!e.userId && e.user === user(s, 'u-read').name)));
  assert.deepEqual(v.notifications, []);
});

test('üst birimden yetki: müdürlük seçilen bölüm yetkilisi altındaki bütün bölümleri, sonradan ekleneni de görür', () => {
  const s = state();
  applyAction(s, admin(s), 'definition', { kind: 'users', value: { ...user(s, 'u-top'), deptIds: [], orgUnitIds: ['CIK'] } }, now);
  assert.deepEqual(scopeDepts(s, user(s, 'u-top')).sort(), ['SEV', 'TOP']);
  applyAction(s, admin(s), 'definition', { kind: 'departments', value: { code: 'PAK', name: 'Paketleme', locationId: s.departments[0].locationId, parentId: 'CIK', active: true } }, now);
  const actor = withScope(s, user(s, 'u-top'));
  assert.deepEqual(actor.deptIds.sort(), ['PAK', 'SEV', 'TOP']);
  const v = scoped(s, actor);
  assert.ok(v.supports.some(r => r.fromDept === 'SEV' || r.toDept === 'SEV'), 'müdürlük altındaki başka bölümün desteği görünür');
  assert.ok(v.supports.every(r => ['PAK', 'SEV', 'TOP'].includes(r.fromDept) || ['PAK', 'SEV', 'TOP'].includes(r.toDept)));
  // Saklanan tanım değişmez: yetki her istekte hiyerarşiden açılır
  assert.deepEqual(user(s, 'u-top').deptIds, []);
});

test('kişi bazlı sıralama: yönetici herkesi, bölüm yetkilisi kendi personelini görür, rapor izleyicisi görmez', () => {
  const s = state();
  const filters = { from: '2026-11-01', to: '2026-12-15' };
  const all = analytics(s, filters).persons;
  assert.ok(all.length > 1);
  assert.equal(rankablePeople(s, admin(s)), null);
  assert.equal(rankablePeople(s, user(s, 'u-read')).size, 0);
  const top = withScope(s, user(s, 'u-top'));
  const own = rankablePeople(scoped(s, top), top);
  const mine = analytics(scoped(s, top), { ...filters, personIds: [...own] }).persons;
  const deptOf = id => s.people.find(p => p.id === id).deptId;
  assert.ok(mine.length > 0 && mine.every(p => deptOf(p.personId) === 'TOP'));
  assert.ok(all.some(p => deptOf(p.personId) !== 'TOP'), 'süzgeç olmadan başka bölümün personeli de vardı');
  const rows = buildReport('personel', scoped(s, top), { ...filters, personIds: [...own] }).sections[0].rows;
  assert.equal(rows.length, mine.length);
});

test('yetki geçmişi: rol, durum ve kapsam değişikliği eski → yeni yazılır', () => {
  const s = state();
  applyAction(s, admin(s), 'definition', { kind: 'users', value: { ...user(s, 'u-sev'), role: 'auditor', deptIds: [], active: false } }, now);
  const e = s.events.find(x => x.action === 'Tanım kaydedildi');
  assert.match(e.detail, /Bölüm yetkilisi → Rapor izleyicisi \(pasif\)/);
  assert.match(e.detail, /kapsam: Sevkiyat → —/);
});
