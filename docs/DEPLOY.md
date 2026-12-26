# Canlıya alma

RPS Arena tek bir container olarak çalışır. Oyun durumu bellekte tutulur ve `/data/store.json` dosyasına yazılır.

> **Tek instance çalıştırın.** Lobiler, saatler ve socket odaları tek bir sürecin belleğinde duruyor. İki replika açarsanız oyuncular farklı süreçlere düşer ve birbirini göremez. Yatay ölçekleme için önce durumu Redis'e taşımak ve Socket.io Redis adapter'ını kullanmak gerekir (bkz. [Ölçekleme](#ölçekleme)).

## 1. İmaj

`main` dalına yapılan her push'ta CI yeşil olursa **Release image** workflow'u imajı GitHub Container Registry'ye gönderir:

```
ghcr.io/mihrimatrix/online-tas-kagit-makas:latest
ghcr.io/mihrimatrix/online-tas-kagit-makas:<kısa-sha>
```

Workflow hiçbir sunucuya deploy yapmaz. Sunucunun ne zaman güncelleneceğine siz karar verirsiniz. Paket private ise sunucuda bir kez `docker login ghcr.io` yapmanız gerekir. Bunun için `read:packages` yetkili bir token kullanın.

## 2. Sunucu (VPS + reverse proxy)

`docker-compose.yml`, harici `proxy-network` ağına bağlanır. Bu ağda Nginx Proxy Manager, Traefik ya da Caddy gibi bir reverse proxy olduğu varsayılır.

Sunucuda `.env` dosyasını oluşturun:

```dotenv
IMAGE=ghcr.io/mihrimatrix/online-tas-kagit-makas:latest
PUBLIC_ORIGIN=https://rps.ornek.com
FRONTEND_ORIGIN=https://rps.ornek.com
TRUST_PROXY=1
PORT=127.0.0.1:4000   # dışarıdan yalnızca proxy üzerinden erişilsin
```

Ardından container'ı başlatın:

```bash
docker network create proxy-network   # yalnızca ilk kurulumda
docker compose pull && docker compose up -d
curl -s http://127.0.0.1:4000/health   # {"ok":true,"version":"<sha>",...}
```

`TRUST_PROXY=1` yalnızca uygulama bir reverse proxy arkasındayken açılmalı. Bu ayar kapalıysa tüm oyuncular proxy'nin IP'sinden geliyormuş gibi görünür ve IP başına limitler herkesi birlikte sayar. Proxy yokken açarsanız ya da 4000 portunu internete açık bırakırsanız istemciler `X-Forwarded-For` header'ıyla limitleri atlatabilir. Yukarıdaki `PORT=127.0.0.1:4000` satırı portu dışarıya kapatır.

Uygulama header'daki son adrese, yani proxy'nin eklediğine güvenir. Proxy'nin önünde Cloudflare gibi ikinci bir katman varsa proxy'yi gerçek istemci IP'sini yazacak şekilde ayarlayın (Nginx'te `real_ip` modülü). Aksi halde bütün oyuncular CDN'in IP'siyle sayılır.

### Reverse proxy ayarı

WebSocket upgrade'ine izin verilmeli ve uzun bağlantılar kesilmemeli.

**Caddy**

```caddyfile
rps.ornek.com {
  reverse_proxy afu-rps-arena:4000
}
```

**Nginx**

```nginx
location / {
  proxy_pass http://afu-rps-arena:4000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 120s;
}
```

Nginx Proxy Manager kullanıyorsanız ilgili proxy host'unda **Websockets Support** seçeneğini açmanız yeterli.

## 3. Güncelleme ve geri alma

Güncellemek için yeni imajı çekip container'ı yeniden başlatın:

```bash
docker compose pull && docker compose up -d
```

Bir sürümü geri almak için `.env` içinde `IMAGE` değerini bir önceki sha etiketine çevirip aynı komutu çalıştırın. Container durdurulurken SIGTERM gelir ve durum diske hemen yazılır. Yeniden başladığında lobiler ve saatler geri kurulur. Veri dosyası okunamazsa sunucu boş başlar ve eski dosyayı `store.json.corrupt-<zaman>` adıyla saklar.

## 4. Yedek

Tüm kalıcı veri `tmk-data` volume'ündeki tek bir JSON dosyasında durur:

```bash
docker compose cp tmk:/data/store.json ./yedek-$(date +%F).json
```

## 5. Ortam değişkenleri

Değişkenler açılışta doğrulanır. Hatalı bir değer, örneğin `PORT=40OO`, sunucuyu hangi değişkenin hatalı olduğunu söyleyen bir mesajla durdurur. Docker imajı `NODE_ENV=production` ile gelir. Bu modda `PUBLIC_ORIGIN` veya `TRUST_PROXY` eksikse ya da `FRONTEND_ORIGIN=*` ise loglara `[config]` uyarısı düşer. Değişkenlerin tam listesi README'deki tabloda.

## Ölçekleme

Tek bir Node süreci, birkaç yüz eşzamanlı oyuncuyu rahatça kaldırır. Daha fazlası gerekirse sırasıyla şunlar yapılmalı:

1. `MemoryStore` durumunu Redis'e taşıyın. Lobi başına bir hash ve TTL ile `sweepIdleLobbies` ihtiyacı da ortadan kalkar.
2. `@socket.io/redis-adapter` ile oda yayınlarını süreçler arasında paylaştırın.
3. Saatleri (`timer.service.ts`) tek bir lider sürece ya da bir job kuyruğuna verin. Aksi halde aynı maç saati iki kez tetiklenir.
4. Load balancer'da sticky session açın. Socket.io'nun polling fallback'i buna ihtiyaç duyar.
