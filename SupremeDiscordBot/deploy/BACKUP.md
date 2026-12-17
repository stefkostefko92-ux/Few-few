# Бекъпи на базата — Supreme Bot

Изпълнява договорното обещание в [`legal/DPA.md`](../legal/DPA.md) §5.1:
**„Daily PostgreSQL backups, 30-day retention, encrypted at rest.“**

| | |
|---|---|
| Какво | целият PostgreSQL (`pg_dump -Fc`, custom формат) |
| Кога | дневно **03:00 UTC** (`supreme-backup.timer`, `Persistent=true`) |
| Къде | `/var/backups/supreme/supreme-YYYYmmdd-HHMM.dump.gpg` (mode 600) |
| Криптиране | `gpg --symmetric` AES-256, парола от `/root/.supreme-backup-pass` |
| Задържане | 30 дни (`find -mmin +43200 -delete`; `-mtime +30` закръгляше надолу и пазеше до ~32 дни) — **само след успешен нов бекъп**; същото за снимките `pre-deploy-*` и `pre-restore-*` |
| Лог | `journalctl -u supreme-backup.service` |

Файлове: `backup-postgres.sh`, `restore-postgres.sh`, `supreme-backup.service`,
`supreme-backup.timer`.

---

## 1. Еднократна настройка (собственикът)

```bash
# 1) Парола за криптиране — ЗАПАЗИ Я И ИЗВЪН СЪРВЪРА (мениджър на пароли)!
#    Без нея нито един бекъп не може да бъде отворен. Няма възстановяване.
umask 077
openssl rand -base64 48 > /root/.supreme-backup-pass
chmod 600 /root/.supreme-backup-pass

# 2) Инструменти (обикновено вече са налични)
apt-get update -y && apt-get install -y gnupg

# 3) Директорията ТРЯБВА да съществува преди старта на unit-а
#    (ProtectSystem=strict + ReadWritePaths — липсва ли, systemd не тръгва).
mkdir -p /var/backups/supreme && chmod 700 /var/backups/supreme

# 4) Инсталация на скрипта + таймера
#    Прави се АВТОМАТИЧНО от deploy/autodeploy.sh при всеки деплой.
#    Ръчно (ако трябва):
install -m 700 deploy/backup-postgres.sh  /usr/local/sbin/supreme-backup-postgres
install -m 700 deploy/restore-postgres.sh /usr/local/sbin/supreme-restore-postgres
install -m 644 deploy/supreme-backup.service /etc/systemd/system/supreme-backup.service
install -m 644 deploy/supreme-backup.timer   /etc/systemd/system/supreme-backup.timer
systemctl daemon-reload
systemctl enable --now supreme-backup.timer
```

Проверка:

```bash
systemctl list-timers supreme-backup.timer   # кога е следващото пускане
systemctl start supreme-backup.service       # пусни веднага (синхронно)
journalctl -u supreme-backup.service -n 40 --no-pager
ls -lh /var/backups/supreme/
```

## 1а. ENCRYPTION_KEY — вторият ключ към всеки бекъп (3.18.0)

Паролата на gpg отваря дъмпа. **Съдържанието** в него обаче е запечатано с друг ключ —
`ENCRYPTION_KEY` от `backend/.env` (AES-256-GCM, `backend/src/lib/crypto.js`). Без него
дъмпът е **безполезен** за запечатания текст: съобщенията в тикетите (текст, оригинален
текст, прикачени файлове), причината за затваряне и обратната връзка, отговорите и
бележката по кандидатура, транскриптите, Discord OAuth токените, токените на собствените
ботове, тайните за 2FA, адресите и тайните на уебкуките и резервните копия на Discord сървърите (канали, роли).
Нов ключ не ги отваря; изгубен ключ = изгубени данни, без начин за връщане.

Правило:

- ключът се пази **офлайн** (мениджър на пароли или хартия в сейф), **отделно от паролата
  на gpg дъмповете** — който има само единия, не може да прочете данните; загубата на
  единия не бива да значи загуба и на другия;
- **никога** не се генерира наново на живия сървър (`deploy.sh` спира, ако липсва или не е
  64 hex знака — и казва това, без да печата стойността);
- при смяна на ключа старите бекъпи искат стария ключ — пази и него, докато живеят
  бекъпите (30 дни).

Проверка, че офлайн копието е същото като живия ключ — без да се печата ключът (сравни
първите 12 знака на хеша с хеша на офлайн копието):

```bash
sudo awk -F= '/^ENCRYPTION_KEY=/{v=$2; gsub(/["\047\r ]/,"",v); k=v} END{printf "%s", k}' /opt/few-few/shared/SupremeDiscordBot/backend/.env | sha256sum | cut -c1-12
```

Седмичната репетиция (`restore-drill.sh`, раздел „Репетиция за възстановяване“) отваря
1 запечатан ред от възстановената база с ключа на работещия backend; ако не се отвори,
репетицията пада с „ENCRYPTION_KEY … не отваря запечатания текст от бекъпа“.

## 2. Какво прави скриптът (и защо е fail-closed)

1. Проверява паролата и че базата отговаря (`pg_isready`).
2. `docker compose exec -T postgres pg_dump -Fc` → **направо** в `gpg --symmetric`
   (некриптиран дъмп никога не докосва диска).
3. Проверява резултата: размер > 1 KB, разкриптира го обратно с паролата и
   изисква магическото `PGDMP` в началото — така всеки ден се доказва, че
   **паролата отваря бекъпа**.
4. Чак тогава ротира старите (>30 дни). При **всеки** провал по-горе: изход с
   грешка, **нищо старо не се трие** (по-добре стар бекъп, отколкото никакъв).

## 3. Тест на restore — задължителен

Бекъп без тестван restore не е бекъп; DPA обещава работещо възстановяване.
Тестът върви в **отделна база** и не пипа живата:

```bash
sudo /usr/local/sbin/supreme-restore-postgres \
     /var/backups/supreme/supreme-20260805-0300.dump.gpg \
     --yes-i-know --into supreme_restore_test
```

Скриптът: сверява `.sha256`, разкриптира, създава тестовата база, прави
`pg_restore` и накрая брои таблиците. Успех = ненулев брой таблици. Почисти:

```bash
docker exec -i supremebot_postgres dropdb -U bot supreme_restore_test
```

**Каданс:** при първо пускане и после веднъж на тримесечие; записвай датата и
резултата (доказателство при одит/DPA проверка).

Само оглед на съдържанието, без промени:

```bash
sudo /usr/local/sbin/supreme-restore-postgres <файл> --list
```

## 4. Истинско възстановяване (авария)

> ⚠ **Разрушително.** `pg_restore --clean` изтрива и пресъздава обектите в живата
> база; всичко след избрания бекъп се губи. Прави се само осъзнато.

```bash
sudo /usr/local/sbin/supreme-restore-postgres \
     /var/backups/supreme/supreme-20260805-0300.dump.gpg --yes-i-know
```

Скриптът: **криптирана** снимка на текущата база (`pre-restore-<час>.dump.gpg`,
mode 600; `pg_dump` по тръба в `gpg` със същата парола, проверена с обратно
декриптиране до `PGDMP`) → спира `backend` и `bot` → `pg_restore --clean --if-exists`
→ пуска ги обратно (дори при грешка, през `trap`) → брои таблиците. Без успешна
снимка на живата база **не** продължава (освен с изричен `--no-pre-dump`). Връщане
на снимката при провал — със същия скрипт:
`supreme-restore-postgres /var/backups/supreme/pre-restore-<час>.dump.gpg --yes-i-know --no-pre-dump`.
Дневният бекъп трие снимките `pre-restore-*` по-стари от 30 дни.

След това: `docker compose ps` и `curl -fsS http://127.0.0.1:8080/`.

Тестов restore с `--into` оставя пълно копие в тестовата база — изтрий я веднага след
проверката (скриптът печата `dropdb`), или ползвай `restore-drill.sh`, който я трие сам.

## 5. Off-site копие (препоръчително)

Бекъп на същия диск не оцелява при загуба на VPS-а. Двата варианта:

```bash
# A) scp към втория VPS (нужен е SSH ключ без парола за backup потребител)
systemctl edit supreme-backup.service     # добави:
# [Service]
# Environment=OFFSITE_CMD=/usr/local/sbin/supreme-offsite

cat > /usr/local/sbin/supreme-offsite <<'EOF'
#!/bin/sh
exec scp -q -i /root/.ssh/backup_ed25519 "$1" backup@vps2.example.eu:/var/backups/supreme/
EOF
chmod 700 /usr/local/sbin/supreme-offsite

# B) rclone към S3-съвместимо ЕС хранилище (Hetzner Storage Box / Object Storage)
#    OFFSITE_CMD скрипт с:  rclone copy "$1" remote:supreme-backups/
```

`OFFSITE_CMD` се извиква с пътя на готовия файл и е **best-effort** — провал в
изпращането не проваля локалния бекъп (виждаш го като ⚠ в journal-а).
Файловете вече са криптирани, така че отсрещната страна не вижда данни.

**Задържането отсреща е задължително** (DPA §5.1: 30 дни): скриптът ротира само
локалната папка. Преди да включиш `OFFSITE_CMD`: мястото е в ЕС, а там върви
триене над 30 дни (напр. `rclone delete --min-age 30d remote:supreme-backups/` или
`find /var/backups/supreme -mmin +43200 -delete` на втория сървър); ROPA и DPA се
обновяват със същия ден.

## 6. Бекъп преди деплой

`deploy/autodeploy.sh` (в корена на репото) прави **криптиран** дъмп в
`/var/backups/supreme/pre-deploy-<timestamp>.dump.gpg` (mode 600) **преди**
миграциите на всеки деплой: `pg_dump -Fc` отива по тръба направо в `gpg --symmetric`
(AES-256) със **същата парола** `/root/.supreme-backup-pass` като дневния бекъп, така
че явен дъмп никога не стига до диска. Преди да приеме файла, скриптът го декриптира
обратно и проверява магията `PGDMP`.

Fail-closed — деплоят спира и не остава частичен файл, когато: липсва `gpg`
(`apt-get install -y gnupg`), липсва или е празен файлът с паролата (стъпка 1
по-горе), `pg_dump` или `gpg` пада, или декриптираното не е pg_dump формат.
Единственото изключение: няма работещ контейнер `supremebot_postgres` (пръв
деплой) → снимката се прескача, защото няма какво да се губи.

Задържане (DPA §5.1): след всяка успешна нова снимка се трият `pre-deploy-*.dump.gpg`
по-стари от 30 дни и остават най-много 5. Дневният `backup-postgres.sh` трие
по-старите от 30 дни след всеки успешен дневен бекъп, затова и при дълго време без
деплой снимка не живее много повече от 30 дни (до следващия успешен дневен бекъп).
Недовършен `.pre-*.dump.gpg.partial` от прекъснат деплой или restore (криптиран, но
безполезен) дневният бекъп трие след ден.

Възстановяване от такава снимка — със същия скрипт като от дневния бекъп:

```bash
sudo /usr/local/sbin/supreme-restore-postgres \
     /var/backups/supreme/pre-deploy-<timestamp>.dump.gpg --yes-i-know
```

**Стари явни снимки.** Файловете `pre-deploy-*.dump` и `pre-restore-*.dump` (без
`.gpg`) са от времето преди криптирането. **Задължително веднага след деплоя на
3.17.1** — щом има поне една криптирана снимка — изтрий ги (политиката и ROPA казват,
че снимките са криптирани):

```bash
ls -l /var/backups/supreme/pre-deploy-*.dump /var/backups/supreme/pre-restore-*.dump
rm -f /var/backups/supreme/pre-deploy-*.dump /var/backups/supreme/pre-restore-*.dump
```

Предпазна мрежа: деплоят и дневният бекъп трият сами явните над 30 дни, а всеки
деплой показва броя на останалите с горната команда.

Тези снимки допълват дневния криптиран бекъп, не го заместват.

## 7. Ако нещо не работи

| Симптом | Причина / решение |
|---|---|
| `Липсва файл с парола` | стъпка 1 по-горе не е направена |
| `Базата не отговаря` | стекът е спрян → `docker compose ps`, `docker compose up -d` |
| `Не намирам работеща база` | `COMPOSE_DIR` сочи грешно (виж `systemctl cat supreme-backup.service`) |
| `Дъмпът е само NB` | провален `pg_dump` — виж journal-а; старите бекъпи са запазени |
| `Съдържанието не е pg_dump` | паролата е сменена, а старите бекъпи са с предишната → пази и старата парола |
| Репетицията пада с `ENCRYPTION_KEY … не отваря` | ключът на backend е различен от този, с който е запечатан бекъпът → раздел 1а; **не** генерирай нов |
| Таймерът не се пуска | `systemctl status supreme-backup.timer`, `systemctl list-timers` |


## Репетиция за възстановяване

Седмичният timer `supreme-restore-drill.timer` се инсталира автоматично от root `deploy/autodeploy.sh` при всеки успешен деплой (одит 09.08.2026: този документ обещаваше тримесечна ръчна репетиция, а реалната е СЕДМИЧНА и автоматизирана — документът изоставаше от кода в добрата посока).
