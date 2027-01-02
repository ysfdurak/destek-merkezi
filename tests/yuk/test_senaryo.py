"""Ajan senaryosu ve ziyaretçi açılışı: gerçek tarayıcıyla, gece yük testindeki kap ayarıyla.

    npm run build && python3 -m unittest tests/yuk/test_senaryo.py      # Playwright Chromium ister

Neden: ortak gece yük testi (ysfdurak.com ortak/calistir.sh) kabı DESTEK_BASE_URL=https://destek.yuk.test/ ile açar,
ajan ise http://127.0.0.1:<port>/ ile gelir. Uygulama Host'u 421 ile reddettiği için senaryo "Örnek verilerle dene"
düğmesini hiç bulamadı, ajan üç gece 0 adım tamamladı (9-13 Aralık 2026). Ayrıca oturumu olmayan ziyaretçi açılışta
korumalı /api/state'i isteyip konsolda 401 görüyordu (görsel fark testi, 5 gün). İkisini de bu test yakalar.
"""
import importlib.util
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path


def bugun():
    """Uygulamanın bugünü (Türkiye saati). date.today() CI'da UTC'dir: 21:00-24:00 UTC arasında uygulamanın günü bir gün ileridir
    ve "bugünkü kayıt" testleri o saatlerde kırmızı oluyordu (tur 2, 19 Aralık 2026)."""
    return datetime.now(ZoneInfo("Europe/Istanbul")).date()

from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("senaryo", KOK / "tests/yuk/senaryo.py")
senaryo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(senaryo)


def bos_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class SenaryoTesti(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not (KOK / "public/app.js").exists():
            raise unittest.SkipTest("public/app.js yok: önce npm run build")
        cls.veri = tempfile.mkdtemp(prefix="destek-senaryo-")
        port = bos_port()
        cls.adres = f"http://127.0.0.1:{port}/"
        # projeler.json "destek" kaydıyla aynı ortam (DEMO_OLCUM kapalı: dış ölçüm adresi testin konusu değil)
        env = {**os.environ, "DATA_DIR": cls.veri, "HOST": "127.0.0.1", "PORT": str(port), "DEMO_MODE": "true",
               "DESTEK_BASE_URL": "https://destek.yuk.test/", "DEMO_MAX": "200", "DEMO_PER_IP_HOUR": "1000000", "DEMO_OLCUM": "false"}
        cls.sunucu = subprocess.Popen(["node", "--disable-warning=ExperimentalWarning", "server/main.mjs"], cwd=KOK, env=env,
                                      stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        for _ in range(60):
            try:
                urllib.request.urlopen(cls.adres + "healthz", timeout=2)
                break
            except OSError:
                time.sleep(0.5)
        else:
            cls.sunucu.kill()
            raise RuntimeError("sunucu açılmadı: " + cls.sunucu.stderr.read().decode(errors="replace")[-500:])
        cls.pw = sync_playwright().start()
        cls.tarayici = cls.pw.chromium.launch(**({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {}))

    @classmethod
    def tearDownClass(cls):
        cls.tarayici.close()
        cls.pw.stop()
        cls.sunucu.kill()
        cls.sunucu.wait()
        cls.sunucu.stderr.close()
        shutil.rmtree(cls.veri, ignore_errors=True)

    def test_yuk_testi_duzeninde_vekil_gerekir(self):
        # Kap Host'u reddediyor: senaryo bunu görüp vekil kurmalı (yoksa ajan hiçbir ekranı açamaz)
        self.assertTrue(senaryo.vekil_gerekli(self.adres))

    def test_ziyaretci_acilisinda_konsol_temiz(self):
        bag = self.tarayici.new_context(viewport={"width": 1280, "height": 800})
        sayfa = bag.new_page()
        konsol, hatali = [], []
        sayfa.on("console", lambda m: m.type == "error" and konsol.append(m.text))
        sayfa.on("response", lambda r: r.status >= 400 and hatali.append(f"{r.status} {r.request.method} {r.url}"))
        senaryo.vekil_kur(bag, self.adres)
        sayfa.goto(self.adres)
        sayfa.locator("main button:visible").filter(has_text="Örnek verilerle dene").wait_for()
        sayfa.wait_for_load_state("networkidle")
        self.assertEqual((konsol, hatali), ([], []), "oturumu olmayan ziyaretçinin açılışı hata üretmemeli")
        # Demoya gir, çık: demo kartı yine hatasız gelmeli
        sayfa.locator("main button:visible").filter(has_text="Örnek verilerle dene").click()
        sayfa.wait_for_selector("text=Genel bakış")
        sayfa.get_by_role("button", name="Demodan çık").click()
        sayfa.locator("main button:visible").filter(has_text="Kaldığın yerden devam et").wait_for()
        sayfa.wait_for_load_state("networkidle")
        self.assertEqual((konsol, hatali), ([], []), "çıkıştan sonraki açılış ekranı hata üretmemeli")
        bag.close()

    def test_demo_alanlari_dolunca_ayrilan_alanla_girer(self):
        # 15 Aralık 2026: yük 200 alanı doldurunca ajan dört gece hiç içeri giremedi. Alan yükten önce ayrılır.
        senaryo.hazirla(self.adres)
        self.addCleanup(senaryo.AYRILAN.clear)
        basliklar = {"Host": senaryo.ALAN_ADI, "X-Forwarded-Proto": "https", "Origin": f"https://{senaryo.ALAN_ADI}", "Content-Type": "application/json"}
        durum = 201
        once = set(os.listdir(os.path.join(self.veri, "demo")))
        try:
            while durum == 201:
                try:
                    durum = urllib.request.urlopen(urllib.request.Request(self.adres + "api/demo", data=b"{}", headers=basliklar), timeout=30).status
                except urllib.error.HTTPError as e:
                    durum = e.code
            self.assertEqual(durum, 503, "alanlar dolunca yeni ziyaretçi 503 almalı (sınır yerinde)")
            for rol in senaryo.ROLLER:
                for _ in range(2):  # her persona yeni tarayıcı oturumu açar
                    bag = self.tarayici.new_context(viewport={"width": 1280, "height": 800})
                    bag.set_default_timeout(15000)
                    sayfa = bag.new_page()
                    senaryo.basla(sayfa, self.adres, rol)
                    senaryo.ADIMLAR[rol][0][1](sayfa)
                    bag.close()
        finally:  # sonraki testler yeni alan açabilsin
            for ad in set(os.listdir(os.path.join(self.veri, "demo"))) - once:
                os.remove(os.path.join(self.veri, "demo", ad))

    def test_senaryo_her_rolde_butun_adimlari_tamamlar(self):
        takilan = []
        for rol in senaryo.ROLLER:
            for genislik in (1280, 360):  # ajanın gezgin/form ve telefon personaları
                bag = self.tarayici.new_context(viewport={"width": genislik, "height": 800})
                bag.set_default_timeout(15000)
                sayfa = bag.new_page()
                try:
                    senaryo.basla(sayfa, self.adres, rol)
                except Exception as e:
                    takilan.append(f"{rol}/{genislik}/basla: {str(e).splitlines()[0]}")
                    bag.close()
                    continue
                # Ajanın form personası adımları ikinci kez gezer: son adımın açık bıraktığı pencere ilk adımı örtmemeli
                adimlar = senaryo.ADIMLAR[rol]
                for ad, fn in adimlar + adimlar[:1]:
                    try:
                        fn(sayfa)
                    except Exception as e:
                        takilan.append(f"{rol}/{genislik}/{ad}: {str(e).splitlines()[0]}")
                        sayfa.reload()
                bag.close()
        self.assertEqual(takilan, [], "adım tamamlanamadı")


    # ---- Çok gözlü tarama (15 Aralık 2026): arayüz hatalarının koruma testleri ----
    def _demo(self, genislik=1280, rol=None, yukseklik=844):
        """Yeni bağlamda yeni örnek alan açar (her test kendi alanında çalışır)."""
        bag = self.tarayici.new_context(viewport={"width": genislik, "height": yukseklik})
        bag.set_default_timeout(15000)
        self.addCleanup(bag.close)
        senaryo.vekil_kur(bag, self.adres)
        sayfa = bag.new_page()
        sayfa.goto(self.adres)
        sayfa.locator("main button:visible").filter(has_text="Örnek verilerle dene").click()
        sayfa.wait_for_selector("text=Genel bakış")
        if rol:
            sayfa.locator("select").first.select_option(rol)
            sayfa.wait_for_timeout(700)
        return sayfa

    def _ekran(self, sayfa, ad):
        """Yan menüden ekran açar; "Yönetim ve raporlar" altındakiler için önce o bölümü açar."""
        ac = sayfa.get_by_role("button", name="Menüyü aç")
        if ac.count() and ac.first.is_visible():
            ac.first.click()
        diger = sayfa.locator("aside details.nav-more")
        if not diger.evaluate("d => d.open"):
            diger.locator("summary").click()
        sayfa.locator("aside button").filter(has_text=ad).first.click()
        sayfa.wait_for_timeout(300)

    def test_m34_kayit_satiri_klavyeyle_acilir(self):
        # Satır odaklanabiliyordu ama Enter/Boşluk pencereyi açmıyordu: odak açılan pencerenin "Kapat" düğmesine
        # geçiyor, aynı tuş onu tıklıyordu.
        sayfa = self._demo()
        senaryo.menu(sayfa, "Destek kayıtları")
        for tus in ("Enter", " "):
            satir = sayfa.locator("main tbody tr").first
            satir.focus()
            sayfa.keyboard.press(tus)
            sayfa.wait_for_timeout(300)
            self.assertEqual(sayfa.locator("[role=dialog]").count(), 1, f"{tus!r} kaydı açmadı")
            sayfa.keyboard.press("Escape")
            sayfa.locator("[role=dialog]").first.wait_for(state="detached")


    def test_m6_genel_bakis_onay_sayisi_gelen_kutusuyla_ayni(self):
        # Genel bakış "Onay bekleyen" ve "N kayıt onay bekliyor" karşı bölümde bekleyenleri de sayıyordu: Ayşe'de 2,
        # rozet ve gelen kutusunda 1; Okan'da "1 kayıt onay bekliyor", gelen kutusu boş.
        import re
        for rol in ("u-top", "u-sev", "u-mal", "u-stk", ""):
            sayfa = self._demo(rol=rol or None)
            kart = sayfa.locator(".stat").filter(has_text="onay bekleyen").first
            sayi = int(kart.locator("strong").inner_text().split()[0].replace("kayıt", ""))
            oncelik = sayfa.locator(".attention-row").filter(has_text="senden onay bekliyor").inner_text()
            self.assertEqual(int(re.match(r"\d+", oncelik).group()), sayi, rol)
            rozet = sayfa.locator("aside nav button").filter(has_text="Onay kutusu").locator("b")
            self.assertEqual(int(rozet.inner_text()) if rozet.count() else 0, sayi, f"{rol}: rozet")
            senaryo.menu(sayfa, "Onay kutusu")
            sayfa.wait_for_timeout(300)
            kutu = sayfa.locator("main").inner_text()
            if sayi == 0:
                self.assertIn("Sonuçlandırabileceğin bekleyen kayıt yok", kutu, rol)
            else:
                self.assertNotIn("Sonuçlandırabileceğin bekleyen kayıt yok", kutu, rol)


    def test_m24_kayit_listesi_destek_tarihine_gore_sirali(self):
        # Liste "DESTEK / TARİH" sütunuyla açılıyor ama giriş sırasıyla geliyordu (14 Ara, 15 Ara, 12 Ara, 8 Ara, 12 Ara…).
        sayfa = self._demo()
        senaryo.menu(sayfa, "Destek kayıtları")
        kayitlar = sayfa.evaluate("fetch('/api/state').then(r => r.json()).then(v => v.state.supports.map(r => [r.code, r.start]))")
        bekle = lambda ters: [k for k, _ in sorted(kayitlar, key=lambda x: (x[1], x[0]), reverse=ters)]
        gorunen = lambda: sayfa.locator("main tbody tr strong.code").all_inner_texts()
        self.assertEqual(gorunen(), bekle(True), "varsayılan: destek tarihi, yeniden eskiye")
        sayfa.get_by_label("Sıralama").select_option("date-asc")
        sayfa.wait_for_timeout(200)
        self.assertEqual(gorunen(), bekle(False), "eskiden yeniye")


    def test_m19_raporlar_eylem_satiri_telefonda_sarar(self):
        # 390 px'te önizleme eylem satırı kartın dışına taşıyordu: "Tümünü yazdır" görünmüyor, kaydırılamıyordu.
        sayfa = self._demo(genislik=390)
        self._ekran(sayfa, "Raporlar")
        # Ölçüm kaydırmadan yapılır: scrollIntoView taşan düğmeyi overflow:hidden kartın içinde kaydırıp gizlerdi.
        olcu = sayfa.get_by_role("button", name="Tümünü yazdır").evaluate(
            "b => { const p = b.closest('.panel'); return { sag: b.getBoundingClientRect().right, kart: p.getBoundingClientRect().right,"
            " kayma: p.scrollLeft, sayfa: document.documentElement.scrollWidth }; }")
        self.assertLessEqual(olcu["sag"], olcu["kart"] + 0.5, f"düğme kartın dışında: {olcu}")
        self.assertEqual(olcu["kayma"], 0)
        self.assertLessEqual(olcu["sayfa"], 390)


    def test_m17_ekranin_adresi_var_yenileme_geri_ve_dil_yeri_korur(self):
        # Adres her ekranda "/" kalıyordu: yenileme Genel bakış'a dönüyor, geri tuşu uygulamadan çıkıyor, "English"
        # seçili raporu, tarihleri ve arama metnini siliyordu.
        sayfa = self._demo()
        senaryo.menu(sayfa, "Destek kayıtları")
        self.assertTrue(sayfa.url.endswith("#/kayitlar"), sayfa.url)
        sayfa.get_by_label("Kayıt ara").fill("Kadir")
        sayfa.wait_for_timeout(200)
        self.assertIn("ara=Kadir", sayfa.url)
        sayfa.reload()
        sayfa.wait_for_selector("main h1")
        self.assertEqual(sayfa.locator("main h1").inner_text(), "Destek kayıtları")
        self.assertEqual(sayfa.get_by_label("Kayıt ara").input_value(), "Kadir")
        # Kayıt açılınca adres kaydı gösterir; yenileyince aynı kayıt açılır.
        kod = sayfa.locator("main tbody tr strong.code").first.inner_text()
        sayfa.locator("main tbody tr").first.click()
        sayfa.wait_for_timeout(200)
        self.assertIn("kayit=" + kod, sayfa.url)
        sayfa.reload()
        sayfa.locator("[role=dialog]").wait_for()
        self.assertIn(kod, sayfa.locator("[role=dialog]").inner_text())
        sayfa.keyboard.press("Escape")
        sayfa.locator("[role=dialog]").first.wait_for(state="detached")
        self.assertNotIn("kayit=", sayfa.url)
        # Raporlar: Personel raporu ve başlangıç tarihi dil değişiminden sonra da seçili.
        self._ekran(sayfa, "Raporlar")
        sayfa.locator(".report-card").filter(has_text="Personel raporu").click()
        sayfa.get_by_label("Başlangıç").fill("2026-11-20")
        sayfa.wait_for_timeout(200)
        self.assertIn("rapor=personel", sayfa.url)
        self.assertIn("bas=2026-11-20", sayfa.url)
        sayfa.locator("aside").get_by_role("button", name="English").click()
        sayfa.locator("html[lang=en]").wait_for(state="attached")
        sayfa.wait_for_selector("main h1")
        self.assertNotEqual(sayfa.locator("main h1").inner_text(), "Workforce, in the right place.")
        self.assertIn("rapor=personel", sayfa.url)
        self.assertEqual(sayfa.get_by_label("Start").input_value(), "2026-11-20")
        self.assertEqual(sayfa.locator(".report-card.selected").count(), 1)
        self.assertEqual(sayfa.locator(".report-card").nth(3).get_attribute("class"), "report-card selected")
        # Geri tuşu uygulamadan çıkmaz, önceki ekrana döner.
        sayfa.go_back()
        sayfa.wait_for_timeout(300)
        self.assertIn("#/kayitlar", sayfa.url)
        self.assertEqual(sayfa.locator("main h1").inner_text(), "Support records")


    # ---- Ciddiyet 1 (toplu) ----
    def test_m7_m8_turkce_alan_ingilizceye_gecince_duzey_adlari_gecmis_ve_baslik_ingilizce(self):
        # Türkçe açılan alan İngilizceye geçince "All bölüms", "Bölüm level support", geçmişte "Örnek çalışma alanı
        # hazırlandı", "Destek onaylandı"; sekme başlığı Türkçe kalıyordu.
        import re
        sayfa = self._demo()
        senaryo.menu(sayfa, "Onay kutusu")
        sayfa.locator("main .approval-card").first.get_by_role("button", name="Onayla", exact=True).click()
        sayfa.locator(".toast").filter(has_text="onaylandı").wait_for()
        sayfa.locator("aside").get_by_role("button", name="English").click()
        sayfa.locator("html[lang=en]").wait_for(state="attached")
        sayfa.wait_for_selector("main h1")
        self.assertNotIn("Bölümler arası", sayfa.title())
        sayfa.goto(self.adres.rstrip("/") + "/#/kayitlar")
        sayfa.wait_for_selector("main h1")
        secenekler = sayfa.locator("select[aria-label=Department] option").all_inner_texts()
        self.assertIn("All departments", secenekler)
        self.assertIn("Support records", sayfa.title())
        sayfa.goto(self.adres.rstrip("/") + "/#/gecmis")
        sayfa.wait_for_selector(".timeline strong")
        metin = sayfa.locator(".timeline strong, .timeline p").all_inner_texts()
        self.assertTrue(any("Support approved" in x for x in metin), metin)
        # Gerekçe kullanıcının yazdığıdır, çevrilmez (karar, 1 Ocak 2027). Yalnız kaydın kendi gerekçesiyle birebir aynı son
        # bölüm ayrılır; eylem adı, kayıt numarası, durum ve öteki ayrıntılarda Türkçe kalmamalı.
        gerekce = sayfa.evaluate("""async () => { const g = await (await fetch('/api/state')).json(), o = {};
            for (const r of (g.state ?? g).supports) o[r.code] = [r.reason, r.cancelReason, r.issueNote].filter(Boolean); return o; }""")

        def bizim(x):
            kod = x.split(" · ")[0]
            son = next((g for g in gerekce.get(kod, []) if x.endswith(" · " + g)), None)
            return x[:-len(" · " + son)] if son else x
        gerekceli = [x for x in metin if bizim(x) != x]
        self.assertTrue(gerekceli, "örnek veride gerekçeli satır yok: gerekçe kuralı denenmedi")
        turkce = [x for x in metin if re.search(r"[çğıöşüÇĞİÖŞÜ]", bizim(x))]
        self.assertEqual(turkce, [], "İngilizce geçmişte gerekçe dışında Türkçe")


    def _destek_gir(self, sayfa, **alanlar):
        """Sunucuya doğrudan destek kaydı gönderir (arayüzün kullandığı uç); yanıt JSON'unu döndürür."""
        kayit = {"fromDept": "TOP", "toDept": "SEV", "personIds": ["p1"], "breakMinutes": 0, "realized": False, "note": "", "shiftId": None, **alanlar}
        return sayfa.evaluate("""async p => { const g = await (await fetch('/api/state')).json();
            const r = await fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'support', payload: p, revision: g.revision }) });
            return { ok: r.ok, body: await r.json() }; }""", kayit)

    def test_m11_m67_m80_m84_liste_yili_suresi_ve_tarih_bicimi(self):
        # Ertesi yıldaki destek listede "31 Ara" (yılsız), 30 saatlik destek "06:00–12:00 (+1 gün)" (6 saat gibi),
        # Onay kutusunda "07 Ara", puantajda ISO tarih "2026-12-15".
        import re
        sayfa = self._demo()
        # En çok 365 gün ileri girilir (lib/domain.mjs FUTURE_DAYS). 1 Ocak'ta +364 gün aynı yılın 31 Aralık'ıdır: test
        # "2027" arayıp yılsız "31 Ara" buldu, PR kırmızı oldu (1 Ocak 2027). O gün +365 gün ertesi yıla geçer; artık yılın
        # 1 Ocak'ında bile ertesi yıla ulaşılamazsa aynı yılın kaydı yılsız gösterilmeli.
        ileri_gun = bugun() + timedelta(days=364)
        if ileri_gun.year == bugun().year:
            ileri_gun = bugun() + timedelta(days=365)
        ileri = ileri_gun.isoformat()
        self.assertTrue(self._destek_gir(sayfa, start=ileri + "T09:00", end=ileri + "T12:00")["ok"])
        sayfa.reload()
        senaryo.menu(sayfa, "Destek kayıtları")
        satir = sayfa.locator("main tbody tr").first.inner_text()
        if ileri_gun.year != bugun().year:
            self.assertIn(ileri[:4], satir)
        else:
            self.assertNotIn(ileri[:4], satir)
        self.assertIn("3 sa", satir)
        senaryo.menu(sayfa, "Onay kutusu")
        self.assertIsNone(re.search(r"\b0\d (Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara)\b", sayfa.locator("main").inner_text()))
        self._ekran(sayfa, "Veri ve kontroller")
        self.assertIsNone(re.search(r"\d{4}-\d{2}-\d{2}", sayfa.locator("main").inner_text()))


    def test_m60_m73_odak_geri_doner_gecerli_ekran_ve_icerige_gec(self):
        # Escape odağı <body>'ye düşürüyordu; yan menüde geçerli ekran işaretli değildi, "İçeriğe geç" yoktu.
        sayfa = self._demo()
        senaryo.menu(sayfa, "Destek kayıtları")
        self.assertEqual(sayfa.locator("aside nav button[aria-current=page]").inner_text().strip(), "Destek kayıtları")
        satir = sayfa.locator("main tbody tr").first
        satir.focus()
        sayfa.keyboard.press("Enter")
        sayfa.locator("[role=dialog]").wait_for()
        sayfa.keyboard.press("Escape")
        sayfa.locator("[role=dialog]").first.wait_for(state="detached")
        self.assertTrue(satir.evaluate("e => e === document.activeElement"), "odak satıra dönmedi")
        yeni = sayfa.get_by_role("button", name="Yeni destek")
        yeni.focus()
        sayfa.keyboard.press("Enter")
        sayfa.locator("[role=dialog]").wait_for()
        sayfa.keyboard.press("Escape")
        sayfa.locator("[role=dialog]").first.wait_for(state="detached")
        self.assertTrue(yeni.evaluate("e => e === document.activeElement"), "odak Yeni destek'e dönmedi")
        sayfa.reload()
        sayfa.wait_for_selector("main h1")
        sayfa.keyboard.press("Tab")
        self.assertEqual(sayfa.evaluate("document.activeElement.textContent"), "İçeriğe geç")
        sayfa.keyboard.press("Enter")
        self.assertEqual(sayfa.evaluate("document.activeElement.id"), "icerik")

    def test_kararlar_15_ara_onay_uyarisi_gerekce_ve_puantaj_gizliligi(self):
        sayfa = self._demo(rol="u-sev")
        senaryo.menu(sayfa, "Onay kutusu")
        kart = sayfa.locator("main .approval-card").filter(has_text="DST-0003")
        self.assertNotIn("Yıllık izin", kart.inner_text(), "izin türü bölüm yöneticisine gösterildi")
        # Kısa ret gerekçesi kabul edilmez
        kart.get_by_role("button", name="Reddet").click()
        dlg = sayfa.locator("[role=dialog]")
        dlg.get_by_label("Ret gerekçesi").press_sequentially("olmaz")
        sayfa.get_by_role("button", name="Gerekçeyle reddet").click()
        self.assertIn("en az 10 karakter", dlg.locator("[role=alert]").inner_text())
        sayfa.keyboard.press("Escape")
        # İşe gelmediği gün: onay tek tıkla geçmez
        kart.get_by_role("button", name="Onayla").click()
        self.assertIn("işe gelmemiş görünüyor", dlg.inner_text())
        self._goruntu(sayfa, "onay-uyarisi")
        sayfa.get_by_role("button", name="Yine de onayla").click()
        kart.wait_for(state="detached")
        # Puantaj ekranı yalnız kendi bölümünü listeler
        self._ekran(sayfa, "Veri ve kontroller")
        liste = sayfa.locator("section.panel").filter(has_text="Yüklü puantaj verileri").inner_text()
        self.assertIn("Cengiz Bal", liste)
        self.assertNotIn("Kadir Özer", liste)
        self.assertNotIn("Raporlu", liste)
        self._goruntu(sayfa, "puantaj")

    def _goruntu(self, sayfa, ad):
        klasor = os.environ.get("DESTEK_GORUNTU")
        if klasor:
            sayfa.screenshot(path=os.path.join(klasor, ad + ".png"))

    def _destek_formu(self, sayfa, gun, veren="TOP", alan="SEV", vardiya="A"):
        sayfa.get_by_role("button", name="Yeni destek").click()
        dlg = sayfa.locator("[role=dialog]")
        dlg.get_by_label("Destek veren bölüm").select_option(veren)
        dlg.get_by_label("Destek alan bölüm").select_option(alan)
        dlg.get_by_label("Tarih").fill(gun)
        dlg.get_by_label("Vardiya").select_option(vardiya)
        return dlg

    def test_kalabalik_bolumde_personel_arama(self):
        """DST-08: 100+ kişilik bölümde ad ya da sicille aranır, seçilen üste çıkar, onay kutusu ezilmez."""
        sayfa = self._demo()
        # Ağ yolu vekilin (vekil_kur) elinde: yanıt tarayıcıda çoğaltılır
        sayfa.add_init_script("""const asil = window.fetch; window.fetch = async (...a) => {
          const y = await asil(...a); if (!String(a[0]).includes('/api/state') || !y.ok) return y;
          const v = await y.clone().json(); const ornek = v.state?.people.find(p => p.name === 'Okan Taş'); if (!ornek) return y;
          for (let i = 0; i < 100; i++) v.state.people.push({ ...ornek, id: 'k' + i, code: 'K' + (1000 + i), name: 'Kalabalık Deneme ' + i });
          return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } }); }""")
        sayfa.reload()
        dlg = self._destek_formu(sayfa, (bugun() - timedelta(days=2)).isoformat(), veren="MAL", alan="STK", vardiya="C")
        self.assertGreater(dlg.locator(".person-item").count(), 100)
        ara = dlg.get_by_label("Personel ara")
        ara.fill("K1077")
        self.assertEqual(dlg.locator(".person-item").count(), 1)
        ara.press("Enter")  # arama kutusunda Enter formu göndermez
        self.assertTrue(dlg.is_visible())
        kutu = dlg.locator(".person-item input[type=checkbox]").first
        kutu.focus()
        sayfa.keyboard.press("Space")
        ara.fill("okan")
        self.assertIn("Kalabalık Deneme 77", dlg.locator(".person-item").first.inner_text())
        self.assertEqual(dlg.locator(".person-item").count(), 2)
        ara.fill("")
        self.assertIn("Kalabalık Deneme 77", dlg.locator(".person-item").first.inner_text())
        for genislik in (1280, 390):
            sayfa.set_viewport_size({"width": genislik, "height": 900})
            olcu = kutu.bounding_box()
            self.assertGreaterEqual(min(olcu["width"], olcu["height"]), 16, f"{genislik} px: {olcu}")
            self._goruntu(sayfa, f"personel-arama-{genislik}")
        kutu.click()
        self.assertEqual(dlg.locator(".person-item.checked").count(), 0)
        # Toplu girişteki "Kişileri sabitle" aynı aramayı kullanır
        sayfa.set_viewport_size({"width": 1280, "height": 900})
        sayfa.reload()
        sayfa.get_by_role("button", name="Toplu giriş").first.click()
        dlg = sayfa.locator("[role=dialog]")
        dlg.get_by_label("Destek veren bölüm").select_option("MAL")
        dlg.get_by_label("Personel ara").fill("K1055")
        self.assertEqual(dlg.locator(".pin-people > label").count(), 1)
        dlg.locator(".pin-people > label").first.click()
        dlg.get_by_label("Personel ara").fill("")
        self.assertIn("Kalabalık Deneme 55", dlg.locator(".pin-people > label").first.inner_text())
        self._goruntu(sayfa, "personel-arama-toplu")

    def test_vardiya_ve_kisi_basi_saat(self):
        """Saat aralığı sorulmaz: kişi 7,5 ile gelir, üstteki sayı hepsine uygulanır, 7,5'i aşan kısım mesaidir."""
        sayfa = self._demo()
        gun = (bugun() - timedelta(days=2)).isoformat()  # C vardiyası ertesi sabah biter: dünkü gece vardiyası henüz sürüyor olabilir
        sayfa.get_by_role("button", name="Yeni destek").click()
        dlg = sayfa.locator("[role=dialog]")
        self.assertEqual(dlg.locator("input[type=datetime-local], input[type=time]").count(), 0)
        for alan in ("Destek veren bölüm", "Destek alan bölüm", "Tarih", "Vardiya"):
            self.assertEqual(dlg.get_by_label(alan).input_value(), "", alan)
        sayfa.keyboard.press("Escape")
        dlg = self._destek_formu(sayfa, gun, veren="MAL", alan="STK", vardiya="C")
        for ad in ("Hüseyin Arı", "Okan Taş"):
            dlg.locator(".person-picker label").filter(has_text=ad).click()
        saat = lambda ad: dlg.get_by_label(f"{ad} destek saati")
        self.assertEqual([saat("Hüseyin Arı").input_value(), saat("Okan Taş").input_value()], ["7.5", "7.5"])
        self.assertTrue(dlg.get_by_role("button", name="Hepsine uygula").is_disabled())
        dlg.get_by_label("Kişi başı destek saati").fill("3")
        dlg.get_by_role("button", name="Hepsine uygula").click()
        self.assertEqual([saat("Hüseyin Arı").input_value(), saat("Okan Taş").input_value()], ["3", "3"])
        self.assertIn("2 kişi · toplam 6 saat", dlg.locator(".calculation").inner_text())
        saat("Okan Taş").fill("9")
        self.assertIn("mesai", dlg.locator(".person-item").filter(has_text="Okan Taş").inner_text())
        self._goruntu(sayfa, "destek-formu")
        sayfa.get_by_role("button", name="Onaya gönder").click()
        dlg.wait_for(state="detached")
        kayit = sayfa.evaluate("fetch('/api/state').then(r => r.json()).then(v => v.state.supports[0])")
        self.assertEqual(kayit["hours"], {"p4": 3, "p6": 9})
        self.assertEqual(kayit["realized"], True)
        senaryo.menu(sayfa, "Destek kayıtları")
        sayfa.get_by_label("Mesai").select_option("1")
        satir = sayfa.locator("main tbody tr").filter(has_text=kayit["code"])
        self.assertIn("C vardiyası", satir.inner_text())
        self.assertIn("sa mesai", satir.inner_text())
        self._goruntu(sayfa, "kayit-listesi")
        satir.click()
        self.assertIn("9 sa", dlg.inner_text())
        self._goruntu(sayfa, "kayit-ayrinti")

    def test_eski_saat_aralikli_kayit_acilir_ve_cevrilir(self):
        sayfa = self._demo()
        gun = (bugun() + timedelta(days=4)).isoformat()
        self.assertTrue(self._destek_gir(sayfa, start=gun + "T09:00", end=gun + "T12:00")["ok"])
        sayfa.reload()
        senaryo.menu(sayfa, "Destek kayıtları")
        sayfa.locator("main tbody tr").filter(has_text="09:00–12:00").first.click()
        dlg = sayfa.locator("[role=dialog]")
        dlg.get_by_role("button", name="Düzenle").click()
        self.assertIn("Saat aralığıyla girilmiş eski kayıt", dlg.inner_text())
        self.assertIn("Henüz bir alan değiştirilmedi", dlg.inner_text())
        dlg.get_by_role("button", name="Vardiya ve saate çevir").click()
        self.assertEqual(dlg.locator(".person-hours input").input_value(), "3")
        dlg.get_by_label("Vardiya").select_option("A")
        sayfa.get_by_role("button", name="Onaya gönder").click()
        dlg.wait_for(state="detached")
        satir = sayfa.locator("main tbody tr").first.inner_text()
        self.assertIn("A vardiyası", satir)
        self.assertIn("3 sa", satir)

    def test_kararlar_15_ara_calisma_suresi_uyarisi(self):
        sayfa = self._demo()
        dlg = self._destek_formu(sayfa, (bugun() + timedelta(days=3)).isoformat())
        dlg.get_by_label("Kişi başı destek saati").fill("13")
        dlg.locator(".person-picker label").filter(has_text="Kadir Özer").click()
        self.assertIn("11 saat sınırını aşıyor", dlg.inner_text())
        self.assertIn("5,5 saati mesai", dlg.inner_text())
        sayfa.get_by_role("button", name="Onaya gönder").click()
        dlg.wait_for(state="detached")

    def test_m45_m58_m82_gecersiz_alan_uygulama_iletisi(self):
        # Boş ret gerekçesi, eksi saat ve geçersiz parametre yalnız tarayıcı balonuyla (ya da hiç) uyarıyordu.
        sayfa = self._demo()
        senaryo.menu(sayfa, "Onay kutusu")
        sayfa.locator("main .approval-card").first.get_by_role("button", name="Reddet").click()
        sayfa.get_by_role("button", name="Gerekçeyle reddet").click()
        self.assertIn("Ret gerekçesi zorunlu.", sayfa.locator("[role=dialog] [role=alert]").inner_text())
        sayfa.keyboard.press("Escape")
        senaryo.menu(sayfa, "Genel bakış")
        dlg = self._destek_formu(sayfa, (bugun() + timedelta(days=3)).isoformat())
        dlg.locator(".person-picker label").filter(has_text="Kadir Özer").click()
        dlg.get_by_label("Kadir Özer destek saati").fill("-1")
        sayfa.get_by_role("button", name="Onaya gönder").click()
        self.assertIn("Kadir Özer destek saati en az 0 olmalı.", dlg.locator("[role=alert]").inner_text())
        sayfa.keyboard.press("Escape")
        self._ekran(sayfa, "Parametreler")
        sayfa.locator("main input[type=number]").first.fill("0")
        sayfa.get_by_role("button", name="Parametreleri kaydet").click()
        self.assertIn("en az 1 olmalı", sayfa.locator("main [role=alert]").inner_text())

    def test_m62_ana_ekran_gosterge_paneli_baglantisi_dokunma_hedefi(self):
        sayfa = self._demo()
        yukseklik = sayfa.locator(".panel-foot button").evaluate("b => b.getBoundingClientRect().height")
        self.assertGreaterEqual(yukseklik, 24)


    def test_ust_cubuk_telefonda_tasmaz_geri_bildirim_gorunur(self):
        # 18 Ara 2026: geri bildirim düğmesi üst eylemlere eklenince sol blok (menü + konum) küçülemiyor, sayfa 390 px'te
        # ~42 px yana kayıyor ve düğme ekranın dışında kalıyordu.
        for genislik in (360, 390):
            sayfa = self._demo(genislik=genislik)
            for ekran in ("Genel bakış", "Tanımlar ve kullanıcılar"):
                self._ekran(sayfa, ekran)
                sayfa.wait_for_selector("[data-geri-bildirim-dugme]")
                olcu = sayfa.evaluate("() => ({ sayfa: document.documentElement.scrollWidth,"
                                      " dugme: document.querySelector('[data-geri-bildirim-dugme]').getBoundingClientRect().right })")
                self.assertLessEqual(olcu["sayfa"], genislik, f"{genislik} px · {ekran}: {olcu}")
                self.assertLessEqual(olcu["dugme"], genislik, f"{genislik} px · {ekran}: {olcu}")

    def test_m37_m38_m75_telefonda_kayan_tablo_ipucu_ve_geri_bildirim_icerigi_ortmez(self):
        # 390 px'te tablolar ve sekmeler kartın dışına taşıyordu ama kaydırma ipucu yoktu; sayfa sonunu
        # "Geri bildirim ver" düğmesi örtüyordu.
        sayfa = self._demo(genislik=390)
        # Destek kayıtları telefonda artık karttır ve taşmaz (DST-09); taşan tablo olarak kullanıcı tanımları denenir.
        self._ekran(sayfa, "Tanımlar ve kullanıcılar")
        kap = sayfa.locator("main .table-scroll").first
        olcu = kap.evaluate("e => ({ tasar: e.scrollWidth > e.clientWidth, arka: getComputedStyle(e).backgroundImage })")
        self.assertTrue(olcu["tasar"])
        self.assertIn("radial-gradient", olcu["arka"], "kayan tabloda kenar gölgesi (kaydırma ipucu) yok")
        self._ekran(sayfa, "Tanımlar ve kullanıcılar")
        self.assertIn("radial-gradient", sayfa.locator("main .sub-tabs").evaluate("e => getComputedStyle(e).backgroundImage"))
        sayfa.goto(self.adres.rstrip("/") + "/#/kayitlar")
        sayfa.wait_for_selector("main h1")
        sayfa.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
        sayfa.wait_for_timeout(200)
        alt = sayfa.evaluate("""() => { const h = document.querySelector('[data-geri-bildirim]'); const d = h && h.shadowRoot.querySelector('button');
            const son = [...document.querySelectorAll('main footer > span')].map(e => e.getBoundingClientRect().bottom);
            return { dugme: d ? d.getBoundingClientRect().top : null, icerik: Math.max(...son) }; }""")
        if alt["dugme"] is not None:
            self.assertLessEqual(alt["icerik"], alt["dugme"], alt)


    def test_m47_m53_m55_m76_m77_m78_m79_m83_m46_liste_ve_form_metinleri(self):
        sayfa = self._demo()
        istekler = []
        sayfa.on("response", lambda r: "/api/state" in r.url and r.request.method == "POST" and istekler.append(r.status))
        # M47: Türkçe arayüzde "Dashboard" yok
        self.assertNotIn("Dashboard", sayfa.locator("body").inner_text())
        # M55, M78: yöneticinin kartı; çok kişili kayıtta kişi adlı uyarı
        senaryo.menu(sayfa, "Onay kutusu")
        kutu = sayfa.locator("main").inner_text()
        self.assertIn("Sistem yöneticisi olarak sen de sonuçlandırabilirsin", kutu)
        self.assertNotIn("Bölüm yetkilisi olarak senden", kutu)
        self.assertIn("Ebru Yalçın: İşe gelmediği gün", kutu)
        # M53: lokasyonlar arası destek iki lokasyonu da gösterir (Aktarma, Bursa → Toplama, İstanbul)
        senaryo.menu(sayfa, "Destek kayıtları")
        self.assertIn("Tuzla Aktarma Deposu → Gebze Ana Dağıtım Merkezi", sayfa.locator("main tbody").inner_text())
        # M76: sicil ve Türkçe harfsiz arama
        for q in ("1006", "Okan Tas", "cengiz bal"):
            sayfa.get_by_label("Kayıt ara").fill(q)
            sayfa.wait_for_timeout(150)
            self.assertGreater(sayfa.locator("main tbody tr").count(), 0, q)
        sayfa.get_by_label("Kayıt ara").fill("")
        # M77: ters tarih aralığı
        sayfa.get_by_label("Başlangıç tarihi").fill("2026-12-12")
        sayfa.get_by_label("Bitiş tarihi").fill("2026-12-10")
        self.assertIn("Bitiş tarihi başlangıçtan önce", sayfa.locator("main [role=alert]").inner_text())
        # M79: ayrıntıda "DESTEK ALAN"
        sayfa.get_by_role("button", name="Filtreleri temizle").click()
        sayfa.locator("main tbody tr").first.click()
        self.assertIn("DESTEK ALAN", sayfa.locator("[role=dialog]").inner_text())
        sayfa.keyboard.press("Escape")
        # M83, M46: alan bölüm listesinde veren yok; çift giriş sunucuya gitmeden söylenir
        senaryo.menu(sayfa, "Genel bakış")
        dlg = self._destek_formu(sayfa, bugun().isoformat())
        veren = dlg.get_by_label("Destek veren bölüm")
        alan = [o.strip() for o in dlg.get_by_label("Destek alan bölüm").locator("option").all_inner_texts()]
        self.assertFalse(any(o.startswith(veren.locator("option:checked").inner_text().split(" · ")[0]) for o in alan), alan)
        dlg.locator(".person-picker label").filter(has_text="Kadir Özer").click()
        sayfa.get_by_role("button", name="Onaya gönder").click()
        self.assertIn("aynı bölüme destek zaten girilmiş", dlg.locator("[role=alert]").inner_text())
        self.assertEqual(istekler, [], "yerelde görülen hata sunucuya gönderildi (konsolda 400)")

    def test_m39_m44_m48_m54_m56_m57_m63_etiketler_ve_rol_metinleri(self):
        sayfa = self._demo()
        # M44: dipnot parametreden
        sayfa.get_by_role("button", name="Yeni destek").click()
        self.assertIn("7 günden eski tarihler", sayfa.locator("[role=dialog]").inner_text())
        sayfa.keyboard.press("Escape")
        # M39, M57: Gösterge paneli kartları
        self._ekran(sayfa, "Gösterge paneli")
        kartlar = sayfa.locator("main .dash-kpis").inner_text()
        self.assertIn("Onay bekleyen (seçili dönemde)", kartlar)
        self.assertNotIn("Planlanan (onaylı, gerçekleşmemiş)", sayfa.locator("main .stat").filter(has_text="Onay bekleyen").inner_text())
        # M48: süzgeçsiz ekranda genel ipucu yok
        self._ekran(sayfa, "Dönem yönetimi")
        self.assertNotIn("Filtreleri değiştirebilir", sayfa.locator("main").inner_text())
        # M54: bölüm adı değişince rol seçicide yeni ad
        self._ekran(sayfa, "Tanımlar ve kullanıcılar")
        sayfa.locator("main .sub-tabs button").nth(1).click()
        sayfa.locator("main tbody tr").filter(has_text="Toplama").get_by_role("button", name="Düzenle").click()
        sayfa.locator("[role=dialog]").get_by_label("Ad / tanım").fill("Toplama Hattı")
        sayfa.locator("[role=dialog]").get_by_role("button", name="Kaydet").click()
        sayfa.locator(".toast").filter(has_text="Tanım kaydedildi").wait_for()
        self.assertIn("Sevgi Kara · Toplama Hattı · Bölüm yetkilisi", sayfa.locator(".test-bar select option").all_inner_texts())
        # M63: toplu girişte hatalı satır geçerlileri engellemez
        senaryo.menu(sayfa, "Genel bakış")
        sayfa.get_by_role("button", name="Toplu giriş").click()
        import tempfile
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8") as f:
            f.write("\ufeffTarih;Sicil;Vardiya;Saat\n2026-12-20;1001;A;3\n2026-12-20;9999;A;3\n")
        self.addCleanup(os.unlink, f.name)
        sayfa.locator("[role=dialog] input[type=file]").set_input_files(f.name)
        sayfa.locator("[role=dialog] .bulk-table tbody tr").first.wait_for()
        self.assertEqual(sayfa.locator("[role=dialog] .bulk-table tbody tr").count(), 1)
        self.assertIn("9999", sayfa.locator("[role=dialog] [role=status]").inner_text())
        self.assertIn("1 satır → 1 destek kaydı (aynı tarih ve vardiyadaki kişiler tek kayıtta birleşir) · toplam 3 saat, mesai 0 saat.", sayfa.locator("[role=dialog] .modal-footer").inner_text())
        self._goruntu(sayfa, "toplu-giris")
        # M56: rapor izleyicisi Onay kutusunda bekleyenleri salt okunur görür
        sayfa = self._demo(rol="u-read")
        self.assertIn("kayıt karşı bölüm onayında", sayfa.locator("main").inner_text())
        senaryo.menu(sayfa, "Onay kutusu")
        main = sayfa.locator("main").inner_text()
        self.assertIn("Salt okunur görünüm", main)
        self.assertNotIn("incele ve sonuçlandır", main)
        self.assertGreater(sayfa.locator("main tbody tr").count(), 0)

    def test_karar_geri_alinir(self):
        """DST-07: yanlış basılan onay, kararı verene ilk dakikalarda geri alma düğmesi gösterir; başka rol görmez."""
        sayfa = self._demo()
        senaryo.menu(sayfa, "Onay kutusu")
        kart = sayfa.locator(".approval-card").first
        kod = kart.locator(".code").inner_text()
        kart.get_by_role("button", name="Onayla").click()
        serit = sayfa.locator(".son-karar li").filter(has_text=kod)
        serit.wait_for()
        self.assertIn("Onaylandı", serit.inner_text())
        serit.get_by_role("button", name="Geri al").click()
        sayfa.locator(".toast").filter(has_text="Karar geri alındı").wait_for()
        self.assertEqual(sayfa.locator(".son-karar").count(), 0)
        self.assertEqual(sayfa.locator(".approval-card").filter(has_text=kod).count(), 1)
        sayfa.locator(".approval-card").filter(has_text=kod).get_by_role("button", name="Onayla").click()
        serit.wait_for()
        sayfa.locator(".test-bar select").select_option("u-read")
        senaryo.menu(sayfa, "Onay kutusu")
        self.assertEqual(sayfa.locator(".son-karar").count(), 0)

    def test_telefonda_kart_ve_suzgec_1280de_islem_dugmeleri(self):
        """DST-09: telefonda durum ilk bakışta görünür, tablo yana kaymaz, süzgeçler tek düğmede. 1280 pikselde "Uyumsuz destekler"
        satırındaki işlem düğmeleri ekranın dışında kalmaz."""
        sayfa = self._demo()
        self._ekran(sayfa, "Uyumsuz destekler")
        tablo = sayfa.locator("main .uyumsuz")
        self.assertLessEqual(tablo.evaluate("t => t.parentElement.scrollWidth - t.parentElement.clientWidth"), 1)
        sayfa.set_viewport_size({"width": 390, "height": 844})
        self.assertLessEqual(tablo.evaluate("t => t.parentElement.scrollWidth - t.parentElement.clientWidth"), 1)
        for b in tablo.locator("tbody tr").first.get_by_role("button").all():
            self.assertGreaterEqual(b.bounding_box()["height"], 48)
        self._ekran(sayfa, "Destek kayıtları")
        satir = sayfa.locator("main .kart-tablo tbody tr").first
        kod, durum = satir.locator(".code").bounding_box(), satir.locator(".badge").bounding_box()
        self.assertLess(abs(kod["y"] - durum["y"]), 12, "kayıt no ile durum aynı satırda")
        self.assertLessEqual(durum["x"] + durum["width"], 390)
        self.assertFalse(sayfa.get_by_label("Lokasyon").first.is_visible())
        self.assertTrue(sayfa.get_by_label("Kayıt ara").is_visible(), "arama kapalı süzgeçte de durur")
        sayfa.get_by_role("button", name="Süz", exact=True).click()
        sayfa.get_by_label("Durum", exact=True).select_option("approved")
        sayfa.get_by_role("button", name="Süz (1)").click()
        self.assertFalse(sayfa.get_by_label("Lokasyon").first.is_visible())
        self._ekran(sayfa, "Gösterge paneli")
        self.assertLess(sayfa.locator("main .dash-kpis .stat").first.bounding_box()["y"], 844, "ilk sayı ilk ekranda")


if __name__ == "__main__":
    unittest.main()
