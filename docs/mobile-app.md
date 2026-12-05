# iOS ve Android uygulaması (Capacitor)

Oyun, mevcut web kodu değişmeden **Capacitor 8** kabuğuyla iOS ve Android uygulaması olarak paketlenir. Aynı `client/` ve `shared/` kodu web sitesinde, iPhone'da ve Android'de çalışır.

## Ne hazır

| Parça                  | Durum                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Uygulama kimliği       | `com.wildbow.ormanarrow`, ad **Wildbow** (`capacitor.config.json`). Mağazaya ilk yüklemeden önce kesinleştirilmeli; yüklendikten sonra değiştirilemez.                                                                                                                                                                                                       |
| Uygulama derlemesi     | `npm run build:app` → `dist-app/`. Uygulama her zaman çevrimiçi Cloudflare arenasına bağlanır (`.env.app` içindeki `VITE_SERVER_URL`). Antrenman (botlar) internetsiz çalışır.                                                                                                                                                                               |
| Android projesi        | `android/` (Gradle, minSdk 24, targetSdk 36, JDK 21).                                                                                                                                                                                                                                                                                                        |
| iOS projesi            | `ios/` (Swift Package Manager, iOS 15+; CocoaPods gerekmez).                                                                                                                                                                                                                                                                                                 |
| Yerel özellikler       | `client/native.js`: vuruşta titreşim (iOS WebView'da `navigator.vibrate` olmadığı için Haptics), maç sırasında ekranın açık kalması, Android geri tuşu (önce açık paneli kapatır, sonra maçtan çıkar, menüde uygulamayı arka plana alır), uygulama arka plana geçince parmakların ve seslerin bırakılması, ilk kare hazır olunca açılış ekranının kapanması. |
| Tam ekran              | Sistem çubukları gizli; çentik ve köşeler için mevcut `env(safe-area-inset-*)` düzeni kullanılır. iOS'ta WebView kaydırma/zıplama kapalı.                                                                                                                                                                                                                    |
| Simge ve açılış ekranı | Kaynaklar `assets/` içinde; `npx @capacitor/assets@4.0.0 generate --iconBackgroundColor '#10251d' --splashBackgroundColor '#10251d'` ile yeniden üretilir.                                                                                                                                                                                                   |
| Sunucu izni            | Worker, uygulamanın kökenlerine (`capacitor://localhost`, `https://localhost`) ayarsız izin verir.                                                                                                                                                                                                                                                           |
| CI                     | `.github/workflows/mobile.yml`: her push'ta Android **debug APK** üretir (Actions → çalıştırma → _wildbow-android-debug-apk_) ve iOS projesini simülatör için imzasız derler.                                                                                                                                                                                |

## Telefonda deneme

**Android (en kolayı):** Telefonun tarayıcısında şu bağlantıyı aç: <https://github.com/artemis34/orman-arrow-archer/releases/download/android-test/wildbow-test.apk>. Her push'ta en son derlemeyle yenilenir; giriş yapmak veya zip açmak gerekmez. İndirilen dosyaya dokun, tarayıcıya "bilinmeyen uygulamaları yükle" izni ver; Play Protect "tanınmayan uygulama" uyarısı verirse _Yine de yükle_'yi seç (imzasız debug sürümü olduğu için).

**Bilgisayarda Android Studio ile:**

```sh
npm ci
npm run app:android   # derler, eşitler ve Android Studio'yu açar
```

**iPhone (Mac + Xcode gerekir):**

```sh
npm ci
npm run app:ios       # derler, eşitler ve Xcode'u açar
```

Xcode'da _Signing & Capabilities_ bölümünden Apple hesabını seçip telefona kur. Ücretsiz Apple hesabıyla yapılan kurulum 7 gün geçerlidir; TestFlight ve App Store için Apple Developer Program (yıllık ücretli) gerekir.

Başka bir sunucuyla denemek için `.env.app` içindeki adresi değiştir veya derlemeden önce `VITE_SERVER_URL=... npm run build:app` kullan.

## App Store

Adım adım gönderim rehberi, hazır mağaza metinleri, gizlilik etiketi yanıtları ve TestFlight kurulumu: [app-store.md](app-store.md).

## Mağazaya kadar kalan işler

1. **Kimlik ve imza:** Uygulama kimliğini kesinleştir. Android için yükleme anahtarı (keystore) oluştur ve gizli tut; iOS için Apple Developer hesabı, sertifika ve provisioning. İmzalı sürüm derlemeleri CI'ye gizli anahtarlarla eklenebilir.
2. **Mağaza bilgileri:** Ad, kısa/uzun açıklama (TR/EN), ekran görüntüleri (telefon + tablet), yaş derecelendirmesi, kategori (Oyun → Aksiyon).
3. **Gizlilik:** Gizlilik politikası sayfası; App Store "Privacy Nutrition Label" ve Google Play "Data safety" formları (misafir profil kimliği ve isim sunucuda tutuluyor).
4. **Hesaplar:** Google ile giriş eklenirse iOS'ta "Sign in with Apple" de zorunlu. Hesap varsa uygulama içinden **hesap silme** zorunlu. WebView içinde Google OAuth engellendiği için yerel giriş eklentisi gerekir.
5. **Satın alma:** Kozmetikler gerçek parayla satılacaksa Apple/Google uygulama içi satın alma (IAP) zorunlu; şu an mağaza kazanılan yapraklarla çalışıyor.
6. **Davet bağlantıları:** Uygulamadan paylaşılan davetler şu an web sitesini açar. Uygulamayı doğrudan açması için Universal Links (iOS) / App Links (Android) ve alan adı doğrulaması gerekir.
7. **Test:** Gerçek cihazlarda (düşük ve orta seviye Android, eski iPhone) FPS, ısınma, pil ve mobil veri ölçümü; Ayarlar → _Bağlantıyı test et_ ile ping karşılaştırması.

## Geliştirici notları

- Web kodu değişince: `npm run app:sync` (derler ve `android/`, `ios/` içine kopyalar). Kopyalanan web dosyaları Git'e girmez.
- Yerel özellikler web'de sessizce devre dışıdır; bir eklenti cihazda yoksa oyun çalışmaya devam eder.
- Capacitor 9 yeni çıktı; ekran açık tutma eklentisi henüz 8'i destekliyor. Yükseltme, eklentiler 9'a geçince ayrı yapılmalı.
