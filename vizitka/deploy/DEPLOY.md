# Vizitka — деплой (systemd + reverse proxy, като medqr)

Еднократна подготовка на сървъра; след нея всеки деплой минава автоматично през
`deploy/autodeploy.sh` от корена на репото (ръчно качен архив в `/root`).

Приложението слуша само на `127.0.0.1:3105`; TLS и публичният вход са през nginx.

## Живо състояние и отклонения (чети преди деплой)

Машината е споделена с други проекти. Затова:

| Какво           | Стойност                                         | Защо                                                                                                                                             |
| --------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`          | **3105**                                         | 3100 е зает от `docker-proxy` на ERP. Ако vizitka тръгне на 3100, не вдига (`EADDRINUSE`) и nginx праща `vizitka-bg.com` към ЧУЖДОТО приложение. |
| health check    | `http://127.0.0.1:$PORT/healthz`                 | Проверява и **името** на приложението. Само код 200 не доказва кой отговаря — точно затова счупен деплой минаваше за успешен.                    |
| systemd drop-in | `deploy/systemd/vizitka.service.d/override.conf` | Вече е в репото (seccomp наказание EPERM вместо SIGSYS, `AF_NETLINK` за DNS, лимити). Не го пипай само на машината.                              |

`server-setup.sh` вече **запазва** `PORT` между пусканията (както тайните) и слага
реалния порт в nginx конфига. Преди го нулираше на 3100 при всяко пускане.

**`/healthz` НЕ минава през принудителния https редирект** (`src/app.js`) и това не
е удобство. Сондата удря по loopback, преди nginx, значи без `X-Forwarded-Proto` →
`req.secure` е false → в продукция маршрутът връщаше **308** към https. `curl` без
`-L` брои 3xx за успех, тялото е „Moved Permanently…“, маркера го няма, тоест гейтът
обявяваше ЖИВОТО приложение за чуждо и откатваше успешен деплой:

```
⚠ vizitka: на http://127.0.0.1:3105/healthz отговаря ДРУГО приложение
```

По същата причина `health()` в `deploy/autodeploy.sh` вече изисква **2xx** (3xx не е
доказателство за живот, а диагнозата казва кода) и съди по края на цикъла, не по
първия отговор — докато новият процес вдига, порта го държи старият код, който
маркера няма. Добавиш ли нов prod-only middleware, дръж го **след** `/healthz`.

**Деплой на ЕДИН продукт** (иначе `autodeploy.sh` разгръща всички по подразбиране):

```bash
sudo PROJECTS="vizitka" bash /root/few-few-*/deploy/autodeploy.sh
```

**`www` (задължително — DNS-ът на `www` вече сочи сървъра):** nginx конфигът
пренасочва `www` към голия домейн и по HTTP, и по HTTPS, но сертификатът трябва да
покрива и двете имена (иначе `https://www.vizitka-bg.com` пада на TLS):

```bash
certbot --nginx -d vizitka-bg.com -d www.vizitka-bg.com
```

**Админ акаунт.** Саморегистрацията с имейл от `ADMIN_EMAILS` е забранена (иначе
първият, който познае адреса, става админ). Провизионира се от сървъра:

```bash
sudo -u vizitka DATA_DIR=/opt/vizitka/data npm --prefix /opt/vizitka run admin:add -- <имейл>
# няма ли още такъв акаунт: ... run admin:add -- <имейл> --create
```

### Сертификатът изтече на 10.10.2026 — сайтът беше недостъпен

Let's Encrypt сертификатът (издаден 12.07, валиден 90 дни) не се поднови.

**Причина.** Взет е с `certbot certonly --webroot`, а живият nginx блок на порт 80
пренасочваше всичко към https, включително `/.well-known/acme-challenge/`. Let's Encrypt не
намираше файла и подновяването падаше тихо. Отделно `certonly` не презарежда nginx.

**Трайно решение.** Ежедневен `cert-watch` с резервен nginx плъгин и deploy hook за
презареждане (`deploy/cert-watch/`, инсталира се от autodeploy). Отделно ACME пътят е в
`deploy/nginx/vizitka.conf`.

**Спешно на сървъра** (веднага, без да чака деплой):

```bash
command -v certbot >/dev/null && dpkg -s python3-certbot-nginx >/dev/null 2>&1 || apt-get install -y python3-certbot-nginx
certbot renew --cert-name vizitka-bg.com --authenticator nginx --installer null --force-renewal
nginx -t && systemctl reload nginx
echo | openssl s_client -connect vizitka-bg.com:443 -servername vizitka-bg.com 2>/dev/null | openssl x509 -noout -enddate
```

### www.vizitka-bg.com сервираше чужд сайт (Search Console, 08.10.2026)

`http://www.vizitka-bg.com/` отговаряше 200 със страницата на Supreme AdBlock (canonical
към `adblock.carbonstealth.eu`), а `https://www.` не отговаряше: живият vhost няма блок за
www и заявката пада в `default_server` на машината. Google го отчита като „алтернативна
страница с canonical“ към ДРУГ домейн. Поправката е в `deploy/nginx/vizitka.conf` (www →
голия домейн на 80 и 443 + ACME път) и в `server-setup.sh` (сертификатът се разширява с
www). Еднократно на сървъра (autodeploy НЕ пипа nginx):

```bash
grep -rln "vizitka-bg.com" /etc/nginx/sites-enabled/   # трябва да остане САМО vizitka.conf
#   ако има и друг (стар) файл — махни символната връзка му: rm /etc/nginx/sites-enabled/<старият>
ln -sf ../sites-available/vizitka.conf /etc/nginx/sites-enabled/vizitka.conf
install -d /var/www/html
PORT_NOW="$(sed -n 's/^PORT=//p' /etc/vizitka/vizitka.env)"
BAK="/etc/nginx/sites-available/vizitka.conf.bak.$(date +%F-%H%M)"
cp -a /etc/nginx/sites-available/vizitka.conf "$BAK"   # живият файл може да носи редакции от certbot
sed "s|127\.0\.0\.1:3105|127.0.0.1:${PORT_NOW:-3105}|g" \
  /opt/few-few/current/vizitka/deploy/nginx/vizitka.conf > /etc/nginx/sites-available/vizitka.conf
nginx -t || { cp -a "$BAK" /etc/nginx/sites-available/vizitka.conf; echo "върнат е $BAK"; }
nginx -t && systemctl reload nginx            # 80: www → https://vizitka-bg.com (+ ACME)
certbot certonly --webroot -w /var/www/html --cert-name vizitka-bg.com --expand \
  -d vizitka-bg.com -d www.vizitka-bg.com
nginx -t && systemctl reload nginx            # 443: www вече има валиден сертификат
```

Провери: `http://www.vizitka-bg.com/` и `https://www.vizitka-bg.com/` → 308 към
`https://vizitka-bg.com/`; хедърът `x-content-type-options` на `https://vizitka-bg.com/` вече
е един (беше два — от стария vhost). После в Search Console → „Индексиране на страници“ →
„Проверка на поправката“ за „Алтернативна страница с подходящ канонически маркер“.

## 0. Бърз път — еднократен bootstrap (препоръчано)

Скриптът `deploy/server-setup.sh` прави наведнъж стъпки 1–4 по-долу: системен
потребител + директории, `vizitka.env` с **генерирани тайни** (`PRINT_API_SECRET`,
`INDEXNOW_KEY`), systemd unit, nginx vhost, TLS през certbot и криптиран бекъп cron.
Идемпотентен е — повторно пускане не презаписва вече генерираните тайни.

```bash
# от корена на разопакования архив, като root:
sudo bash vizitka/deploy/server-setup.sh
# пита за домейн/админ/SMTP (с default-и); за бекъпа задай публичен age ключ:
#   sudo AGE_RECIPIENT=age1... bash vizitka/deploy/server-setup.sh
```

После качи кода: `sudo PROJECTS="vizitka" bash deploy/autodeploy.sh` (стъпка 5).
Ръчните стъпки 1–6 остават като референция / за фина настройка.

> Скриптът пренаписва целия `vizitka.env` при всяко пускане, но **запазва** вече
> генерираните тайни (`PRINT_API_SECRET`, `INDEXNOW_KEY`), SMTP блока и портфейл
> редовете. Ако си добавил **ръчно друг** ключ в env-а, добави го отново след re-run
> (или го дръж в отделен systemd drop-in), за да не се загуби.

## 1. Системен потребител и директории

```bash
useradd --system --home /opt/vizitka --shell /usr/sbin/nologin vizitka
mkdir -p /opt/vizitka/data /etc/vizitka
chown -R vizitka:vizitka /opt/vizitka
```

`data/` пази SQLite базата (`vizitka.db` + WAL) и качените снимки
(`data/uploads/` — профилни, корици, банери). Приложението създава `uploads/`
само́ при старт; `data/` НЕ се трие при деплой (rsync exclude).

## 2. Конфигурация (тайните живеят само на сървъра, mode 600)

```bash
cat > /etc/vizitka/vizitka.env <<'EOF'
NODE_ENV=production
PORT=3105
PUBLIC_BASE_URL=https://vizitka-bg.com
ADMIN_EMAILS=admin@example.com
MASTILKO_URL=https://mastilko-bg.com

# Задължителна в продукция — подписва печатния handoff токен към Мастилко.
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
PRINT_API_SECRET=<32-байтов hex>

# По желание — авто-подаване към Bing/IndexNow; сервира се на /<key>.txt.
# node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
INDEXNOW_KEY=<32-знаков hex>

# SMTP за „забравена парола". Без SMTP_HOST писмата само се логват (dev) —
# в продукция задай реален подател, за да работи нулирането на паролата.
MAIL_FROM=Vizitka <no-reply@vizitka-bg.com>
SMTP_HOST=smtp.example.eu
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<smtp потребител>
SMTP_PASS=<smtp парола>
EOF
chmod 600 /etc/vizitka/vizitka.env
chown vizitka:vizitka /etc/vizitka/vizitka.env
```

> `PRINT_API_SECRET` е **задължителна** в продукция (без нея печатният handoff
> се проваля). `INDEXNOW_KEY` включва авто-подаването към Bing; сервира се на
> `/<key>.txt`. Google така или иначе чете `sitemap.xml`.

## 3. systemd + nginx + TLS

```bash
cp deploy/systemd/vizitka.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable vizitka

cp deploy/nginx/vizitka.conf /etc/nginx/sites-available/vizitka.conf
ln -s ../sites-available/vizitka.conf /etc/nginx/sites-enabled/
certbot certonly --nginx -d vizitka-bg.com
nginx -t && systemctl reload nginx
```

`client_max_body_size` в nginx е `4m` (банерите са до 3 MB + multipart резерв).
HSTS/CSP ги задава самото приложение — не ги дублирай в nginx. Certbot подновява
сертификата автоматично (systemd timer `certbot.timer`).

**ACME пътят не се пренасочва.** Порт 80 връща 308 към HTTPS за всичко ОСВЕН
`/.well-known/acme-challenge/`, който се сервира от `/var/www/html`. Сертификат, издаден с
`--webroot` (както прави `server-setup.sh`), се подновява точно оттам — без този блок
подновяването пада тихо, докато сертификатът не изтече (случи се на 10.10.2026). `autodeploy.sh`
не пипа nginx за vizitka, затова промяна в `nginx/vizitka.conf` стига до сървъра само с
`server-setup.sh` или ръчно (`cp` + `nginx -t` + `systemctl reload nginx`). Проверка:
`certbot renew --cert-name vizitka-bg.com --dry-run`.

Първо пускане: `systemctl start vizitka && curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3105/`
трябва да върне `200`.

## 4. Бекъп (SQLite базата + качените снимки)

`data/` е единствената state директория. Скриптът прави консистентно `.backup`
на базата + `tar` на `uploads/`, криптира с **age** (публичен ключ на сървъра,
частният — при собственика) и пази 30 дни.

```bash
# Генерирай age двойка НА СИГУРНА МАШИНА (не на сървъра) и качи само публичния ключ:
#   age-keygen -o vizitka-backup.key   # public: age1...  →  дай го на AGE_RECIPIENT
# Крон, дневно в 3:25:
cat > /etc/cron.d/vizitka-backup <<'EOF'
25 3 * * * vizitka AGE_RECIPIENT=age1xxxxxxxx /opt/vizitka/deploy/backup.sh >> /var/log/vizitka-backup.log 2>&1
EOF
install -o vizitka -g vizitka -m 640 /dev/null /var/log/vizitka-backup.log
cp deploy/logrotate/vizitka-backup /etc/logrotate.d/vizitka-backup
```

Възстановяване (с частния ключ): `age -d -i vizitka-backup.key vizitka-*.tar.gz.age | tar -xz`.
Бекъп без тестван restore не е бекъп — провери поне веднъж.

## 5. Всеки следващ деплой

От корена на разопакования архив (виж `deploy/README.md`):

```bash
sudo PROJECTS="vizitka" bash deploy/autodeploy.sh   # само vizitka
# или без PROJECTS — деплойва всички конфигурирани проекти
```

Скриптът прави: rsync на кода (без `data/`, `node_modules/`, `.env`) →
`npm ci --omit=dev` → снимка на SQLite базата → `systemctl restart vizitka` →
health check на `http://127.0.0.1:3105/healthz` (иска 2xx и маркера `"app":"vizitka"`) с
автоматичен rollback на кода и базата при провал. При провал на `npm ci` или на снимката
на базата кодът се връща веднага и услугата изобщо не се рестартира. След `npm ci`
се проверява и че зависимостите са пълни (`npm ls`), и че нативният модул
`better-sqlite3` се зарежда със СЪЩИЯ `node` като `ExecStart` на услугата (засича се от
`/etc/systemd/system/vizitka.service`, задава се и с `VIZITKA_NODE=`) — иначе при две
версии на Node на машината услугата пада при старт. И двата случая са хванати на
генерална репетиция и сега спират деплоя ПРЕДИ рестарта (нула престой).

## 6. Следпускови стъпки (SEO индексиране)

**Bing (и Yandex/Seznam) — напълно автоматично, нищо ръчно.** С генерирания
`INDEXNOW_KEY` приложението подава към IndexNow: **при всеки старт** (целия публичен
набор — начална, правни страници и всички публикувани визитки), **веднъж дневно** и
**при всяко публикуване/редакция** на визитка. Не е нужна регистрация или ръчно
подаване на sitemap в Bing Webmaster Tools (по избор, само за аналитика).

Остава само **Google** (не поддържа IndexNow):

1. **Google Search Console** (https://search.google.com/search-console) — добави
   ресурса `https://vizitka-bg.com`, потвърди собствеността (DNS TXT или HTML
   таг/файл), после **Sitemaps → подай** `https://vizitka-bg.com/sitemap.xml`.
2. Провери `https://vizitka-bg.com/robots.txt`, `/sitemap.xml` и
   `/<INDEXNOW_KEY>.txt`, че се сервират и сочат правилния публичен домейн.

## 7. Портфейли (Apple Wallet + Google Wallet)

Всеки потребител може да добави визитката в телефонния портфейл; картата носи QR
към живия профил, а при редакция се обновява автоматично (Apple през APNs, Google
през API PATCH). И двете се активират само когато тайните са налични — иначе
бутоните са скрити. Тайните са **файлове с права 600**, извън репото.

**Apple Wallet** (изисква платен Apple Developer Program — 99 USD/год):

> **Безплатен път няма** и това е проверено срещу Apple, не предположено: Pass Type ID и
> сертификатът за подписване са само за платени членове, а освобождаването от таксата
> е само за нефинансови организации, акредитирани учебни заведения и държавни органи —
> изрично **не** за търговски дружества. Неподписан `.pkpass` iPhone просто отказва.
> Услуги на трети страни с „безплатен план“ подписват със СВОЯ сертификат: издател на
> картата става те, данните минават през тях (обработващ по чл. 28 ОРЗД, често извън
> ЕС) — не пасва на нашата позиция.
>
> **Сметката обаче не е 99 USD само за Vizitka.** Една членска такса покрива целия екип
> (Team ID): същият акаунт е нужен и за iOS приложението на MedQR в App Store
> (`medqr/mobile`). Pass Type ID-то е само още един идентификатор под него.

1. В Apple Developer → Identifiers създай **Pass Type ID** (напр.
   `pass.eu.carbonstealth.vizitka`), издай Pass signing сертификат и го експортирай.
2. Извади PEM-ите и свали **WWDR** междинния сертификат:
   ```bash
   mkdir -p /etc/vizitka/apple && chmod 700 /etc/vizitka/apple
   # от изтегления pass.p12 (флагът -legacy е нужен на Ubuntu 24.04 / OpenSSL 3.x за
   # .p12, експортиран от macOS Keychain — иначе „unsupported"):
   openssl pkcs12 -legacy -in pass.p12 -clcerts -nokeys -out /etc/vizitka/apple/signerCert.pem
   openssl pkcs12 -legacy -in pass.p12 -nocerts -out /etc/vizitka/apple/signerKey.pem   # задай парола → APPLE_PASS_KEY_PASSPHRASE
   # WWDR (Apple Worldwide Developer Relations) — трябва да съответства на издателя на
   # твоя Pass сертификат (при несъответствие пасът е невалиден мълчаливо):
   curl -s https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer | openssl x509 -inform DER -out /etc/vizitka/apple/wwdr.pem
   chown -R vizitka:vizitka /etc/vizitka/apple && chmod 600 /etc/vizitka/apple/*
   ```
3. Задай `APPLE_TEAM_ID`, `APPLE_PASS_TYPE_ID`, `APPLE_PASS_CERT`, `APPLE_PASS_KEY`,
   `APPLE_PASS_KEY_PASSPHRASE`, `APPLE_WWDR_CERT` в `vizitka.env`.
4. Auto-update (по желание): в Developer → Keys създай APNs **Auth Key** (.p8), сложи
   го в `/etc/vizitka/apple/AuthKey.p8` и задай `APPLE_APNS_KEY` + `APPLE_APNS_KEY_ID`.

> Подписването ползва системния `openssl` (наличен на Ubuntu). Без APNs картата пак
> работи и стои актуална чрез QR-а към живия профил — просто полетата в самия пас не
> се пушат при промяна.

**Google Wallet** (безплатно — Google не взима такса за издаване на карти):

1. Google Cloud → нов проект → включи **Google Wallet API**. Регистрирай се като
   издател в [Google Pay & Wallet Console](https://pay.google.com/business/console)
   и вземи **Issuer ID**. Попълни и **Business profile** — без него не се дава право
   за публикуване.
2. Google Cloud → IAM → **Service accounts** → създай service account и свали JSON
   ключа. **Правата НЕ се дават с IAM роля** (по-старата версия на този документ
   беше грешна тук): копирай имейла на service account-а и в Pay & Wallet Console →
   **Users → Invite a user** → постави го → ниво на достъп **Developer**. Без тази
   покана API-то отказва и обновяването на картите тихо не работи.
   ```bash
   mkdir -p /etc/vizitka/google && chmod 700 /etc/vizitka/google
   mv service-account.json /etc/vizitka/google/service-account.json
   chown -R vizitka:vizitka /etc/vizitka/google && chmod 600 /etc/vizitka/google/*.json
   ```
3. Задай `GOOGLE_WALLET_ISSUER_ID` и `GOOGLE_WALLET_SA_KEY` в `vizitka.env` и
   `systemctl restart vizitka`.
4. **Създай класа предварително** (Google го иска, ПРЕДИ да даде право за публикуване;
   иначе класът се ражда чак при първото запазване, а в демо режим запазват само
   тестови акаунти — кокошката и яйцето). Идемпотентно, пускай спокойно повторно:
   ```bash
   sudo node /opt/vizitka/scripts/wallet-google-class.mjs --env /etc/vizitka/vizitka.env
   ```
   Класът е с `MULTIPLE_HOLDERS`: обектът е един на визитка, а го запазват много
   посетители — друга стойност пуска по един притежател.
5. Pay & Wallet Console → **Google Wallet API → Request publishing access**. До
   одобрението сметката е в **демо режим**: картите носят етикет „[TEST ONLY]“ и се
   запазват само от акаунти, добавени като потребители/тестови. Скрийншоти вече не се
   изискват.

6. След одобрението добави `GOOGLE_WALLET_PUBLISHED=1` в `/etc/vizitka/vizitka.env` и
   рестартирай. Дотогава бутонът „Запази в Google Wallet“ се вижда **само от собственика
   на визитката и от админа** — в демо режим обикновен посетител би получил грешка.

> Картата показва само **квадратното лого** на сайта (`public/wallet-logo.png`, 660×660 —
> Google го изрязва в кръг) и **никога** личната снимка. Google позволява снимка на
> потребителя — пропускаме я по НАШ избор (минимизация на данните), не заради тяхно
> ограничение. Собствените бутони на потребителя също не влизат в картата (правилата на
> Google важат за всяка връзка в нея); QR кодът води към живата визитка.

След `systemctl restart vizitka` бутонът „Добави в Apple Wallet“ се появява на публичните
визитки веднага, а „Запази в Google Wallet“ — след стъпка 6.

> **Значките** в `public/badge-*-wallet.svg` са временни. Преди включване ги смени с
> официалните артове (Apple: developer.apple.com/wallet/add-to-apple-wallet-guidelines;
> Google: developers.google.com/wallet/generic/resources/brand-guidelines) — и двете
> компании забраняват собствени версии.
