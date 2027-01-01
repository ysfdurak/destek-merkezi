"""Destek Merkezi tarayıcı senaryosu: ortak ajan (ysfdurak.com/sablonlar/kurum-paketi/yuk/ajan.py) bununla girer.

Destek'in gece yük testi k6 ile API üzerinden yapılıyordu (tools/yuk-testi/senaryo.js); ekranları kullanıcı gibi gezen
ajan bu projeye hiç girmiyordu (Aralık 2026 portföy taraması). Roller demo içindeki "Yetki akışını dene" seçicisiyle
değiştirilir: sistem yöneticisi, bölüm yetkilisi, rapor izleyicisi. Ağırlıklar alan uzmanı gözüyle: bölüm yetkilileri
gün boyu destek kaydı açar ve onaylar; yönetici uyumsuzluklara bakar; izleyici arada bir rapora bakar.

Kurum kipi (demo kapalı, tek çalışma alanı, e-posta + parola): YUK_KURUM_PAROLA verilirse her rol kendi hesabıyla
giriş ekranından girer (rol seçici kurumda yoktur). Hesaplar ve örnek organizasyon: tools/yuk-kurum-tohum.mjs; PR'da
ci.yml demo koşusundan sonra kurum kipiyle ikinci kez koşar (ysfdurak.com#887 karar 8). Değişken yoksa demo davranışı aynı.
"""
import http.client
import os
import random
from urllib.parse import urlsplit

ROLLER = {"bolum": 4, "yonetici": 1, "izleyici": 1}
ROL_SECIM = {"bolum": ["u-top", "u-sev", "u-mal", "u-stk"], "izleyici": ["u-read"]}
ADRES = {}
KURUM_PAROLA = os.environ.get("YUK_KURUM_PAROLA")
KURUM_EPOSTA = {"yonetici": ["yuk-yonetici@firma.test"], "izleyici": ["yuk-izleyici@firma.test"],
                "bolum": ["yuk-toplama@firma.test", "yuk-sevkiyat@firma.test", "yuk-malkabul@firma.test", "yuk-stok@firma.test"]}


# Gece yük testinde (ysfdurak.com ortak/calistir.sh) kap DESTEK_BASE_URL=https://destek.yuk.test/ ile açılır ve ters
# vekil arkasında (proxy) çalışır; ajan ise kaba http://127.0.0.1:<port>/ ile gelir. Uygulama ayarlı adres dışındaki
# Host'a 421 döner (DNS rebinding koruması), sayfa hiç açılmaz. VPS'te bu işi Caddy yapar; burada ajanın tarayıcısı
# için aynı işi yapan küçük bir vekil kurulur: istek aynı kaba Host + X-Forwarded-Proto ile iletilir (k6 senaryosunun
# temel başlıklarıyla aynı). Haftalık ajan iş akışı bunun yerine tools/ajan-vekil.mjs (HTTPS) kullanır.
ALAN_ADI = os.environ.get("ALAN_ADI", "destek.yuk.test")
ATLA = {"connection", "keep-alive", "transfer-encoding", "content-length", "host"}


def vekil_gerekli(adres):
    """Kap ayarlı adres dışındaki Host'u reddediyorsa (421) True. https adreste (canlı site, yerel HTTPS vekil) gerekmez."""
    u = urlsplit(adres)
    if u.scheme != "http":
        return False
    b = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=30)
    try:
        b.request("GET", "/")
        return b.getresponse().status == 421
    finally:
        b.close()


def vekil_kur(baglam, adres, alan=ALAN_ADI):
    """Tarayıcının adres'e giden isteklerini Caddy gibi iletir: Host ve Origin ayarlı adrese, X-Forwarded-Proto https."""
    u = urlsplit(adres)
    kaynak = f"{u.scheme}://{u.netloc}"

    def ilet(route):
        q = route.request
        basliklar = {k: v for k, v in q.all_headers().items() if k.lower() not in ATLA and not k.startswith(":")}
        basliklar.update({"Host": alan, "X-Forwarded-Proto": "https", "X-Forwarded-Host": alan})
        if basliklar.get("origin") == kaynak:
            basliklar["origin"] = f"https://{alan}"
        b = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=60)
        try:
            yol = q.url[len(kaynak):] or "/"
            b.request(q.method, yol, body=q.post_data_buffer, headers=basliklar)
            y = b.getresponse()
            govde = y.read()
            cikis = {}
            for k, v in y.getheaders():
                if k.lower() in ATLA:
                    continue
                cikis[k] = f"{cikis[k]}\n{v}" if k in cikis else v  # birden çok Set-Cookie: Playwright satırlara böler
            route.fulfill(status=y.status, headers=cikis, body=govde)
        finally:
            b.close()

    baglam.route(kaynak + "/**", ilet)


# Gece yük testinde 1000 ziyaretçi 200 demo alanının (DEMO_MAX) hepsini ilk dakikada açar; tepede gelen ajan "Demo alanları
# şu an dolu" yanıtı alıp hiçbir ekrana giremiyordu (15 Aralık 2026, dört gece 0 adım). Ajan bu işlevi yük başlamadan
# çağırır: bir alan ayrılır, her persona aynı alana "Kaldığın yerden devam et" ile döner. Sınır gevşetilmedi.
AYRILAN = {}


def hazirla(adres):
    """Ajan için bir demo alanı ayırır; çerezi basla() her yeni tarayıcı oturumuna koyar."""
    u = urlsplit(adres)
    if KURUM_PAROLA or not vekil_gerekli(adres):  # kurum kipinde demo alanı yok; canlı site ve HTTPS vekil: ziyaretçi gibi kendi alanını açar
        return
    b = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=30)
    try:
        b.request("POST", "/api/demo", body="{}", headers={"Host": ALAN_ADI, "X-Forwarded-Proto": "https", "Origin": f"https://{ALAN_ADI}", "Content-Type": "application/json"})
        y = b.getresponse()
        govde = y.read()
        if y.status != 201:
            raise RuntimeError(f"demo alanı ayrılamadı: {y.status} {govde[:160].decode(errors='replace')}")
        cerez = next(v for k, v in y.getheaders() if k.lower() == "set-cookie" and v.startswith("destek_demo="))
        AYRILAN[adres] = cerez.split(";")[0].split("=", 1)[1]
    finally:
        b.close()


def basla(sayfa, adres, rol):
    ADRES[id(sayfa)] = adres
    if vekil_gerekli(adres):
        vekil_kur(sayfa.context, adres)
    if KURUM_PAROLA:  # kurum: giriş ekranı, rolün kendi hesabı
        sayfa.goto(adres)
        sayfa.fill("input[name=email]", random.choice(KURUM_EPOSTA[rol]))
        sayfa.fill("input[name=password]", KURUM_PAROLA)
        sayfa.get_by_role("button", name="Giriş yap").click()
        sayfa.wait_for_selector("text=Genel bakış")
        return
    if adres in AYRILAN:
        u = urlsplit(adres)
        sayfa.context.add_cookies([{"name": "destek_demo", "value": AYRILAN[adres], "domain": u.hostname, "path": "/", "httpOnly": True}])
    sayfa.goto(adres)
    # Demo kartı: yeni ziyaretçide "Örnek verilerle dene", alanı olanda "Kaldığın yerden devam et" (kullanıcının yolu)
    sayfa.locator("main button:visible").filter(has_text="Örnek verilerle dene").or_(
        sayfa.locator("main button:visible").filter(has_text="Kaldığın yerden devam et")).first.click()
    sayfa.wait_for_selector("text=Genel bakış")
    if rol in ROL_SECIM:
        sayfa.locator("select").first.select_option(random.choice(ROL_SECIM[rol]))
        sayfa.wait_for_timeout(500)


def menu(sayfa, ad, bekle="main h1, main h2"):
    oge = sayfa.locator("aside button").filter(has_text=ad).first
    # Önceki adım bir pencere açık bıraktıysa (Yeni destek) kullanıcı önce onu kapatır; açık pencere menüyü örter
    kapat = sayfa.locator("[role=dialog]:visible").get_by_role("button", name="Pencereyi kapat")
    if kapat.count():
        kapat.first.click()
        sayfa.locator("[role=dialog]").first.wait_for(state="hidden")
    ac = sayfa.get_by_role("button", name="Menüyü aç")
    if ac.count() and ac.first.is_visible():  # telefonda yan menü çekmecede: kullanıcı gibi önce "Menüyü aç"
        ac.first.click()
    oge.click()
    sayfa.wait_for_selector(bekle)


def genel(sayfa):
    menu(sayfa, "Genel bakış")


def kayitlar(sayfa):
    menu(sayfa, "Destek kayıtları")


def onay(sayfa):
    menu(sayfa, "Onay kutusu")


def uyumsuz(sayfa):
    menu(sayfa, "Uyumsuz destekler")


def yeni_destek(sayfa):
    genel(sayfa)
    d = sayfa.get_by_role("button", name="Yeni destek")
    if d.count():
        d.first.click()
        sayfa.wait_for_selector("[role=dialog], dialog[open]")


ADIMLAR = {
    "bolum": [("genel", genel), ("kayitlar", kayitlar), ("onay", onay), ("yeni_destek", yeni_destek)],
    "yonetici": [("genel", genel), ("uyumsuz", uyumsuz), ("kayitlar", kayitlar), ("onay", onay)],
    "izleyici": [("genel", genel), ("kayitlar", kayitlar)],
}
