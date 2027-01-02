"""Düzenleme penceresi, açılırken gösterdiği kaydın sürümüyle kaydeder (2 Ocak 2027).

    npm run build && python3 -m unittest tests/yuk/test_kayit_surumu.py      # Playwright Chromium ister

Yenileme isteği (elle ya da dakikalık) yoldayken açılan pencere eski içeriği tutuyor, kayıt yenilenen verinin sürümüyle
gidiyordu: ötekinin değişikliği uyarısız siliniyordu. Burada iki gerçek sekme var; yenileme yanıtı istenen ana kadar tutulur.
"""
import importlib.util
import os
import random
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("test_senaryo", Path(__file__).with_name("test_senaryo.py"))
temel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(temel)

CAKISMA = "Bu kaydı sen açtıktan sonra başka biri değiştirdi."
ISTE = """async ([action, payload]) => {
  const y = await (await fetch('/api/state')).json(), s = y.state, t = action === 'definition' ? payload.kind : {support: 'supports', request: 'requests', decision: 'supports'}[action];
  const id = action === 'definition' ? payload.value.id : payload.id, r = (s[t] || []).find(x => x.id === id);
  const kayitlar = ['settings', 'orgLevels'].includes(action) ? {'settings:config': s.settings.rev || 0} : r ? {[t + ':' + id]: r.rev || 0} : {};
  const c = await fetch('/api/state', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action, payload, kayitlar})});
  if (!c.ok) throw new Error(await c.text()); }"""


class KayitSurumu(unittest.TestCase):
    setUpClass = classmethod(temel.SenaryoTesti.setUpClass.__func__)
    tearDownClass = classmethod(temel.SenaryoTesti.tearDownClass.__func__)
    _demo = temel.SenaryoTesti._demo

    def iki(self):
        a = self._demo()
        b = a.context.new_page()
        b.goto(self.adres)
        b.wait_for_selector("text=Genel bakış")
        self.tutulan, self.tut, self.hata = [], False, []
        a.on("pageerror", lambda e: self.hata.append(str(e)))
        a.route("**/api/state", lambda y: self.tutulan.append(y) if self.tut and y.request.method == "GET" else y.fallback())
        self.addCleanup(lambda: self.assertEqual(self.hata, []))
        return a, b

    def durum(self, s):
        return s.evaluate("async () => (await (await fetch('/api/state')).json()).state")

    def yenile_tut(self, a):
        """Elle yenileme; yanıtı birak() deyince gelir."""
        self.tut = True
        once = len(self.tutulan)
        a.get_by_title("Kayıtları yenile").click()
        for _ in range(50):
            if len(self.tutulan) > once:
                break
            a.wait_for_timeout(50)
        self.assertGreater(len(self.tutulan), once)
        self.tut = False

    def birak(self, a):
        for y in self.tutulan:
            y.fallback()
        if self.tutulan:
            a.wait_for_timeout(350)
        self.tutulan.clear()

    def git(self, a, adres, sekme=None):
        a.evaluate("h => { location.hash = h; }", adres)
        a.wait_for_timeout(250)
        if sekme:
            a.locator(".sub-tabs button").filter(has_text=sekme).click()

    def kaydet(self, a):
        with a.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/state")) as y:
            a.locator(".modal-footer .button.primary").click()
        a.wait_for_timeout(300)
        return y.value.status

    def tanim_dene(self, sekme, kind, otekinin):
        """Yenileme yoldayken pencere açılır, öteki kaydı değiştirir, yanıt gelir, pencere kaydeder."""
        a, b = self.iki()
        if kind == "orgUnits":
            b.evaluate(ISTE, ["definition", {"kind": kind, "value": {"name": "Deneme birimi", "code": "OPX", "level": 2, "active": True}}])
            a.reload()
            a.wait_for_selector("text=Genel bakış")
        self.git(a, "#/tanimlar", sekme)
        kayit = next((x for x in self.durum(b)[kind] if x["id"] == "OPX"), None) or self.durum(b)[kind][-1]
        self.yenile_tut(a)
        a.locator("tbody tr").filter(has_text=kayit["name"]).get_by_role("button", name="Düzenle").first.click()
        b.evaluate(ISTE, ["definition", {"kind": kind, "value": {**kayit, **otekinin}}])
        self.birak(a)
        ad = a.locator("#modalform input").first
        ad.fill("Benim adım")
        self.assertEqual(self.kaydet(a), 409, "ötekinin değişikliği sessizce silindi")
        uyari = a.locator(".form-hatasi").inner_text()
        self.assertIn(CAKISMA, uyari)
        self.assertIn("Yazdıkların duruyor", uyari)
        self.assertEqual(ad.input_value(), "Benim adım")
        son = next(x for x in self.durum(b)[kind] if x["id"] == kayit["id"])
        for k, v in otekinin.items():
            self.assertEqual(son[k], v)
        # Uyarıyı görüp yine de kaydeden kişi kilitlenmez
        self.assertEqual(self.kaydet(a), 200)
        self.assertEqual(next(x for x in self.durum(b)[kind] if x["id"] == kayit["id"])["name"], "Benim adım")

    def test_lokasyon(self):
        self.tanim_dene("Lokasyonlar", "locations", {"name": "Ötekinin adı"})

    def test_bolum(self):
        self.tanim_dene("Bölüm", "departments", {"name": "Ötekinin adı"})

    def test_vardiya(self):
        self.tanim_dene("Vardiyalar", "shifts", {"start": "06:30"})

    def test_personel(self):
        self.tanim_dene("Personeller", "people", {"code": "77001"})

    def test_kullanici(self):
        self.tanim_dene("Kullanıcı ve yetkiler", "users", {"email": "otekinin@ornek.test"})

    def test_ust_birim(self):
        self.tanim_dene("Hiyerarşi", "orgUnits", {"name": "Ötekinin adı"})

    def test_dakikalik_yenileme_de_ayni(self):
        a, b = self.iki()
        self.git(a, "#/tanimlar", "Lokasyonlar")
        kayit = self.durum(b)["locations"][0]
        a.clock.install()
        a.reload(); a.wait_for_selector("text=Lokasyonlar"); self.git(a, "#/tanimlar", "Lokasyonlar")
        self.tut = True
        a.clock.run_for(61000)
        for _ in range(50):
            if self.tutulan:
                break
            self.adim(a, 50)
        self.assertTrue(self.tutulan, "dakikalık yenileme gitmedi")
        self.tut = False
        a.locator("tbody tr").filter(has_text=kayit["name"]).get_by_role("button", name="Düzenle").click()
        b.evaluate(ISTE, ["definition", {"kind": "locations", "value": {**kayit, "name": "Ötekinin adı"}}])
        for y in self.tutulan:
            y.fallback()
        self.tutulan.clear()
        b.wait_for_timeout(500)
        with a.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/state")) as y:
            a.locator(".modal-footer .button.primary").click()
        self.assertEqual(y.value.status, 409)

    def adim(self, a, ms):
        a.clock.run_for(1)
        a.context.pages[-1].wait_for_timeout(ms)

    def test_destek_kaydi_ayrintidan_duzenlenince(self):
        """Ayrıntı penceresi açıkken gelen yenileme: oradan açılan düzenleme de ilk görülen sürümle gider."""
        a, b = self.iki()
        self.git(a, "#/kayitlar")
        kayit = next(x for x in self.durum(b)["supports"] if x["status"] == "pending" and x.get("shiftId"))
        self.yenile_tut(a)
        a.locator("tbody tr").filter(has_text=kayit["code"]).first.click()
        b.evaluate(ISTE, ["support", {**{k: kayit[k] for k in ("id", "fromDept", "toDept", "personIds", "shiftId", "hours", "realized", "breakMinutes")}, "date": kayit["start"][:10], "note": "Ötekinin notu"}])
        self.birak(a)
        a.locator(".modal-footer").get_by_role("button", name="Düzenle", exact=True).click()
        a.locator("#modalform textarea").last.fill("Benim notum")
        self.assertEqual(self.kaydet(a), 409)
        self.assertEqual(a.locator("#modalform textarea").last.input_value(), "Benim notum")
        self.assertEqual(next(x for x in self.durum(b)["supports"] if x["id"] == kayit["id"])["note"], "Ötekinin notu")

    def test_ayrintidan_onay_eski_icerigi_onaylamaz_pencere_yenilenir(self):
        a, b = self.iki()
        self.git(a, "#/onay")
        a.wait_for_selector(".approval-card")
        kod = a.locator(".approval-card .code").first.inner_text()
        kayit = next(x for x in self.durum(b)["supports"] if x["code"] == kod)
        self.yenile_tut(a)
        a.locator(".approval-card").first.get_by_role("button", name="Kaydı incele").click()
        b.evaluate(ISTE, ["support", {**{k: kayit[k] for k in ("id", "fromDept", "toDept", "personIds", "shiftId", "hours", "realized", "breakMinutes")}, "date": kayit["start"][:10], "note": "Ötekinin notu"}])
        self.birak(a)
        self.assertEqual(self.kaydet(a), 409)
        self.assertIn("Pencere yenilendi", a.locator(".form-hatasi").inner_text())
        self.assertIn("Ötekinin notu", a.locator(".detail-note").inner_text())

    def test_talep(self):
        a, b = self.iki()
        b.evaluate(ISTE, ["request", {"toDept": "SEV", "fromDepts": ["TOP"], "date": (temel.bugun() + temel.timedelta(days=3)).isoformat(), "shiftId": "A", "count": 2, "note": "ilk"}])
        a.reload(); a.wait_for_selector("text=Genel bakış")
        self.git(a, "#/talepler")
        q = next(x for x in self.durum(b)["requests"] if x["note"] == "ilk")
        self.yenile_tut(a)
        a.locator("article, .panel").filter(has_text=q["code"]).get_by_role("button", name="Düzenle").last.click()
        b.evaluate(ISTE, ["request", {**q, "count": 5}])
        self.birak(a)
        a.locator("#modalform textarea").last.fill("Benim notum")
        self.assertEqual(self.kaydet(a), 409)
        self.assertEqual(next(x for x in self.durum(b)["requests"] if x["id"] == q["id"])["count"], 5)

    def sayfa_formu(self, a, b, alan, dugme, yazilan, otekinin, oku):
        """Pencerede olmayan form: yazarken gelen yenileme yazılanı silmez, ilk kayıt uyarır, ikincisi geçer."""
        alan().fill(yazilan)
        b.evaluate(ISTE, otekinin)
        self.yenile_tut(a)
        self.birak(a)
        self.assertEqual(alan().input_value(), yazilan, "yenileme yazılanı sildi")
        for beklenen in (409, 200):
            with a.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/api/state")) as y:
                a.get_by_role("button", name=dugme).click()
            a.wait_for_timeout(300)
            self.assertEqual(y.value.status, beklenen)
            if beklenen == 409:
                self.assertIn(CAKISMA, a.locator("main .alert.danger").first.inner_text())
                self.assertEqual(alan().input_value(), yazilan)
        self.assertEqual(str(oku(self.durum(b))), yazilan)
        # Dokunulmamış form, ötekinin sonraki kaydını kendiliğinden gösterir
        b.evaluate(ISTE, otekinin)
        self.yenile_tut(a)
        self.birak(a)
        self.assertNotEqual(alan().input_value(), yazilan)

    def test_parametreler(self):
        a, b = self.iki()
        self.git(a, "#/ayarlar")
        a.wait_for_selector(".settings-numbers input")
        ayar = self.durum(b)["settings"]
        self.sayfa_formu(a, b, lambda: a.locator(".settings-numbers input").first, "Parametreleri kaydet", "9", ["settings", {**ayar, "days": 5}], lambda s: s["settings"]["days"])

    def test_hiyerarsi_duzeyleri(self):
        a, b = self.iki()
        self.git(a, "#/tanimlar", "Hiyerarşi")
        self.sayfa_formu(a, b, lambda: a.locator(".org-level input").first, "Düzeyleri kaydet", "Takım", ["orgLevels", {"levels": ["Ekip", "Müdürlük", "Direktörlük"]}], lambda s: s["settings"]["orgLevels"][0])

    def rastgele(self, tohum, adim=16):
        """Yenile (yanıt geç), pencere aç, yaz, kaydet, kapat; arada öteki sekme değiştirsin. Görülmemiş değişiklik sessizce silinmez."""
        R, (a, b), iz, n = random.Random(tohum), self.iki(), [], 0
        self.git(a, "#/tanimlar", "Lokasyonlar")
        kimlik = self.durum(b)["locations"][0]["id"]
        oku = lambda: next(x for x in self.durum(b)["locations"] if x["id"] == kimlik)
        ekranda = lambda: a.locator("tbody tr").first.locator("strong").first.inner_text()
        pencere = None   # penceredeki içeriğin dayandığı ad; None: kapalı
        for _ in range(adim):
            is_ = R.choice(["yenile", "yenile", "birak", "oteki", "ac", "ac"] if pencere is None else ["birak", "oteki", "oteki", "kaydet", "kapat"])
            iz.append(is_)
            ne = f"tohum {tohum}: {' > '.join(iz)}"
            if is_ == "yenile":
                self.yenile_tut(a)
            elif is_ == "birak":
                self.birak(a)
            elif is_ == "oteki":
                n += 1
                b.evaluate(ISTE, ["definition", {"kind": "locations", "value": {**oku(), "name": f"Öteki {n}"}}])
            elif is_ == "ac":
                a.locator("tbody tr").first.get_by_role("button", name="Düzenle").click()
                pencere = a.locator("#modalform input").first.input_value()
            elif is_ == "kapat":
                a.locator(".modal-footer .button").first.click()
                pencere = None
            else:
                n += 1
                sunucuda = oku()["name"]
                a.locator("#modalform input").first.fill(f"Benim {n}")
                kod = self.kaydet(a)
                iz[-1] += f" {kod}"
                self.assertEqual(kod, 200 if sunucuda == pencere else 409, f"sunucuda {sunucuda!r}, pencere {pencere!r} görmüştü; {ne}")
                if kod == 200:
                    pencere = None
                    self.assertEqual(ekranda(), f"Benim {n}", ne)
                else:
                    self.assertEqual(a.locator("#modalform input").first.input_value(), f"Benim {n}", ne)
                    self.assertEqual(oku()["name"], sunucuda, ne)
                    pencere = sunucuda   # uyarıldı: yine de kaydederse geçerli
        self.birak(a)
        if pencere is None:
            self.yenile_tut(a); self.birak(a)
            self.assertEqual(ekranda(), oku()["name"])

    def test_rastgele_siralama(self):
        # 8 ve 13 eski kodda kırmızıydı; aralık verilince çok tohum koşar
        tohumlar = range(int(os.environ["TOHUM_BAS"]), int(os.environ["TOHUM_SON"])) if "TOHUM_BAS" in os.environ else (8, 13, 1)
        for tohum in tohumlar:
            with self.subTest(tohum=tohum):
                self.rastgele(tohum)


if __name__ == "__main__":
    unittest.main()
