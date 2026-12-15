# Değişiklikler

Sürüm numarası üç yerde aynıdır: `package.json`, `server/surum.mjs` ve bu dosya (`tests/kurulum.test.mjs` denetler).
1.8.0 öncesi ayrıntılı geçmiş: [docs/DEGISIKLIKLER_VE_KOD_REHBERI.md](docs/DEGISIKLIKLER_VE_KOD_REHBERI.md).

## [Yayımlanmamış]

Çok gözlü tarama düzeltmeleri (15 Aralık 2026).

- **Otomatik onay kendiliğinden çalışır:** demo alanında arka plan kuralları alan açıldığında/okunduğunda (dakikada en çok bir kez) çalışır; süresi dolan kayıt artık "Kuralları çalıştır" beklemez. Otomatik onay işlem geçmişinde düğmeye basana değil "Sistem"e yazılır.
- **Örnek alanın karar bilgisi tutarlı:** her onay/ret karar veren ve zamanla gelir; sistem onayı "Sistem"e ve süresinin dolduğu ana yazılır; hiçbir kayıt girilmeden onaya gönderilmiş görünmez. Onay süresi raporu karar zamanı olmayan kaydı sessizce düşürmez, notta söyler.
- **Yazdırılan kayıt listesi sayfaya sığar:** baskıda (A4 yatay) üst birim sütunları gizlenir (Excel'de kalır), hücre metni kayar ve çok sütunlu tablo küçük yazıyla basılır; Durum, Sınıf, Girildi, Karar ve Gerekçe sütunları artık kesilmez.
- **Şablonlar gerçek veriyi ezemez:** puantaj ve toplu destek şablonlarındaki örnek satırlar gerçek sicil yerine `ÖRNEK-1…` taşır ve içe aktarmada (tarayıcıda ve sunucuda) "Şablondaki örnek satır" diye reddedilir. Önceden değiştirilmeden yüklenen puantaj şablonu bugünün gerçek puantajını eziyordu.
- **Uyumsuz destek raporu tutarlı:** reddedilen ve geri çekilen kayıt, Uyumsuz destekler ekranı ve dönem özetinde olduğu gibi raporda da uyumsuzluk sayılmaz ve "Açık" listelenmez.
- **Birim raporu:** üst düzeyde (müdürlük…) aynı birim içindeki bekleyen/reddedilen/iptal kayıt aynı hücrede iki kez sayılıyordu; artık bir kez. Not, bu sütunların toplamının kayıt sayısı olmadığını söyler.
- **Excel "Girildi" Türkiye tarihiyle:** kayıt listesinin Girildi sütunu UTC tarihini yazıyordu; 00:00–03:00 arasında girilen kayıt bir önceki güne düşüyordu. Giriş gecikmesi zaten Türkiye saatiyle hesaplanıyordu.
- **Puantaj kontrol listesi:** destek günü bitmeden (bugün ya da ileri tarihli planlı kayıt) "Puantaj verisi yok" uyarısı çıkmaz; geri çekilen ve reddedilen kaydın uyarısı listede görünmez; başlık açık ve incelenen uyarı sayısını satırlarla tutarlı gösterir.
- **Değişiklik yapılmadan gönderme onayı bozmaz:** onaylı ya da bekleyen kayıtta "Düzenle" → hiçbir alan değişmeden "Onaya gönder" artık kaydı yeniden onaya düşürmez (Kesinleşen sayısı düşmüyordu, bekleyenin süresi uzamıyordu); düğme bir alan değişene kadar kapalıdır, sunucu da reddeder. Reddedilen ve iptal edilen kayıt değişmeden yeniden gönderilebilir.
- **Geçmiş tarihli planlanan destek girilemez:** bitişi geçmiş destek "Planlanan" olarak gönderilemez (simetrik kural: bitişi gelmemiş destek gerçekleşen olarak girilemiyordu). Önceden geçmiş tarihli planlanan kayıt onaylansa da hiçbir zaman kesinleşmiyordu. Formda kayıt türü saatlerden otomatik seçilir; uygun olmayan seçenek kapalıdır. Örnek alandaki planlanan kayıt bitişi geçtiyse ertesi güne alınır.
- **Personel raporu:** "Personel bazında kesinleşen destek" tablosunun "Uyumsuz kayıt" sütunu bekleyen (kesinleşmemiş) kaydın uyumsuzluğunu da sayıyordu; artık yalnız kesinleşen kayıtları sayar.
- **Başlık satırlı puantaj dosyası:** üstünde başlık/açıklama satırı olan dosyada başlık satırı kendiliğinden bulunur (ilk 20 satırda en az 3 dolu metin hücresi olan ilk satır) ve "Başlık satırı" seçicisiyle değiştirilebilir. Sütunlar artık "__EMPTY" diye gelmez (boş başlık "Sütun C" olur), başlık satırı veri sayılmaz, hata iletilerindeki satır numarası Excel'deki satırla aynıdır.
- **Excel hücreleri gerçek türde:** tarih ve saat (`gg.aa.yyyy ss:dd`), süre (`[s]:dd`) ve yüzde (`%0,0`) artık metin değil; Excel'de toplanabilen, kronolojik sıralanabilen ve tarihle süzülebilen biçimli hücreler (kayıt listesi, dönem özeti, giriş gecikmesi, Dashboard). Dönem özetindeki "Uyumsuz destek (açık / toplam)" metni iki sayı satırına ayrıldı. Ekranda değerler eskisi gibi okunur.
- **İngilizce Dashboard Excel'i:** İngilizce arayüzde Dashboard dışa aktarımının sayfa adları ve başlıkları Türkçe iniyordu (nesne anahtarları derlemede çevrilmiyor). Dışa aktarım `lib/dashboard.mjs` → `dashboardSheets` ile sözlükten çevrilen metinlerle kurulur; "Bölüms" gibi bozuk başlık yerine "Kapsam" sütunu.
- **Kayıt satırı klavyeyle açılır:** Destek kayıtları listesinde odaklanan satır Enter ya da Boşluk ile açılır. Önceden Enter pencereyi açıp aynı anda (odak "Kapat" düğmesine geçtiği için) kapatıyordu; klavye kullanıcısı kaydı açamıyordu.
- **Genel bakış onay sayısı gelen kutusuyla aynı:** "Onay bekleyen" kartı ve "Öncelikli işler"deki satır karşı bölümde bekleyen kayıtları da sayıyordu (Ayşe: 2, rozet ve Onay kutusu: 1; Okan: "1 kayıt onay bekliyor", gelen kutusu boş). Kart artık "Senden onay bekleyen" (rozetle aynı sayı) ve altında "N kayıt karşı bölümün onayında"; öncelikli iş "N kayıt senden onay bekliyor". Rapor izleyicisi tüm bekleyenleri görür.
- **Geri çekilen kaydın ayrıntısı:** eski onay "Karar: …" ve "Son karar zamanı" artık geçerliymiş gibi görünmez. Ayrıntı karar geçmişini sırayla verir: onaya gönderildi → (bekleyende) son karar zamanı → karar → geri çekildi/iptal; geri çekilen kaydın kararı "Önceki karar (artık geçerli değil)" diye yazılır.
- **Kayıt listesi destek tarihine göre sıralı:** Destek kayıtları ve Onay kutusu listesi giriş sırasıyla geliyordu (farklı haftalar birbirine karışıyor, 2 Kasım için yeni girilen kayıt en üstte). Varsayılan sıra artık destek başlangıcına göre yeniden eskiye; "Sıralama" seçicisiyle eskiden yeniye ya da giriş zamanına göre sıralanabilir.
- **Raporlar telefonda:** 390 px'te önizleme eylem satırı kartın dışına taşıyordu ("Tümünü Excel'e aktar" kesik, "Tümünü yazdır" görünmüyor ve kaydırılamıyordu). Eylem düğmeleri artık alta sarar; dar ekranda başlığın altına iner.
- **Ekranların adresi var:** adres her ekranda "/" kalıyordu. Artık ekran, açık kayıt ve önemli süzgeçler adresin `#` kısmında (`#/kayitlar?ara=Ece`, `#/onay?kayit=DST-0037`, `#/raporlar?rapor=personel&bas=2026-11-20&bit=…`). Yenileme aynı ekranı ve kaydı açar, geri tuşu önceki ekrana döner (uygulamadan çıkmaz), English/Türkçe düğmesi yeri, seçili raporu, tarihleri ve arama metnini korur; ekran ve kayıt bağlantısı paylaşılabilir. E-postadaki eski `?sayfa=onay` bağlantısı çalışmaya devam eder.

Ciddiyet 1 (toplu) düzeltmeleri:

- **İngilizce arayüz (M7, M8, M35, M36, M72):** Türkçe açılmış alan İngilizceye geçince hiyerarşi düzey adları ("All bölüms", "Bölüm level support", "Giver bölüm", "Bölüms" sayfası) ve işlem geçmişi (“Örnek çalışma alanı hazırlandı”, “Destek onaylandı”) Türkçe kalıyordu; düzey adları ve geçmiş ekranda sözlükle çevrilir, Türkçe harfli (çevrilmemiş) düzey adına "s" eklenmez. Sekme başlığı arayüz dilinde ve ekranın adıyla. Birimler ve çoğullar: "3:45 h · 1 person", "30.6 h", "4 system approvals", "median 1 day". İngilizce Excel sayfa adları 31 karakterde kesilmez ("Giver-receiver matrix", "Entry delay"). Türkçe geçmişte iç kodlar görünmez: "önceki durum: Onaylandı", "Puantaj · 9 satır".
- **Tarih, süre ve sayı yazımı (M11, M41, M64, M67, M68, M80, M84; M10'un liste kısmı):** kişinin okuduğu tarih her yerde gg.aa.yyyy (puantaj tabloları, rapor alt başlığı, rapor ve baskı hücreleri, dönem listesi, kayıt geçmişi; İngilizcede gg/aa/yyyy); listelerdeki kısa tarih ("8 Ara") gün sayısını sıfırla doldurmaz ("08 Ara" yok) ve bu yıldan başka yılı yazar ("31 Ara 2099"). Liste ve uyumsuz destek tablosunun TÜR sütunu kişi sayısını tekrarlamak yerine kişi başı net süreyi gösterir ("30:00 sa"; 30 saatlik destek "06:00–12:00 (+1 gün)" diye 6 saat gibi okunuyordu). Puantaj süresi ss:dd ("8:30 sa", önizlemede "8,5" yazıyordu). Giriş gecikmesi notunda ondalık virgül ("1,9 gün"). Aynı gün ikinci kayıt iletisinde tarih gg.aa.yyyy.
- **Erişilebilirlik ve odak (M45, M58, M60, M62, M73, M82):** pencere kapanınca odak açan öğeye (kayıt satırı, "Yeni destek") döner; Escape odağı sayfanın başına düşürüyordu. Yan menüde geçerli ekran `aria-current="page"`; klavyeyle ilk durak "İçeriğe geç". Geçersiz alan tarayıcı balonu yerine uygulama içi iletiyle söylenir ("Ret gerekçesi zorunlu.", "Mola (dakika) en az 0 olmalı.", Dönem aç ve Parametreler dahil; Parametreler'de geçersiz değer önceden sessizce kaydedilmiyordu). Eksi mola canlı özette net süreyi artırmaz. Ana ekrandaki pano bağlantısının dokunma alanı 32 px.
- **Telefon düzeni (M37, M38, M75):** yana kayan tablolar ve sekme şeritleri (Destek kayıtları, Tanımlar ve kullanıcılar…) taşan kenarda gölgeyle kaydırılabildiğini gösterir; 390 px'te Durum ve Düzenle sütunları ipucusuz ekran dışındaydı. Sağ alttaki "Geri bildirim ver" düğmesi sayfanın sonunu örtmez (içerik düğmenin üstüne kadar kaydırılır).

## [1.8.0] - 2026-11-30

Kuruma hazır kurulum kiti (Docker sunucusu).

- **İlk yönetici ortam değişkeninden:** `DESTEK_ILK_YONETICI` + `DESTEK_ILK_SIFRE` (en az 12 karakter). Çalışma alanı boşsa ilk açılışta bir kez kurulur, boş başlar (örnek personel ya da kayıt yok). `node server/kur.mjs` yolu da çalışmaya devam eder.
- **Kurulum bildirimi ve sürüm kontrolü** (Ayarlar → Kurulum ve sürüm): bildirim yalnız yönetici "Gönder" derse gider (kurum adı, sürüm, isteğe bağlı iletişim). Sürüm kontrolü varsayılan kapalı; açılırsa günde en çok bir kez yalnız proje adı ve sürüm numarası sorulur. Adresler boşsa bölüm görünmez.
- **Microsoft 365 e-postası Docker'da da:** `DESTEK_MAIL_MODE`, `DESTEK_GRAPH_TENANT_ID`, `DESTEK_GRAPH_CLIENT_ID`, `DESTEK_MAIL_SENDER`, `DESTEK_MAIL_DOMAINS`, `DESTEK_GRAPH_SECRET`. Varsayılan kapalı.
- **Yedek aracı:** `node server/yedek.mjs al | dogrula <dosya> | geri <dosya>`.
- **Kurulum kiti:** `kurulum/` (compose, `.env.ornek`, Caddy örneği, KURULUM.md, ağsız duman testi). Sürüm paketi iş akışı Docker imajını ghcr.io'ya gönderir, internetsiz imaj arşivi, kurulum kiti zip'i ve SHA256 özetlerini Release'e ekler; Windows paketi de aynı Release'e eklenir.
- Belgelerde adı geçen ama depoda olmayan `.env.example` eklendi.

## [1.7.2] - 2026-11-23

Yedek ayarı doğrulaması (geçersiz `saklanacak`/`saat` değerinde sunucu açılmaz).
