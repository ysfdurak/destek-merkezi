// Düzenlenen kaydın sürümü, kişinin gördüğü veriden okunur. Yenileme yoldayken açılan pencere eski içeriği tutuyor, kayıt ise
// yenilenen verinin sürümüyle gidiyordu: sunucu çakışmayı göremiyor, ötekinin değişikliği siliniyordu (2 Ocak 2027).
const TABLO = { support: 'supports', decision: 'supports', undoDecision: 'supports', cancel: 'supports', resolve: 'supports', closeWindow: 'windows', deleteOrgUnit: 'orgUnits', request: 'requests', closeRequest: 'requests' };
const hedef = (a, p) => a === 'definition' ? [p?.kind, p?.value?.id] : [TABLO[a], p?.id];

/** Eylemin dokunduğu kayıt, verilen veride. */
export function gorulenKayit(state, a, p) {
  const [tablo, id] = hedef(a, p);
  return tablo && id ? state[tablo]?.find(x => x.id === id) : undefined;
}
/** İstekle giden sürümler: {"supports:<id>": 3}. Yeni kayıtta boş. */
export function surumler(state, a, p) {
  if (a === 'settings' || a === 'orgLevels') return { 'settings:config': state.settings.rev || 0 };
  const row = gorulenKayit(state, a, p), [tablo, id] = hedef(a, p);
  return row ? { [tablo + ':' + id]: row.rev || 0 } : {};
}
/** Yenileme isteği yoldayken kayıt yapıldıysa daha eski gelen yanıt ekrandaki yeni veriyi geri götürmesin. */
export const eskiYanit = (onceki, gelen, aradaKayit) => Boolean(aradaKayit && onceki && onceki.actor?.id === gelen.actor?.id && gelen.revision < onceki.revision);

/** Sayfa içi form, veri yenilenince: 'yenile' (dokunulmamış ya da az önce kaydedilmiş) ya da 'kalsin' (yazılan ve ilk görülen sürüm durur). */
export function formDurumu(gorulen, yazilan, yeni, oku) {
  const degisti = JSON.stringify(yazilan) !== JSON.stringify(oku(gorulen.state));
  if (degisti && !gorulen.kaydedildi) return 'kalsin';
  gorulen.state = yeni; gorulen.kaydedildi = false;
  return 'yenile';
}
