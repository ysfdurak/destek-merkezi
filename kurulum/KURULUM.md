# Destek Merkezi · Kurumda kurulum rehberi

Bu rehber, Destek Merkezi'ni bir şirketin **kendi sunucusunda** (Docker) kurmak içindir. Tek bir Windows bilgisayarda ya da Windows sunucuda kurulum için: [../KURULUM.md](../KURULUM.md) (hazır Windows paketi, Node.js gerekmez).

> **Kısaca:** Varsayılan hâlde dışarıya hiçbir şey göndermez. Veri kurumun sunucusundaki tek bir SQLite dosyasında durur, her gece yedeklenir. Kurulum bildirimi ve sürüm kontrolü yalnız yönetici açarsa çalışır.

Lisans: PolyForm Shield 1.0.0. Kurum içinde kullanım ücretsizdir, izin gerekmez. Kullanıyorsanız haber verirseniz sevinirim: iletisim@ysfdurak.com

## İçindekiler

1. [Hangi yolu seçmeli?](#1-hangi-yolu-seçmeli)
2. [Yol A: Kendi sunucusunda Docker](#2-yol-a-kendi-sunucusunda-docker)
3. [İnternetsiz kurulum](#3-internetsiz-kurulum)
4. [İlk giriş](#4-ilk-giriş)
5. [Ayarlar](#5-ayarlar)
6. [Haberleşme: kurulum bildirimi ve sürüm kontrolü](#6-haberleşme-kurulum-bildirimi-ve-sürüm-kontrolü)
7. [BT için: veri nerede, dışarıya ne gider?](#7-bt-için-veri-nerede-dışarıya-ne-gider)
8. [Yedek ve geri yükleme](#8-yedek-ve-geri-yükleme)
9. [Güncelleme](#9-güncelleme)
10. [Sınırlar ve ölçek](#10-sınırlar-ve-ölçek)
11. [Sorun giderme](#11-sorun-giderme)
12. [Geliştirici: yeni sürüm](#12-geliştirici-yeni-sürüm)
13. [English summary](#english-summary)

## 1. Hangi yolu seçmeli?

| Durum | Yol |
|---|---|
| Linux sunucu ya da Docker kurulu bir makine var, kullanıcılar tarayıcıdan bağlanacak | **Yol A: Docker** (bu belge) |
| Sunucu internete çıkamıyor | Yol A + [internetsiz kurulum](#3-internetsiz-kurulum) |
| Yalnız Windows var, Docker yok | [Windows hazır paketi](../KURULUM.md) (`destek-merkezi-<sürüm>-windows-x64.zip`) |

İki yolda da uygulama ve veri yapısı aynıdır.

## 2. Yol A: Kendi sunucusunda Docker

Gereken: Docker Engine 24+ ve Compose, kullanıcıların açacağı bir alan adı ve HTTPS sertifikası (ters vekil, ör. Caddy).

```bash
# 1) Kurulum kitini indirin ve açın (GitHub Releases → destek-merkezi-<sürüm>-kurulum-kiti.zip)
unzip destek-merkezi-1.10.0-kurulum-kiti.zip && cd destek-merkezi-1.10.0-kurulum-kiti

# 2) Ayar dosyası
cp .env.ornek .env
nano .env     # DESTEK_BASE_URL, DESTEK_ILK_YONETICI, DESTEK_ILK_SIFRE (en az 12 karakter)

# 3) Başlatın
docker compose up -d
docker compose ps          # "healthy" görünmeli
docker compose logs destek # "İlk yönetici oluşturuldu" satırı
```

4) HTTPS: `Caddyfile.ornek`'teki alan adını değiştirip sunucudaki Caddy'ye ekleyin (`sudo cp Caddyfile.ornek /etc/caddy/Caddyfile && sudo systemctl reload caddy`). IIS ya da nginx kullanıyorsanız aynı kural: `https://<alan adı>` → `http://127.0.0.1:8080`, **Host başlığı olduğu gibi iletilmeli** ve istemcinin adresi eklenmeli (nginx: `proxy_set_header Host $host; proxy_set_header X-Forwarded-For $remote_addr;`; yoksa giriş denemesi sınırı bütün çalışanlar için ortak sayılır).

### Nasıl çalışır?

- Uygulama konteynerde düz HTTP ile `8080` portunda çalışır; port yalnız `127.0.0.1`'e açılır, dışarıdan doğrudan erişilemez.
- HTTPS'i önündeki ters vekil sağlar. Uygulama yalnız `DESTEK_BASE_URL` alan adından gelen istekleri kabul eder, başka kökenden gelen POST'ları reddeder.
- Konteyner root olmadan (`node` kullanıcısı), salt okunur dosya sistemiyle, Linux yetkileri kapalı çalışır; yazma yalnız veri birimine (`/data`) ve `/tmp`'ye.
- Çalışma alanı **boş** başlar: örnek personel, bölüm ya da kayıt yoktur. Personel ve bölümler Tanımlar ekranından ya da Excel aktarımıyla eklenir.

## 3. İnternetsiz kurulum

İnternete çıkan bir makinede Release sayfasından şu dosyaları indirin: `destek-merkezi-<sürüm>-docker-imaji.tar.gz`, `destek-merkezi-<sürüm>-kurulum-kiti.zip`, `SHA256SUMS.txt`.

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing        # dosyalar bozulmadan geldi mi
docker load -i destek-merkezi-1.10.0-docker-imaji.tar.gz
# sonra bölüm 2'deki adımlar (docker compose up -d)
```

Uygulama çalışırken internete ihtiyaç duymaz; CI'daki duman testi imajı **ağsız** (`--network none`) başlatıp giriş, yedek ve yeniden başlatmayı dener.

## 4. İlk giriş

1. `https://<alan adı>` → `DESTEK_ILK_YONETICI` ve `DESTEK_ILK_SIFRE` ile girin.
2. **Parolanı değiştir** ile parolayı değiştirin, sonra `.env`'deki `DESTEK_ILK_SIFRE` satırını silin (değişken ikinci açılışta zaten yok sayılır).
3. **Tanımlar** → lokasyon, bölüm ve personel (elle ya da Excel aktarımıyla).
4. **Tanımlar → Kullanıcı ve yetkiler** → bölüm sorumlularını ve onaycıları ekleyin.
5. **Ayarlar** → onay süresi, puantaj kontrolleri, haftalık kapanış.
6. Çalışanlara bilgilendirme: [../docs/KVKK_VE_CALISAN_BILGILENDIRME.md](../docs/KVKK_VE_CALISAN_BILGILENDIRME.md).

İlk yönetici değişkenleri boş bırakıldıysa: `docker compose exec destek node server/kur.mjs` (ad, e-posta ve parolayı sorar).

## 5. Ayarlar

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DESTEK_BASE_URL` | (zorunlu) | Kullanıcıların açtığı HTTPS adres |
| `DESTEK_SAAT_DILIMI` | boş (Türkiye) | Kurumun saat dilimi, ör. `Europe/London`. Gün sınırı, form saatleri, e-posta ve gece yedeği buna göredir. Windows kurulumunda `ayarlar.json` → `"saatDilimi"` / Time zone of the organisation |
| `DESTEK_ILK_YONETICI`, `DESTEK_ILK_SIFRE`, `DESTEK_ILK_AD` | boş | İlk yönetici; çalışma alanı boşsa bir kez kurulur. Parola en az 12 karakter, geçersizse uygulama açılmaz |
| `BACKUP_HOUR`, `BACKUP_KEEP` | 2, 30 | Gece yedeğinin saati (kurumun saati) ve saklanan kopya sayısı |
| `DESTEK_MAIL_MODE` | `off` | `off`: gönderilmez, taslak hazırlanır · `test`: yalnız test alıcısına · `live`: canlı |
| `DESTEK_GRAPH_TENANT_ID`, `DESTEK_GRAPH_CLIENT_ID`, `DESTEK_GRAPH_SECRET`, `DESTEK_MAIL_SENDER` | boş | Microsoft 365 uygulama kaydı (Mail.Send, uygulama izni). Ayrıntı: [../KURULUM.md › Microsoft 365](../KURULUM.md#microsoft-365-e-posta-bağlantısı) |
| `DESTEK_MAIL_TEST_RECIPIENT` | boş | Test modunda tek alıcı |
| `DESTEK_MAIL_DOMAINS` | boş | Canlı gönderimde izin verilen alıcı alan adları (virgülle). Başka alan adına e-posta gitmez |
| `DESTEK_BILDIRIM_URL`, `DESTEK_SURUM_URL` | ysfdurak.com adresleri | Haberleşme (bölüm 6). Boş = bölüm görünmez |
| `DESTEK_LANG` | `tr` | Bildirimdeki dil |
| `DESTEK_SURUM`, `DESTEK_PORT` | 1.9.0, 8080 | Compose: imaj sürümü ve makinedeki port |

**Şöyle daha iyi olur:** E-postayı önce `test` modunda açın, Ayarlar ekranındaki "Test e-postası gönder" ile deneyin; sonra `live`'a geçin. `DESTEK_MAIL_DOMAINS` yalnız kurum alan adlarını içersin.

## 6. Haberleşme: kurulum bildirimi ve sürüm kontrolü

**Ayarlar → Kurulum ve sürüm** bölümü yalnız yöneticiye görünür.

| | Kurulum bildirimi | Sürüm kontrolü |
|---|---|---|
| Varsayılan | Sorulur; yönetici "Gönder" demeden gitmez. "Bildirmeyeceğim" derse bir daha sorulmaz | **Kapalı** |
| Ne gider | proje adı, sürüm, kuruluma özel rastgele kimlik, kurum adı, isteğe bağlı iletişim ve not, dil | proje adı + sürüm numarası |
| Ne sıklıkta | Bir kez | Yönetici Ayarlar'ı açınca, en çok günde bir |
| Ne gitmez | Personel, bölüm, destek kaydı, kullanıcı, IP listesi, kullanım verisi | Aynı |
| Kapatma | `DESTEK_BILDIRIM_URL=` boş | `DESTEK_SURUM_URL=` boş |
| İnternetsiz | "E-postayla bildir" bağlantısı | Çalışmaz |

İstek kullanıcının tarayıcısından değil **sunucudan** gider; tarayıcı güvenlik politikası (CSP) yalnız kendi adresine izin verir.

## 7. BT için: veri nerede, dışarıya ne gider?

| Konu | Yanıt |
|---|---|
| Veri | Veri birimindeki `/data/destek.sqlite` (tek dosya, SQLite). Gece yedekleri `/data/backups/` |
| Parolalar | scrypt ile tuzlanmış özet; düz metin saklanmaz. 12–200 karakter |
| Oturum | `HttpOnly`, `Secure`, `SameSite=Strict` çerez, 12 saat. Hesap başına 15 dakikada 5 hatalı denemede geçici kilit |
| Dışarıya giden | Varsayılan: **hiçbir şey**. Yalnız açıkça açılırsa: Microsoft Graph (e-posta), haberleşme (bölüm 6) |
| Ölçüm / analitik | Yok. Portföy demosundaki ölçüm kurum kipinde hiç yüklenmez, CSP dış adrese izin vermez |
| Açık port | Konteyner: 8080 (yalnız `127.0.0.1`). Dışarıya yalnız ters vekilin 443'ü |
| Konteyner | root değil, salt okunur, `cap_drop: ALL`, `no-new-privileges`, bellek 512 MB, süreç 256 |
| Kişisel veri | Çalışan adı, sicil, bölüm, vardiya ve puantaj. KVKK notları: [../docs/KVKK_VE_CALISAN_BILGILENDIRME.md](../docs/KVKK_VE_CALISAN_BILGILENDIRME.md) |

## 8. Yedek ve geri yükleme

Sunucu her gece `BACKUP_HOUR`'dan sonra tutarlı bir kopya alır (çalışırken, durdurmadan) ve son `BACKUP_KEEP` kopyayı saklar. Durum Ayarlar ekranında görünür.

```bash
# Elle yedek (çalışırken)
docker compose exec destek node server/yedek.mjs al
# Yedeği doğrulayın (bütünlük + kayıt sayıları)
docker compose exec destek node server/yedek.mjs dogrula /data/backups/destek-2026-11-30.sqlite
# Yedekleri sunucunun diskine kopyalayın (kurum yedek sistemine buradan alınır)
docker compose cp destek:/data/backups ./destek-yedek

# Geri yükleme: önce durdurun; mevcut veri silinmez, yanına "onceki-<zaman>" adıyla alınır
docker compose stop destek
docker compose run --rm destek node server/yedek.mjs geri /data/backups/destek-2026-11-30.sqlite
docker compose start destek
```

**Burada bir test daha yapalım:** Kurulumdan sonraki ilk hafta bir yedeği başka bir makinede `dogrula` ile açın. Yedeğin varlığı değil, geri yüklenebilmesi önemlidir.

## 9. Güncelleme

```bash
# .env içinde DESTEK_SURUM=<yeni sürüm>
docker compose pull && docker compose up -d
docker compose logs --tail 20 destek
```

Veritabanı yapısı açılışta kendiliğinden güncellenir. Güncellemeden önce `yedek.mjs al` çalıştırın. Sürüm notları: GitHub Releases.

## 10. Sınırlar ve ölçek

- Tek süreç, tek SQLite dosyası: birkaç yüz kullanıcı ve yüz binlerce destek kaydı için yeterli. Yazmalar sırayla işlenir (WAL).
- Yatay ölçek (birden çok konteyner) yoktur; tek konteyner çalıştırın.
- Kullanıcılar e-posta + parolayla girer. Active Directory / SSO henüz yok.

## 11. Sorun giderme

| Belirti | Neden / çözüm |
|---|---|
| "Uygulamayı ayarlanan adres üzerinden açın." | Tarayıcıdaki adres `DESTEK_BASE_URL` ile aynı değil ya da ters vekil Host başlığını değiştiriyor |
| "Geçersiz istek kaynağı." | Ters vekil `Origin`'i değiştiriyor ya da adres http:// ile açıldı |
| Konteyner açılmıyor, "İlk yönetici için geçerli bir e-posta…" | `DESTEK_ILK_SIFRE` 12 karakterden kısa ya da e-posta geçersiz |
| Giriş ekranı yerine "İlk kurulum" ekranı, kurulum reddediliyor | İlk yönetici değişkenleri boş: `docker compose exec destek node server/kur.mjs` |
| "Bildirim gönderilemedi" | Sunucu internete çıkamıyor; "E-postayla bildir" bağlantısını kullanın |
| Ayarlar'da e-posta "Gönderim kapalı" | `DESTEK_MAIL_MODE=off` (varsayılan) |

Günlük: `docker compose logs --tail 50 destek` · Sağlık: `docker compose ps`.

## 12. Geliştirici: yeni sürüm

1. `main`'e birleştirin (Test ve derleme + Docker duman testi yeşil).
2. Sürümü üç yerde güncelleyin: `package.json`, `server/surum.mjs`, `CHANGELOG.md` (test denetler).
3. `git tag v1.9.0 && git push origin v1.9.0` → **Sürüm paketi** iş akışı Release'i oluşturur. Etiket gönderilemiyorsa: Actions → Sürüm paketi → Run workflow (main).
4. Windows paketi aynı Release'e kendiliğinden eklenir (windows-paket.yml).
5. ysfdurak.com → `sunucu/olcum/surumler.json`'da `destek` sürümünü güncelleyin (PR) ve VPS'te `bash sunucu/kurulum-olcum.sh`.
6. İlk Release'ten sonra **bir kez**: GitHub → Packages → `destek-merkezi` → Package settings → Change visibility → Public (yoksa kurumlar `docker pull` yapamaz).

## English summary

Destek Merkezi (inter-department workforce support tracking) can be installed on an organisation's own server with Docker:

1. Download `destek-merkezi-<version>-kurulum-kiti.zip` from GitHub Releases, `cp .env.ornek .env`, set `DESTEK_BASE_URL`, `DESTEK_ILK_YONETICI` and `DESTEK_ILK_SIFRE` (min. 12 characters), then `docker compose up -d`.
2. Put an HTTPS reverse proxy in front (`Caddyfile.ornek`), forwarding to `127.0.0.1:8080` with the original Host header.
3. Offline: `docker load -i destek-merkezi-<version>-docker-imaji.tar.gz`, verify with `sha256sum -c SHA256SUMS.txt`.

By default **nothing leaves the server**. Data lives in a single SQLite file on the data volume, backed up nightly (`node server/yedek.mjs al | dogrula | geri`). The installation notice and the version check (Settings → Installation and version) only run if an administrator turns them on; they send the organisation name / project name and version, never staff or support records. Licence: PolyForm Shield 1.0.0, free for internal use. For a single Windows machine, use the ready Windows package instead: [../KURULUM.md](../KURULUM.md).
