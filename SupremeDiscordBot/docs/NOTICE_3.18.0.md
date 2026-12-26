# Известие за 3.18.0 — Agency плановете отпадат, местата стават White-label

Чернова за собственика. Изпраща се от човек, не от продукта.

**Решение на собственика (17.12.2026, дословно):** „There aren't real clients for now, so we can
replay today. Use everything the way agents suggest. We have to deploy asap.“ Няма действащи
клиенти, затова 3.18.0 се деплойва **в деня на сливането**: без 14-дневното известие по Terms §16 /
EULA 18.2 и без 30-дневното по DPA 4.3 — няма кого да уведомим. Правилото остава за бъдещи промени.
Текстовете по-долу са образец за такова известие; заместител „[ДАТА НА ВЛИЗАНЕ В СИЛА]“ няма — новите
текстове влизат в сила в деня на деплоя. Това е обща информация, не правен
съвет. Окончателния текст и момента на изпращане потвърди с юрист. Спецът е
`docs/AGENCY_REMOVAL_SPEC.md`.

## Какво прави деплоят

- Всеки Stripe абонамент за Agency се насрочва да спре в края на вече платения период
  (`cancel_at_period_end`). Не се таксува нищо ново и нищо не се връща от кода. Отворените
  фактури на просрочени агенционни абонаменти (`past_due|unpaid|incomplete`) се **анулират**
  (`invoices.voidInvoice`; това не е refund). Така Terms 5.3b („не се таксува повече“) е вярно.
- Миграция v67 (`20261223000000_v67_audit_free_text`) заменя стария открит текст в одита
  (`reason` на `TICKET_CLOSED`/`AUTO_CLOSED`, `note` на `APPLICATION_APPROVED`/`APPLICATION_DENIED`) с флаг.
- Всеки сървър, който в момента на деплоя заема място в жива агенция, получава White-label
  безплатно до по-късната от двете дати: краят на платения период или 30 дни след деплоя.
  Собственият план на сървъра не се пипа.
- След тази дата White-label остава само ако някой го купи за сървъра в Discord. Иначе сървърът
  се връща на собствения си план (обикновено Free), а белият бот спира.
- Таблицата `agencies` и агенционните платежни записи в нашата база се изтриват (решение в).
  Фактурите остават в Stripe.

## Защо е нужно известие

- **Terms §5.3 и EULA 7.1** обещават, че заварените Agency абонаменти „remain valid until
  cancelled under the terms in force at purchase“. Сега ние ги прекратяваме.
- **Terms §10** обещава на платените абонати поне 30 дни предизвестие при съществена промяна.
  Безплатният период е поне 30 дни. Промените в Terms и EULA иначе искат известие 14 дни по-рано.
  14-дневното чакане **не е условие за този деплой**: условие е гейтът „Гейт преди пускане“ по-долу
  (няма платени сървъри, живи агенции и потребители с вход към 17.12.2026), затова известие не се
  праща. За бъдещи промени правилото важи: известието тръгва **поне 14 дни преди влизането в сила**.
- **Директива (ЕС) 2019/770, чл. 19:** при влошаване на цифрова услуга, което е повече от
  незначително, потребителят се уведомява предварително на траен носител (имейл).
- След безплатния период White-label струва €9.99 на сървър на месец. Това е повече на сървър,
  отколкото струваше място в Agency (Agency 10 беше €39.99 за 10 сървъра). Казваме го честно.

## Преди да пратиш — условие

White-label трябва реално да може да се купи в Discord **преди първата дата, на която изтича
безплатен период** (деплоят + 30 дни). Ако магазинът и SKU-тата още не са пуснати в Developer
Portal, сървърите губят White-label без начин да го купят. Тогава не деплойвай, а ми кажи.

## Гейт преди пускане (само четене)

Решението „без предизвестие“ стои само ако в деня на деплоя има **нула** засегнати. Преброй
(заявките — в `RELEASE-3.18.0.md §1.1`, пише ги VPS-аджията):

- сървъри с `isPremium` или `planSource` = `discord`/`stripe`;
- живи агенции (`active` или `accessUntil` в бъдещето);
- потребители с вход — потребител без екипна роля, който НЯКОГА е влизал в таблото: има сесия
  (`sessions` или `express_sessions`), имейл от Discord OAuth (`users.email IS NOT NULL` — пише се само при вход)
  или API ключ. Ред в `users`, създаден от бота без вход, не е вход. Заявката е в
  `deploy/RELEASE-3.18.0.md` §1.1 („RELEASE-3.18.0.md §1.1“). Броят е долна граница (вход без
  потвърден имейл, с изчистени сесии и без API ключ не оставя следа) — знаеш ли за клиент, спри,
  дори числото да е 0.

Ако някое число е > 0: решението „без предизвестие“ отпада. Спри деплоя и ми кажи; тръгва
известието по образците по-долу, а влизането в сила е поне 14 дни (Terms §16, EULA 18.2) и поне
30 дни (DPA 12.3, 4.3) след него.

## Първо — провери кого засяга (само четене, преди деплоя)

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT \"planSource\" AS source, count(*) AS agencies, count(*) FILTER (WHERE active OR \"accessUntil\" > now()) AS live, count(*) FILTER (WHERE \"stripeSubscriptionId\" IS NOT NULL) AS with_stripe FROM \"agencies\" GROUP BY \"planSource\";" -c "SELECT count(*) AS seats FROM \"servers\" WHERE \"agencyId\" IS NOT NULL;"'
```

- **0 реда и `seats` = 0:** няма засегнати. Известие не е нужно. Деплоят може да тръгне.
- **Ред с `source` = `discord`:** спри и ми кажи. Такъв абонамент се таксува от Discord и кодът
  не може да го спре.
- **`with_stripe` > 0:** деплоят ще спре тези абонаменти сам. За това backend-ът иска
  `STRIPE_SECRET_KEY` в `.env` на сървъра. Без него контейнерът нарочно не тръгва и нищо не се
  записва. Провалът се хваща **преди** подмяната на контейнерите: проверката само за четене
  `agency-sunset.mjs --check` в `deploy.sh` спира деплоя с изход 1, а старите контейнери остават
  непипнати. Автоматичен откат няма.

Ако има засегнати, запази списъка за известието. Данните изчезват с деплоя. Файлът съдържа лични
данни (Discord id, имейли), затова е само за root:

```bash
(umask 077 && docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" --csv -c "SELECT a.id AS agency_id, a.\"ownerUserId\" AS payer_discord_id, u.email AS payer_email, a.plan, a.\"seatLimit\" AS seat_limit, a.\"planSource\" AS source, a.\"stripeCustomerId\" AS stripe_customer, a.\"stripeSubscriptionId\" AS stripe_subscription, a.\"stripeStatus\" AS stripe_status, a.\"accessUntil\" AS access_until, a.active, s.id AS server_id, s.name AS server_name, s.\"ownerId\" AS server_owner_id, so.email AS server_owner_email FROM \"agencies\" a LEFT JOIN \"users\" u ON u.id = a.\"ownerUserId\" LEFT JOIN \"servers\" s ON s.\"agencyId\" = a.id LEFT JOIN \"users\" so ON so.id = s.\"ownerId\" ORDER BY a.\"createdAt\", s.id;"' > /root/supremebot-agency-before-3.18.0.csv) && wc -l /root/supremebot-agency-before-3.18.0.csv
```

Редът е по един на сървър с място (агенция без сървъри дава един ред с празни сървърни колони).
Имейлът е от входа с Discord и се пази само за известия по абонамента, така че писмото е в
обхвата му. Ако имейл липсва, пиши през Stripe Dashboard (клиентът има имейл там) или в ЛС от
Support сървъра. Изтрий файла 60 дни след деплоя: `shred -u /root/supremebot-agency-before-3.18.0.csv`.

## Имейл до платеца (собственика на агенцията)

**Subject:** Supreme Bot: Agency plans are ending — your servers move to White-label

> Hello,
>
> We are writing to you as the owner of a Supreme Bot Agency plan.
>
> **What changes.** From [DATE], Supreme Bot no longer offers Agency plans. Every server that
> holds one of your Agency seats on that date moves to the White-label plan, with the same
> features your seat gave it, including the custom bot. This is free of charge until the end of
> the period you have already paid for, or for 30 days after [DATE], whichever is later. The
> exact date for each server is shown in its dashboard and in the bot's `/premium` command.
>
> **Your subscription.** Your Agency subscription will not renew. It ends at the end of the
> period you have already paid for, and you will not be charged again. You do not need to do
> anything.
>
> **After the free period.** To keep White-label on a server, someone with Manage Server on that
> server can buy White-label for it in Discord (€9.99 per server per month). Per server, this
> costs more than an Agency seat did. If nobody buys it, the server goes back to its own plan
> (usually Free) and its custom bot stops. Its settings and tickets stay, and its data can be
> exported for 30 days.
>
> **Your Agency data.** On [DATE] we delete the Agency record (the seat list and our copy of its
> payment history). Your invoices stay with Stripe, in the e-mails Stripe sent you. If you need a
> copy, write to us.
>
> **If you would rather stop now.** Write to us at info@carbonstealth.eu within 30 days of this
> e-mail and we will end your subscription straight away and refund the unused part of your
> current period.
>
> The updated Terms of Service and EULA are at https://supremebot.carbonstealth.eu/terms and
> https://supremebot.carbonstealth.eu/eula.
>
> Questions? Reply to this e-mail or write to info@carbonstealth.eu.
>
> Carbon Stealth VCC — Supreme Bot

Бележка: офертата „If you would rather stop now“ е по избор. Тя следва 3.16.0 и чл. 19 от
директивата. Ако я махнеш, питай юриста. Refund-ът се прави ръчно в Stripe Dashboard.

## Имейл до собственика на сървъра (когато не е платецът)

**Subject:** Supreme Bot: your server moves from an Agency seat to White-label

> Hello,
>
> Your server **[SERVER NAME]** used a Supreme Bot Agency seat paid for by another account.
> Agency plans end on [DATE]. From that day your server has the White-label plan free of charge
> until [the later of: the end of the Agency's paid period, or 30 days after [DATE]] — the date
> is shown in your dashboard and in `/premium`. Nothing changes for your members in the meantime.
>
> After that date, you can keep White-label by buying it for your server in Discord (€9.99 per
> month). Otherwise your server goes back to its own plan (usually Free) and its custom bot
> stops. Your settings and tickets stay.
>
> Questions? Reply to this e-mail or write to info@carbonstealth.eu.
>
> Carbon Stealth VCC — Supreme Bot

## Кратко съобщение за Support сървъра

> **Agency plans are ending on [DATE].** Every server with an Agency seat moves to White-label
> free of charge for at least 30 days (longer if the Agency was paid for longer). After that,
> White-label is bought per server in Discord. Agency subscriptions stop at the end of the paid
> period; nobody is charged again. Questions: info@carbonstealth.eu.

## След деплоя — провери (само четене)

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS granted, min(\"grantUntil\") AS first_end, max(\"grantUntil\") AS last_end FROM \"servers\" WHERE \"grantPlan\" IS NOT NULL;" -c "SELECT action, count(*) FROM \"audit_logs\" WHERE action LIKE '"'"'AGENCY%'"'"' OR action = '"'"'WHITELABEL_GRANT_EXPIRED'"'"' GROUP BY action;"'
```

- `granted` трябва да е равно на сървърите с място в живите агенции от CSV файла.
- `first_end` трябва да е поне 30 дни след деплоя.
- `AGENCY_SUNSET_SCHEDULED` е по един на Stripe абонамент. `AGENCY_SEAT_MOVED` е по един на
  сървър с грант.
- Ако по-късно се появи аларма „AGENCY_LEGACY_PAYMENT_UNCOVERED“, има плащане без права.
  Refund-ът се прави в Stripe Dashboard.

## Част 2 — поправките за съответствие (същият деплой, спец раздел К)

### Какво усещат хората в деня на деплоя

- **Всички излизат от таблото веднъж** и влизат пак с Discord. Причината: при около 10% от заявките
  бисквитката за вход е стигала до Sentry (ако `SENTRY_DSN` е бил зададен). Кодът го спира, а
  изходът прави старите бисквитки безполезни.
- **Започнатите формуляри в Discord се губят веднъж.** Redis вече не пише на диска и старите му
  файлове се трият при старта.
- **Линкове към транскрипти:** важат 30 дни от издаването. Линковете, публикувани преди деплоя,
  важат още 30 дни от деплоя. Екипът винаги има работещ линк в таблото.
- **Round-robin** дава тикети само на хора с поддръжна роля на панела или формата. Ако такива роли
  няма, всичко е както досега.
- **Белият бот:** токенът се трие 28 дни след края на правото на White-label или след махането на
  бота. Изтриването е тихо, без ЛС. За сървърите, загубили правото преди 3.18.0, токенът се изтрива
  до 28 дни след деплоя (преходен период: часовникът тръгва от първия пуск на метлата).

### Какво иска предизвестие

- **EULA и Terms** (цените в евро са ориентировъчни, срокове на транскриптите, кой продава в Discord,
  пътищата за изтриване): по Terms §16 и EULA 18.2 — **14 дни** за бъдещи промени. Сега: в сила в деня
  на деплоя, защото няма действащи клиенти (решение на собственика, 17.12.2026).
- **DPA** (имейлът става канал за известия, Brevo е подизпълнител от деня, в който е зададен ключът, сроковете): по DPA 12.3 и
  4.3 — **30 дни** за бъдещи промени. Сега условието няма адресат: пощата в кода е **изключена**,
  докато не сложиш ключа, и можеш да го сложиш при деплоя, щом проследяването в акаунта на Brevo е
  изключено (решение на собственика, не правен съвет).
- **Политиката за поверителност и ROPA** описват обработване, което вече се случва. Те влизат при
  деплоя, но се обявяват (съобщението по-долу).

### Terms и EULA — съобщение до всички (Support сървър и табло)

Образец за **бъдещи** промени (праща се поне 14 дни предварително и до всички потребители; публикува
се на Support сървъра и като банер в таблото). За 3.18.0 не се праща: текстовете влизат в сила в деня
на деплоя. В образеца пиши „в сила от [ДАТА, поне 14 дни след това известие]“.

> **Changes to the Terms of Service and the EULA, in force from [DATE, at least 14 days after this notice].**
> We are changing these clauses:
>
> - **Terms 5.2:** the euro prices are indicative; the binding price is the one Discord shows at
>   checkout, in your local currency and with VAT. Legacy Stripe subscriptions keep their price.
> - **Terms 5.3:** no free trials, no annual plans, no multi-server bundles; legacy card
>   subscriptions are managed from the billing portal and are no longer sold.
> - **Terms 5.3b:** Agency plans have ended; their servers get White-label free of charge for a
>   transition period (the later of the paid period and at least 30 days).
> - **EULA 7.1, 7.4, 7.7:** indicative prices, how price changes and failed payments work for
>   Discord and legacy Stripe subscriptions.
> - **EULA 8.4:** the stored copy of a White-label bot token is destroyed within 30 days after the
>   subscription or the transition period ends.
> - **EULA 9.5, 15.2:** how to delete your account (dashboard, `/privacy delete`) and how billing
>   records are kept.
>
> Full text: https://supremebot.carbonstealth.eu/terms and https://supremebot.carbonstealth.eu/eula.
> Questions: info@carbonstealth.eu.

### DPA update — чернова до собствениците на сървъри

Праща се **ръчно** от info@carbonstealth.eu до **потвърдените** имейли на собствениците (имейлът от
входа с Discord). Образец за бъдещи промени: сега няма действащи клиенти и няма на кого да се прати. Запиши датата
на изпращане и получателите в регистъра си (не в репото: има имейли). Въпросът дали е нужно писмено
приемане по DPA 12.3 е при юриста.

**Subject:** Supreme Bot: update to the Data Processing Addendum (DPA), version 1.6

> Hello,
>
> We are writing to you as the owner of a server that uses Supreme Bot. This is a notice under
> clauses 4.3 and 12.3 of our DPA. The new version applies from [DATE, at least 30 days after this notice].
>
> **New sub-processor.** Brevo (Sendinblue SAS, France, within the EEA) will send service notices
> by e-mail. It receives the e-mail address of the server owner confirmed by Discord and the
> subject and text of the notice. Brevo starts when e-mail is switched on.
>
> **What the e-mail channel covers (clause 4.3).** Only service notices: changes to
> sub-processors, security incidents that affect your data (clause 7.3 and GDPR Art. 34), and
> material changes to the Terms, the EULA, this DPA and the plans. Never marketing.
>
> **Other clauses that changed.**
> - 5.1: ticket messages and application answers are encrypted in the database.
> - 6.1: data subjects can use the dashboard and `/privacy delete`.
> - 7.3: breach notices go to the registered admin e-mail (service notices only) and to the status
>   page.
> - 9.2 and 9.3: billing records are not deleted automatically (kept at least 7 years, as
>   accounting law requires); deletion is confirmed in writing on request.
>
> **Your right to object (clause 4.4).** You may object to the new sub-processor in writing within
> 14 days of this notice, at info@carbonstealth.eu. If we cannot resolve the objection, you may
> terminate the Service Agreement.
>
> Carbon Stealth VCC — Supreme Bot

### Кратко съобщение за Support сървъра (поверителност)

> **Privacy update with version 3.18.0.** We describe more precisely what we keep after you delete
> your data (your Discord user ID stays on a few records), where server operators can send data
> (webhooks, API, export), how long request logs and transcript links live, and that ticket text
> and application answers are now encrypted at rest. Everyone is signed out of the dashboard once.
> Details: the Privacy Policy on our site. Questions: info@carbonstealth.eu.

### Твоите стъпки (извън кода)

- **Sentry:** изтрий старите събития и следи на проекта (бисквитките в тях вече не важат след
  изхода, но са лични данни).
- **Brevo:** потвърди домейна на подателя и създай ключ. Изключи проследяването (отваряния, кликове) в акаунта на Brevo,
  после сложи `BREVO_API_KEY` и `MAIL_FROM` в `.env` на сървъра (mode 600).
- **Stripe Dashboard:** конфигурацията на портала по подразбиране да няма смяна на план. Кодът сам
  ползва собствена конфигурация „само за управление“. `stripe-setup.sh` деактивира старата
  `supreme_v3_portal`.

## Откат

- **След `v65_agency_removal` откат на КОДА към <3.18.0 не се поддържа.** Миграцията трие
  `agencies` и колоните `agencyId`. Пътят е само hotfix 3.18.x напред.
- Единственият друг път назад е restore на pre-deploy дъмпа и 3.17.1. Така губиш всички записи след
  деплоя и приемаш последиците за Stripe абонаментите (насрочени за край без грант).
- Подсказката за откат в `autodeploy.sh` (`supreme_rollback_hint`) е направена: след успешна v65
  печата това правило и не предлага `SKIP_SCHEMA_CHECK=1` (не връща нищо; заявките гърмят с P2022).
- Преди всяко действие по подсказката виж дали миграцията още тече:
  `docker logs supremebot_backend 2>&1 | grep '\[entrypoint\]' | tail` и `SELECT migration_name,
  finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3`.
- Пълният ред (заявката към одита, hotfix преди най-ранния `paidThrough`, `migrate resolve`) е в
  раздела „Откат“ на `docs/AGENCY_REMOVAL_SPEC.md`.

## Въпроси към юриста

Всеки въпрос е с отговор „да“ или „не“. При „не“ юристът дава срока или текста, който важи.

- Допуска ли Terms §10 прекратяване на план „valid until cancelled“ (Terms §5.3, EULA 7.1) с предизвестие, без да се чака краят на започнатия платен период? (да/не)
- Прилага ли се чл. 19 от Директива (ЕС) 2019/770 към платец на агенция, който е потребител по чл. 2 от нея? (да/не)
- Достатъчно ли е по Terms §16 и EULA 18.2 услугата да не се влошава през 14-те дни, за да влязат в сила 14 дни след известието промените по Terms 5.2, 5.3, 5.3b и EULA 7.1, 7.4, 7.7, 8.4, 9.5, 15.2? (да/не)
- Достатъчни ли са 7 години за нашите копия на платежните записи (Политика, ROPA) при ЗСч чл. 12 (10 години за регистрите)? (да/не)
- Достатъчно ли е 30-дневното известие по DPA 4.3 за Brevo като подизпълнител, без писмено съгласие по DPA 12.3 (основание чл. 6(1)(б)/(в) GDPR)? (да/не)
- Допустимо ли е анонимизираният потребител (Discord ID, дата, език) да се пази без срок по чл. 5(1)(д) GDPR, щом текстът го казва ясно? (да/не)
- Задължително ли е 14-дневното предизвестие по EULA 18.2 за поправки, които само уточняват (ориентировъчна цена, срокове, пътища за изтриване)? (да/не)
- Може ли 3.18.0 да влезе в сила в деня на деплоя по Terms §16 и DPA 12.3, когато гейтът „Гейт преди пускане“ показва нула? (да/не)
