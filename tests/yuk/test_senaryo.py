"""Ajan senaryosu ve ziyaretçi açılışı: gerçek tarayıcıyla, gece yük testindeki kap ayarıyla.

    npm run build && python3 -m unittest tests/yuk/test_senaryo.py      # Playwright Chromium ister

Neden: ortak gece yük testi (ysfdurak.com ortak/calistir.sh) kabı DESTEK_BASE_URL=https://destek.yuk.test/ ile açar,
ajan ise http://127.0.0.1:<port>/ ile gelir. Uygulama Host'u 421 ile reddettiği için senaryo "Örnek verilerle dene"
düğmesini hiç bulamadı, ajan üç gece 0 adım tamamladı (9-13 Aralık 2026). Ayrıca oturumu olmayan ziyaretçi açılışta
korumalı /api/state'i isteyip konsolda 401 görüyordu (görsel fark testi, 5 gün). İkisini de bu test yakalar.
"""
import importlib.util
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


if __name__ == "__main__":
    unittest.main()
