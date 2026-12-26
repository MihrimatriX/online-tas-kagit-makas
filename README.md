# RPS Arena

Gerçek zamanlı, eleme usulü taş-kağıt-makas turnuvası. React, Node.js ve Socket.io ile yazıldı; tek bir Docker container'ında çalışır.

**Canlı demo:** https://mihrimatrix.github.io/online-tas-kagit-makas/ (sunucusuz, botlara karşı; aşağıya bakın)

![Giriş ekranı](docs/screenshots/landing.png)

![Maç ekranı](docs/screenshots/match.png)

![Turnuva tablosu ve canlı akış](docs/screenshots/bracket.png)

## Özellikler

- Lobi kurabilir, kodla katılabilir (`/?code=ABC12`) ya da açık bir lobiye rastgele girebilirsiniz. Lobiler en fazla 8 kişilik.
- 2-64 oyuncuyla tek eleme. BYE alan oyuncu her zaman gerçek bir rakiple eşleşir.
- Kurallar ayarlanabilir: 2-5 puana kadar maç, 5-20 sn hamle süresi, 0-5 sn geri sayım, elle ya da otomatik tur geçişi.
- Her round'dan sonra iki oyuncu da sonucu kısa bir arada görür. Süre dolarsa hamleyi sistem atar.
- Yönetici kura çekip bozabilir, turnuvayı başlatıp duraklatabilir, sonraki tura geçebilir, kazanan atayabilir, maçı baştan başlatabilir, oyuncu çıkarabilir ve aynı lobiyle yeni turnuva açabilir.
- 1-2 saniyede hamle yapan test botları, canlı tablo, olay akışı ve podyum var.
- Giriş gerektirmeyen OBS overlay: `/overlay/KOD` (yeşil fon için `?chroma=1`).
- Süresi dolan oyuncu için sistem hamle atar. Çevrimdışı oyuncu 2, çevrimiçi ama hareketsiz oyuncu 3 kez üst üste kaçırırsa maçı kaybeder.
- Socket başına ve IP başına rate limit, IP başına bağlantı sınırı var.
- Hesapsız oyuncu istatistikleri ve liderlik tablosu: tarayıcı anonim bir profil kimliği tutar. Biten her turnuva sonrası galibiyet, raunt, şampiyonluk ve Elo puanı (başlangıç 1000, K=32) güncellenir. Hükmen ve BYE maçları sayılmaz. `GET /api/leaderboard`, `GET /api/profiles/:id`.
- Sekme kapansa bile oyuncu yeniden bağlanır. Yönetici düşerse 30 sn sonra yetki başkasına geçer. `Ayrıl` ile turnuvadan çekilinebilir.
- Durum diske yazılır (`DATA_FILE`). Restart sonrası saatler yeniden kurulur, SIGTERM gelince dosya hemen yazılır. 3 saat boyunca kimsenin girmediği lobiler silinir.

## GitHub Pages demosu

`npm run build:demo` statik bir sürüm üretir (`frontend/dist-demo`). Bu sürümde sunucu yoktur: `backend/src` içindeki turnuva motorunun kendisi tarayıcıda çalışır, socket.io yerine sayfa içi bir taşıyıcı kullanılır (`frontend/src/demo/`). `main`'e her push'ta `.github/workflows/pages.yml` demoyu yayınlar.

| | Demo (Pages) | Tam sürüm (sunucu) |
|---|---|---|
| Rakipler | Tarayıcıda oynayan botlar | Gerçek oyuncular, istenirse bot |
| Kura, tablo, round, AFK, yönetici komutları | Aynı motor, aynen | Aynen |
| Davet linki, açık lobiye katılma, OBS overlay | Yok | Var |
| Lobi ve liderlik tablosu | Sadece bu tarayıcıda (localStorage), botlar da Elo alır | Sunucuda, herkes için ortak |

Yerelde denemek için: `npm run dev:demo`. İlk kurulumda bir kez **Settings → Pages → Source: GitHub Actions** seçilmelidir.

## Hızlı başlangıç (Docker)

```bash
docker network create proxy-network   # yalnızca ilk kurulumda
docker compose up -d --build
```

Uygulama [http://localhost:4000](http://localhost:4000) adresinde açılır. Sunucuya kurulum, reverse proxy ayarı, güncelleme ve yedek için [docs/DEPLOY.md](docs/DEPLOY.md) dosyasına bakın. Kalıcı veri `tmk-data` volume'ünde, `/data/store.json` dosyasında durur.

## Geliştirme

Node.js 22.12+ ve npm gerekir (CI ve Docker imajı Node 26 kullanır).

```bash
npm install
npm run dev
```

| Servis   | URL                   |
|----------|-----------------------|
| Frontend | http://localhost:5173 |
| Backend  | http://localhost:4000 |

```bash
npm run typecheck
npm test             # Vitest: maç kuralları, tablo, turnuva akışı, persist, SEO kaçışları
npm run build
npm run build:demo   # sunucusuz Pages demosu → frontend/dist-demo
```

## Proje yapısı

```text
backend/src/
  tournament/flow.service.ts      Turnuva akışı: hamle, round saati, faz geçişi, admin komutları
  tournament/match.service.ts     Maç kuralları (saf fonksiyonlar)
  tournament/presence.service.ts  Bağlantı, yönetici devri, restart kurtarma, lobi temizliği
  tournament/timer.service.ts     Tüm sunucu zamanlayıcıları (tek kayıt defteri)
  tournament/tournament.types.ts  Tel formatı — frontend de buradan `import type` eder
  socket/                         İnce Socket.io handler'ları
  state/                          Bellek deposu + disk persist
frontend/src/
  pages/                          Arena (lobi / maç / durum / sonuç), Yönetim, Overlay
  tokens.css, styles.css          Tasarım sistemi
```

## Ortam değişkenleri

Örnek dosya: [`.env.example`](.env.example)

| Değişken          | Açıklama                                  | Varsayılan          |
|-------------------|-------------------------------------------|---------------------|
| `PORT`            | HTTP port                                 | `4000`              |
| `HOST`            | Bind adresi                               | `0.0.0.0`           |
| `SERVE_FRONTEND`  | `1` ise backend `frontend/dist` sunar     | Docker'da `1`       |
| `FRONTEND_ORIGIN` | CORS (`*` gelen Origin'i yansıtır)        | `*` / dev'de Vite   |
| `DATA_FILE`       | Persist dosyası                           | `./data/store.json` |
| `PERSIST`         | `0` ise diske yazmaz                      | açık                |
| `PUBLIC_ORIGIN`   | Canonical / Open Graph origin             | istek başlıkları    |
| `VITE_SOCKET_URL` | Build-time socket URL (boşsa same-origin) | boş                 |
| `NODE_ENV`        | `production` ise eksik üretim ayarları loglanır | Docker'da `production` |
| `GIT_SHA`         | `/health` ve açılış logunda görünen sürüm | `dev` |
| `TRUST_PROXY`     | `1` ise IP, `X-Forwarded-For` içindeki son adresten (proxy'nin yazdığı) okunur. Reverse proxy arkasında açın | kapalı |
| `MAX_CONNECTIONS_PER_IP` | IP başına eşzamanlı socket | `20` |
| `RATE_EVENT_BURST` / `RATE_EVENT_PER_SECOND` | Socket başına event limiti (token bucket) | `20` / `10` |
| `RATE_LOBBY_BURST` / `RATE_LOBBY_PER_MINUTE` | IP başına lobi açma limiti | `5` / `1` |

## Tipik turnuva akışı

1. Lobiyi kurun ve kodu paylaşın. Herkes "Hazırım" der.
2. Yönetici "Kurayı çek" ile tabloyu oluşturur ve kontrol eder. Beğenmezse "Kurayı boz" ile geri alır.
3. "Turnuvayı başlat" denince ilk turun bütün maçları aynı anda açılır.
4. Tur bitince yönetici sıradaki turu başlatır. Otomatik geçiş açıksa tur kendiliğinden başlar.
5. Final bitince şampiyon ilan edilir. "Yeni turnuva" aynı kodla lobiyi yeniden açar.

Yöneticinin ekranında her an tek bir "Sıradaki adım" butonu olur. Bu buton Arena sekmesinde de görünür.
