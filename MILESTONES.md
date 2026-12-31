# Voldena v1.7 Preview — Yol Haritası ve İş Bölümü (`MILESTONES.md`)

> [!IMPORTANT]
> Bu çalışma **önizleme (preview)** aşamasındadır. Kullanıcı kendi Windows bilgisayarında inceleyip test ederek onay vermeden **hiçbir özellik `main` dalına birleştirilmez** ve **yeni sürüm (release / tag) yayımlanmaz**.

---

## 1. Dal (Branch) ve Yedekleme Politikası

| Dal / Referans | Commit / Durum | Amaç |
| --- | --- | --- |
| `main` | `9d02a2b` (`v1.6.5`) | **Dokunulmaz.** Mevcut yayımlanmış kararlı sürüm. |
| `backup/v1.6.5` | `9d02a2b` (`v1.6.5`) | **Değiştirilemez yedek.** Geri dönüş noktası (GitHub'a da gönderildi). |
| `feat/v1.7-preview` | Aktif çalışma dalı | Tüm v1.7 önizleme geliştirmeleri burada tutulur. |

**Kesin Kurallar:**
- `main` dalına push veya merge yapılmaz.
- `v*` biçiminde git etiketi (tag) oluşturulmaz (`.github/workflows/release.yml` otomatik yayın başlatır).
- `package.json` sürüm numarası (`1.6.5`) kullanıcı onayı gelene kadar değiştirilmez.
- `src/` veya `lib/` altında adında `backup` geçen hiçbir dosya oluşturulmaz (`scripts/verify-release.js` engeller).

---

## 2. Milestone Durumu

### Milestone 1 — Kapatma Güvenilirliği ve Tanılama ✅ (Antigravity — Tamamlandı)
**Değişen dosyalar:** `lib/ram-optimizer.js`, `lib/app-scanner.js`, `src/experience.js` (yalnızca satır 52 neden metinleri), `tests/safety.test.js`

- **Kök neden düzeltmeleri:**
  - Tepsiye küçülen uygulamalar (`discord.exe`, `discordptb.exe`, `discordcanary.exe`, `spotify.exe`, `telegram.exe`, `whatsapp.exe`, `whatsapp.root.exe`, `skype.exe`, `hyperion-qt.exe`, `geminiapplauncher.exe`, `microsoft.cmdpal.ext.powertoys.exe`) `TRAY_EXIT_APPS` listesine eklendi; artık yalnızca `CloseMainWindow()` ile gizlenip arkada açık kalmak yerine `forceTrayApps` açıkken kimlik doğrulamalı (oturum, yol, PID, başlangıç zamanı) sonlandırma uygulanabiliyor.
  - Çok süreçli uygulamalarda (ör. tarayıcılar) tek tek `N × 1500ms` seri bekleme yerine ortak zaman sınırlı bekleme döngüsü eklendi (15s PowerShell zaman aşımı taşması önlendi).
  - Yönetici yetkisiyle çalışan süreçlerde erişim engeli (`UnauthorizedAccessException` / `NativeErrorCode 5`) artık sessizce yutulmuyor; `method: 'access-denied'` olarak raporlanıyor.
  - Açık pencere / kaydetme uyarısı kapanmayan tarayıcı veya uygulamalar `'window-still-open'`, tepsi kapatma kapalıyken kalanlar `'tray-exit-disabled'`, yalnızca arka planda duranlar `'tray-or-background-only'` olarak detaylandırılıyor.
  - `powertoys.exe` seçildiğinde bilinen PowerToys modülleri genişletiliyor ve `powertoys.exe` modüllerden **önce** kapatılıyor (modüllerin yeniden açılmasını engellemek için). `whatsapp.exe` -> `whatsapp.root.exe`, `medal.exe` -> `medalencoder.exe` eklendi.
- **Güvenli izin listesi genişletildi:** Yeni tarayıcılar (`vivaldi.exe`, `arc.exe`, `zen.exe`, `floorp.exe`, `waterfox.exe`, `librewolf.exe`, `comet.exe`, `yandex.exe`), iletişim/araç uygulamaları (`slack.exe`, `teams.exe`, `ms-teams.exe`, `zoom.exe`, `viber.exe`, `signal.exe`, `thunderbird.exe`, `olk.exe`, `applemusic.exe`, `itunes.exe`, `tidal.exe`, `deezer.exe`, `medal.exe`, `sharex.exe`, `lightshot.exe`, `greenshot.exe`, `flameshot.exe`, `snippingtool.exe`, `dropbox.exe`, `googledrivefs.exe`, `megasync.exe`, `qbittorrent.exe`, `utorrent.exe`, `bittorrent.exe`, `idman.exe`, `teamviewer.exe`, `rustdesk.exe`, `parsec.exe`, `notion.exe`, `obsidian.exe`, `chatgpt.exe`, `claude.exe`, `curseforge.exe`, `blitz.exe`, `porofessor.exe`, `mobalytics.exe`, `phoneexperiencehost.exe`, `copilot.exe`, `widgets.exe`) eklendi.
- **Pencere-kapatma-yalnızca (asla zorla sonlandırılmaz):** `nvidia app.exe`, `nvapp.exe`, `nvcplui.exe`, `vlc.exe`, `obs64.exe`, `streamlabs obs.exe`, `mpv.exe`, `potplayermini64.exe`, `foobar2000.exe`, `aimp.exe`, `winword.exe`, `excel.exe`, `powerpnt.exe`.
- **Kesin korunanlar (destek dışı kalmaya devam eder):** Windows çekirdek/sistem süreçleri, oyun başlatıcıları (`steam.exe`, `riotclientservices.exe`, `epicgameslauncher.exe`, vb.), sürücü/donanım araçları (`nvcontainer.exe`, `nvidia overlay.exe`, `lghub.exe`, `icue.exe`, `msiafterburner.exe`), IDE'ler (`code.exe`, `cursor.exe`, `antigravity.exe`), `msedgewebview2.exe`, bilinmeyen tüm EXE'ler.
- `RamOptimizer.getClosePolicy(value)` eklendi.
- `lib/app-scanner.js`: `hasWindow` alanı ve yeni popüler uygulamalar eklendi.

### Milestone 2 — Salt Okunur Arka Plan & Windows Başlangıç Denetleyicisi ✅ (Antigravity — Tamamlandı)
**Değişen/eklenen dosyalar:** `lib/background-inspector.js`, `main.js`, `preload.js`, `tests/background-inspector.test.js`

- Windows çalışan kullanıcı süreçlerini uygulama bazında toplar (ör. 4 `msedge.exe` = toplam RAM, `instanceCount: 4`, `backgroundOnly: true`).
- Kayıt Defteri (`HKCU`/`HKLM`/`WOW6432Node` `Run`), `StartupApproved` (açık/kapalı durumu) ve Startup klasörlerini salt okunur tarar; Squirrel `Update.exe --processStart Discord.exe` gibi girdilerden gerçek EXE adını çıkarır.
- Windows kullanıcı adını yollardan maskeler (`C:\Users\<kullanıcı>\...`).
- `background-audit.txt` dışa aktarımı ve panoya kopyalama desteği eklendi (kullanıcı eve döndüğünde tek tıkla rapor paylaşıp kalan bilinmeyen arka plan uygulamalarını birlikte inceleyebilir).
- `get-bulk-candidates` artık her uygulama için tüm örneklerin toplam RAM'ini, `instanceCount`, `backgroundOnly` ve `closePolicy` bilgisini döndürür.

### Milestone 3 — Arayüz ve Kullanıcı Deneyimi (UI / UX) ⏳ (Arayüz uygulandı, Windows testi ve kullanıcı onayı bekleniyor)
**İzin verilen dosyalar:** Yalnızca `src/*` ve bu dosyadaki (`MILESTONES.md`) Milestone 3 durum satırı.

ChatGPT'nin yapacağı görevler:
1. **Yeni "Arka Plan & Başlangıç" sekmesi/paneli** (`src/background-audit.js`, `src/styles/background-audit.css`, `src/index.html` bağlantısı):
   - Üstte özet kartları (`summary`: arka planda açık sayı, toplam RAM MB, kapatılabilir sayı, incelenmesi gereken sayı, etkin başlangıç kaydı sayısı).
   - Filtreler: `Tümü`, `Kapatılabilir arka plan`, `İncelenmesi gereken (destek dışı)`, `Başlangıçta açılanlar`, `Korumalı / Başlatıcı / Oyun`.
   - Arama kutusu ve **Yenile**, **Raporu Kopyala**, **background-audit.txt Kaydet**, **Windows Başlangıç Ayarlarını Aç** düğmeleri.
   - Her satırda: uygulama adı (mevcut `data-app-exe` ile otomatik yerel EXE simgesi), süreç sayısı, toplam RAM MB, çalışma süresi (dk), `Başlangıçta açılır` rozeti, `closePolicy` rozeti (`Tarayıcı`, `Tepsi`, `Yalnızca pencere`, `Wallpaper`, `Destek dışı`, `Başlatıcı`, `Korumalı`).
   - Eylemler: desteklenen ve korumalı olmayan satırlarda **Kapat** (`window.voldenaAPI.closeSingleApp(name)`), **Korumaya Al** (`getProtectedApps` / `updateProtectedApps`), desteklenenlerde **Toplu Listeye Ekle** (`getSettings` / `updateSettings`).
   - **Dikkat:** `window.voldenaAPI.getBackgroundAudit()` verisi sekmeye ilk girildiğinde veya Yenile'ye basıldığında yüklensin (arka planda gereksiz periyodik tarama yapma).
2. **Uygulama Seçici ve Kural Modalı kapatma politikası rozetleri** (`src/renderer.js`, `src/polish.js`):
   - `window.voldenaAPI.getClosePolicies(names)` veya `getBulkCandidates` içindeki `closePolicy` bilgisini kullanarak kapatma listelerinde ve kural modalında her uygulamanın nasıl kapanacağını kısa Türkçe rozetle göster (`Tepsi + güvenli çıkış`, `Tarayıcı arka plan`, `Yalnızca pencere`, `Resmî durdurma`, `Destek dışı`).
3. **Ayarlar ekranında tepsi kapatma anahtarı** (`src/polish.js` veya `src/index.html`):
   - Mevcut `forceCloseSelectedTrayApps` ayarı için kullanıcı dostu bir anahtar ekle (varsayılan `true`): kapatılırsa tepsi/tarayıcı arka plan uygulamalarına yalnızca normal pencere kapatma gönderilir.
4. **Tema uyumluluğu ve erişilebilirlik:**
   - Tüm 10 tema ve açık tema (`body[data-theme-light="true"]`) için yalnızca mevcut CSS değişkenlerini (`--theme-bg`, `--theme-sidebar`, `--theme-header`, `--theme-card`, `--theme-input`, `--primary`, `--text-main`, `--text-muted`, `--border-subtle`) kullan; sabit koyu renkler yazma.

### Milestone 4 — Windows Gerçek Ortam Testi ve Kullanıcı Onayı ⏳ (Kullanıcı)
1. `feat/v1.7-preview` dalını Windows bilgisayarda çalıştır (`npm install` -> `npm start`, yönetici gerekmez).
2. Discord / Spotify / Chrome / Edge / PowerToys gibi önceden açık kalan uygulamalarla kapatma denemesi yap ve **Ayarlar → İşlem Günlükleri** sonuçlarını incele.
3. Yeni **Arka Plan & Başlangıç** sekmesinden `background-audit.txt` dosyasını dışa aktar veya kopyala ve paylaş (hangi bilinmeyen programların arka planda sürekli açık kaldığını birlikte belirleyelim).
4. Kullanıcı onayladıktan sonra `main` dalına merge edilir ve sürüm numarası + etiket oluşturulur.

---

## 3. `window.voldenaAPI` IPC Sözleşmesi (Milestone 2 → Milestone 3)

### `getBackgroundAudit()`
```json
{
  "generatedAt": "2026-12-31T00:00:00.000Z",
  "summary": {
    "totalUserApps": 2,
    "backgroundOnlyCount": 2,
    "backgroundCloseableCount": 1,
    "backgroundUnsupportedCount": 1,
    "backgroundMemoryMb": 325.5,
    "startupEnabledCount": 1,
    "startupDisabledCount": 0,
    "runningFromStartupCount": 1
  },
  "apps": [
    {
      "name": "discord.exe",
      "instanceCount": 2,
      "windowCount": 0,
      "backgroundOnly": true,
      "totalMemoryMb": 245.5,
      "paths": ["C:\\Users\\<kullanıcı>\\AppData\\Local\\Discord\\app\\Discord.exe"],
      "titles": [],
      "uptimeMinutes": 90,
      "dangerLevel": "safe",
      "isSystem": false,
      "isGame": false,
      "isLauncher": false,
      "isProtected": false,
      "closePolicy": {
        "input": "discord.exe",
        "normalized": "discord.exe",
        "supported": true,
        "category": "tray",
        "trayFallback": true,
        "reason": "tray-exit"
      },
      "startsWithWindows": true,
      "startupItems": [
        {
          "name": "Discord",
          "source": "registry",
          "scope": "user",
          "command": "\"C:\\Users\\<kullanıcı>\\AppData\\Local\\Discord\\Update.exe\" --processStart Discord.exe",
          "location": "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
          "exe": "discord.exe",
          "enabled": true
        }
      ],
      "inGameCloseList": true,
      "inIdleCloseList": false,
      "classification": "background-closeable"
    }
  ],
  "startupEntries": [
    {
      "name": "Discord",
      "source": "registry",
      "scope": "user",
      "command": "...",
      "location": "...",
      "exe": "discord.exe",
      "enabled": true
    }
  ]
}
```
`classification` değerleri: `'background-closeable' | 'background-unsupported' | 'windowed-closeable' | 'windowed-unsupported' | 'protected' | 'launcher' | 'game' | 'system'`.

`closePolicy.category` değerleri: `'browser' | 'tray' | 'window-only' | 'wallpaper' | 'unsupported'`.
`closePolicy.reason` değerleri: `'browser-background' | 'tray-exit' | 'window-close-only' | 'official-stop' | 'launcher' | 'system' | 'unsupported' | 'invalid'`.

### `copyBackgroundAudit()`
Döner: `{ success: true, text: string }` (gizlilik maskeli Türkçe Markdown rapor panoya kopyalanır).

### `exportBackgroundAudit()`
Döner: `{ success: true, path: string }` (`%APPDATA%\voldena\background-audit.txt` dosyasına kaydedilir; `showItemInFolder(result.path)` ile açılabilir).

### `closeSingleApp(name: string)`
Ana süreçte yerel onay penceresi (`dialog.showMessageBox`) açar, korumalı/destek dışı/test modu isteklerini reddeder ve yalnızca doğrulanmış tek uygulamayı kapatmayı dener.
Döner: `{ success: boolean, report: object | null, message: string }`.

### `openWindowsStartupSettings()`
Windows üzerinde `ms-settings:startupapps` sayfasını açar (sabit güvenli URI).
Döner: `{ success: boolean, message?: string }`.

### `getClosePolicies(names?: string[])`
En fazla 500 ad kabul eder.
Döner: `{ supported: string[], policies: Record<string, ClosePolicy> }`.

### `getBulkCandidates(showAll?: boolean)` (Geliştirildi)
Her öğede eski alanlar korunarak yeni alanlar eklendi:
`{ name, running, path, memoryMb, instanceCount, backgroundOnly, protected, supported, closePolicy, system }`.

---

## 4. Dosya Sahipliği Sınırı ve CI / Arayüz Tuzakları

| Alan | Sahibi |
| --- | --- |
| `lib/*`, `main.js`, `preload.js`, `tests/*`, `package.json` | Antigravity (ChatGPT değiştirmemeli) |
| `src/*` (Milestone 3 arayüz geliştirmeleri) | ChatGPT |
| `MILESTONES.md` | Ortak (her taraf yalnızca kendi bölümünü günceller) |

**Kesinlikle uyulması gereken test ve güvenlik kısıtları:**
1. **Rehberli tur sekme sırası (`lib/ui-verification.js`):** Mevcut 6 tur sekmesinin sırası `['dashboard', 'game-optimization', 'auto-game-engine', 'protected', 'disk', 'settings']` olarak **aynı kalmalıdır**. Yeni sekme eklerseniz mevcut `.nav-item[data-tab]` öğelerinin sırasını bozmayın (yeni sekme ör. `disk` ile `settings` arasına veya sonuna eklenebilir; ancak `src/experience.js` içindeki `steps` dizisini bozmayın).
2. **`#session-results` metni:** `lib/ui-verification.js` `#session-results` öğesinde `"Atlandı"` kelimesinin geçmemesini bekler.
3. **CSP kuralları (`src/index.html`):** Harici CDN, uzaktan font/script veya satır içi `<script>` çalışmaz (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'`). Tüm yeni JS/CSS dosyaları `src/` içinde yerel olmalıdır.
4. **XSS güvenliği:** Dinamik verileri `textContent` ile yerleştirin veya mevcut `escapeHTML` ile kaçışlayın; kullanıcı/süreç adlarını ham `innerHTML` içine koymayın.
5. **Paket kontrolü (`scripts/verify-release.js`):** `src/` altında adında `backup`, `.env`, `voldena_config.json`, `update.log` geçen dosya bırakmayın.
6. **Doğrulama:** Değişiklik sonrası `npm test` çalıştırın; tüm testler geçmelidir (Linux ortamında yalnızca Windows PowerShell ayrıştırma testi atlanır).
