# App Store yayın rehberi

Bu belge, Wildbow'u App Store'a göndermek için **senin yapacağın** adımları ve **App Store Connect'e yazılacak hazır metinleri** sırasıyla verir. Kod tarafı hazır: yalnızca iPhone, sürüm 1.0.0, şifreleme beyanı, gizlilik dosyası, uygunsuz ad filtresi, oyuncu engelleme/bildirme ve Mac gerektirmeyen TestFlight yüklemesi.

## 0. Önce: sayfaların yayında olması

App Store Connect, gizlilik ve destek adreslerinin **çalışan** sayfalar olmasını ister. Bu sayfalar (`public/privacy.html`, `public/support.html`) dal `main`'e birleştirilip Cloudflare yayını tamamlanınca açılır:

- Gizlilik: <https://orman-arrow-archer.cangunes1995.workers.dev/privacy.html>
- Destek: <https://orman-arrow-archer.cangunes1995.workers.dev/support.html>

## 1. Uygulama kimliğini kaydet (bir kez)

1. <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles** → **Identifiers** → **+**.
2. **App IDs** → **App** → Description: `Wildbow`, Bundle ID: **Explicit** `com.wildbow.ormanarrow`. Ek yetenek seçme → **Register**.
3. **Membership details** sayfasındaki **Team ID**'yi not al (10 karakter).

## 2. App Store Connect'te uygulamayı oluştur

<https://appstoreconnect.apple.com> → **Uygulamalar** → **+** → **Yeni Uygulama**:

| Alan              | Değer                                                                          |
| ----------------- | ------------------------------------------------------------------------------ |
| Platform          | iOS                                                                            |
| Ad                | `Wildbow: Orman Okçusu` (30 karakter sınırı; alınmışsa `Wildbow Okçu Arenası`) |
| Birincil dil      | Türkçe                                                                         |
| Paket kimliği     | `com.wildbow.ormanarrow`                                                       |
| SKU               | `wildbow-ios`                                                                  |
| Kullanıcı erişimi | Tam erişim                                                                     |

## 3. TestFlight için API anahtarı ve GitHub gizlileri

1. App Store Connect → **Kullanıcılar ve Erişim** → **Entegrasyonlar** → **App Store Connect API** → **Ekip Anahtarları** → **+**. Ad: `GitHub`, Erişim: **Admin** (imza sertifikasını otomatik oluşturabilmesi için).
2. `.p8` dosyasını indir (**yalnızca bir kez** indirilebilir). Sayfadaki **Key ID** ve **Issuer ID**'yi not al.
3. GitHub deposu → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Dört gizli ekle:

| Ad              | Değer                                                                   |
| --------------- | ----------------------------------------------------------------------- |
| `APPLE_TEAM_ID` | 1. adımdaki Team ID                                                     |
| `ASC_KEY_ID`    | Key ID                                                                  |
| `ASC_ISSUER_ID` | Issuer ID                                                               |
| `ASC_KEY_P8`    | `.p8` dosyasının tüm metni (`-----BEGIN PRIVATE KEY-----` satırı dahil) |

Anahtarı sohbete veya koda yapıştırma; yalnızca GitHub gizli ayarlarına gir.

4. GitHub → **Actions** → **iOS TestFlight** → **Run workflow**. Yaklaşık 15–25 dakika sürer. Bitince Apple derlemeyi işler (genellikle 10–30 dakika) ve TestFlight'ta görünür.
5. App Store Connect → uygulama → **TestFlight** → **Dahili Test** → kendini ekle. iPhone'a **TestFlight** uygulamasını kur ve oyunu oradan yükle. İlk kez dışa aktarma uyumluluğu sorulmaz (beyan uygulamada).

## 4. Mağaza sayfası metinleri

**Alt başlık (30):** `Tek elle hızlı okçuluk arenası`

**Tanıtım metni (170):** `Ormanda tek parmakla yürü, yayın kendiliğinden ateş etsin. Seviye atla, yeteneklerini seç, arenada son okçu sen ol.`

**Açıklama:**

```text
Wildbow, ormanın kalbinde geçen hızlı ve akıcı bir okçuluk arenası.

• Tek elle oyna: Başparmağınla yürü, yayın en yakın rakibe kendiliğinden ateş etsin.
• Seviye atla, oyun durmasın: Kristal topla, üç yetenekten birini seç ya da ★ önerilen yeteneği bırak, oyun senin yerine seçsin.
• Çok oyunculu arenalar: Hızlı maç, 1v1 düello, takım maçları ve 32 kişilik Battle Royale.
• Botlarla antrenman: İnternet olmadan da oyna.
• Siper al, çalıda gizlen, atıl ve kaç; ok yağmurunda son okçu sen ol.

Hesap açmadan, reklamsız oynanır.
```

**Anahtar kelimeler (100):** `okçuluk,ok,yay,arena,io,battle royale,çok oyunculu,tek el,orman,aksiyon,pvp,archer`

**Destek URL'si:** destek sayfası (0. adım) · **Pazarlama URL'si:** boş bırakılabilir · **Telif hakkı:** `2026 Wildbow`

**Kategori:** Oyunlar → Aksiyon (ikincil: Oyunlar → Arcade)

**Ekran görüntüleri:** `store/screenshots/iphone-6.9/` içindeki dört dosya (1290×2796, 6,9 inç iPhone). Daha küçük iPhone boyutları için Apple bunları otomatik ölçekler.

İngilizce sayfa eklemek istersen aynı metinlerin çevirisini **Yerelleştirme** bölümüne gir.

## 5. App Gizliliği (Gizlilik etiketleri)

**Veri toplanıyor mu?** Evet. Aşağıdakilerin **hepsi**: kullanıcıya bağlı, **izleme için kullanılmıyor**, amaç yalnızca **Uygulama İşlevselliği**.

| Kategori          | Tür                     | Açıklama                                         |
| ----------------- | ----------------------- | ------------------------------------------------ |
| Tanımlayıcılar    | Kullanıcı Kimliği       | Misafir profil kimliği                           |
| Kullanıcı İçeriği | Oyun İçeriği            | İstatistik, dereceler, kozmetik, arkadaş kodları |
| Kullanıcı İçeriği | Diğer Kullanıcı İçeriği | Okçu adı                                         |

Konum, iletişim bilgisi, sağlık, satın alma, tarama geçmişi, tanılama: **toplanmıyor**. Reklam yok, izleme yok; bu yüzden "Uygulama İzleme Şeffaflığı" izni gerekmez.

## 6. Yaş derecelendirmesi

Ankette dürüst yanıtla: **Çizgi film veya fantastik şiddet** var (kansız ok atışı). **Kullanıcı tarafından oluşturulan içerik**: evet, yalnızca oyuncu adları; filtre, bildirme ve engelleme var. Sohbet yok, kumar yok, satın alma yok. Sonuç Apple'ın anketine göre belirlenir (büyük olasılıkla 9+ veya 13+).

## 7. İnceleme notu (App Review Information)

```text
Oyun misafir olarak oynanır; giriş veya demo hesap gerekmez.
- OYNA: çevrimiçi hızlı maç (boş arenalar botlarla dolar).
- Antrenman: botlarla, internet olmadan.
- Tek el düzeninde başparmakla yürünür, yay otomatik ateş eder.
- Uygunsuz adlar otomatik değiştirilir. Maç içinde ☰ menüsü → "Oyuncular" listesinden bir oyuncu engellenebilir veya bildirilebilir. Bildirimler geliştirici tarafından incelenir.
İletişim: cangunes1995@gmail.com
```

İletişim bilgisi kısmına adını, telefonunu ve bu e-postayı gir (yalnızca Apple görür).

## 8. Fiyat, ülke, gönderim

1. **Fiyatlandırma ve Kullanılabilirlik** → Ücretsiz, tüm ülkeler (veya istediklerin). AB'de yayın için **tacir (trader) beyanını** doldur.
2. Sürüm sayfasında **Derleme** bölümüne TestFlight'taki derlemeyi seç.
3. **İncelemeye Gönder**. İnceleme genellikle birkaç gün sürer; sonuç e-postayla gelir.

## Moderasyon (yayından sonra)

- Bildirimleri görmek için Cloudflare'da Worker'a bir gizli değer ekle: **Workers & Pages** → `orman-arrow-archer` → **Settings** → **Variables and Secrets** → **Add** → Tür _Secret_, ad `REPORTS_KEY`, değer uzun rastgele bir metin.
- Son bildirimler: `https://orman-arrow-archer.cangunes1995.workers.dev/api/reports?key=<REPORTS_KEY>`. Aynı oyuncuyu bir odada üç farklı kişi bildirirse adı o oda için hemen "Okçu" olur.
- E-postayla gelen silme taleplerini 30 gün içinde yanıtla (gizlilik politikasında söz verildi).
