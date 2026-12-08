"""Destek Merkezi tarayıcı senaryosu: ortak ajan (ysfdurak.com/sablonlar/kurum-paketi/yuk/ajan.py) bununla girer.

Destek'in gece yük testi k6 ile API üzerinden yapılıyordu (tools/yuk-testi/senaryo.js); ekranları kullanıcı gibi gezen
ajan bu projeye hiç girmiyordu (Aralık 2026 portföy taraması). Roller demo içindeki "Yetki akışını dene" seçicisiyle
değiştirilir: sistem yöneticisi, bölüm yetkilisi, rapor izleyicisi. Ağırlıklar alan uzmanı gözüyle: bölüm yetkilileri
gün boyu destek kaydı açar ve onaylar; yönetici uyumsuzluklara bakar; izleyici arada bir rapora bakar.
"""
import random

ROLLER = {"bolum": 4, "yonetici": 1, "izleyici": 1}
ROL_SECIM = {"bolum": ["u-top", "u-sev", "u-mal", "u-stk"], "izleyici": ["u-read"]}
ADRES = {}


def basla(sayfa, adres, rol):
    ADRES[id(sayfa)] = adres
    sayfa.goto(adres)
    sayfa.get_by_text("Örnek verilerle dene").click()
    sayfa.wait_for_selector("text=Genel bakış")
    if rol in ROL_SECIM:
        sayfa.locator("select").first.select_option(random.choice(ROL_SECIM[rol]))
        sayfa.wait_for_timeout(500)


def menu(sayfa, ad, bekle="main h1, main h2"):
    oge = sayfa.locator("aside button").filter(has_text=ad).first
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
