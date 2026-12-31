# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 1.11.0 |
| **Son doğrulama** | 2026-12-29 · 1.11.0: bozuk CSV satırı atlananlar listesinde görünür, kapanmayan tırnakta dosya okunmaz; kurumun saat dilimi ayarı pakete girer: tests/cok-gozlu.test.mjs, npm test 192/192 · önceki: 2026-12-24 · kararı geri alma, telefonda kart görünümü (1280 ve 390 px, TR/EN); tek kurumda 50 kişi, 12.000 kayıt, 10 dakika: 0 hata (`tools/yuk-testi/kurum.mjs`); 184 test geçti · önceki: 2026-12-24 · destek formunda personel arama (100+ kişilik bölüm, 1280 ve 390 px); 179 test geçti · önceki: 2026-12-24 · 1.10.0: 12.000 destek, 30.000 puantaj, 24.000 işlem; 20 kişi aynı anda kaydetti, 20'si kabul; talep akışı telefonda TR/EN (tests/talep-ve-eszamanli.test.mjs) · önceki: 2026-12-22 · İngilizce sürüm bütün ekranlarda ve Excel dosyalarında denendi; şablon, tarih biçimi, ABD tarihleri ve dosya adları düzeltildi · önceki: 2026-12-22 · gece çalışmasında 7,5 saat uyarısı (md. 69): `npm test` 163/163 · önceki 2026-12-19 · 19 Aralık kararları (hesap + IP kilidi, IP sınırında doğru parola geçer, örnek verili kurum alanında parolalı kullanıcı gelince kimlik seçici kapanır, dolu demoda boştaki en eski alan silinir); `npm test` 147 test (tests/kararlar-19-aralik.test.mjs 5), ekran testi 22 denetim 0 bulgu, `tests/yuk/test_senaryo.py` 22 test, seçici kapalı bandı 390 ve 1280 px TR/EN taşma yok · önceki: 2026-12-18 · ön test kararları (ayrılış tarihi, izinli etiketi, demoda "X olarak" işlem, vardiya toplamı uyarısı, ortak ekran testi CI'da); `npm test` 138 test, ekran testi 22 denetim 0 bulgu · önceki: 2026-12-18 · yetki tablosu (rapor izleyicisi daraltıldı, kişi sıralaması kendi bölüm, hiyerarşi biriminden yetki, yetki değişikliği eski → yeni); `npm test` 128 test, tarayıcı senaryosu 21 test geçti · önceki: 2026-12-16 · demo giriş kartı hazır HTML olarak gelir: 130 ms gecikmeli yerel telefon ölçümünde ilk açılış (LCP) 2,85 → 2,13 sn; `npm test` 114 test geçti · önceki: 2026-12-02 · kurulum kiti dalı main ile birleştirildi (denetim düzeltmeleri dahil); `npm test` yerelde geçti, CI'da ağsız duman testi |
| **Test** | `npm test`, ekran testi `tests/ekran/` (CI) (+ Windows paket iş akışı) |
| **Demo** | https://destek.ysfdurak.com/ |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d`; kurum kurulum kiti GitHub Releases (`kurulum/KURULUM.md`) |
| **Bilinen sınır** | Gerçek kurumda pilot yok. |
| **Sonraki adım** | ghcr paketini herkese açık yap (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
