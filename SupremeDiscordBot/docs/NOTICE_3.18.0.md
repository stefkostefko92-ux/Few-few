# Известие за 3.18.0 — Agency плановете отпадат, местата стават White-label

Чернова за собственика. Изпраща се от човек, не от продукта. Това е обща информация, не правен
съвет. Окончателния текст и момента на изпращане потвърди с юрист. Спецът е
`docs/AGENCY_REMOVAL_SPEC.md`.

## Какво прави деплоят

- Всеки Stripe абонамент за Agency се насрочва да спре в края на вече платения период
  (`cancel_at_period_end`). Не се таксува нищо ново и нищо не се връща от кода.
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
  Безплатният период е поне 30 дни, затова известието трябва да тръгне **в деня на деплоя или
  преди него**.
- **Директива (ЕС) 2019/770, чл. 19:** при влошаване на цифрова услуга, което е повече от
  незначително, потребителят се уведомява предварително на траен носител (имейл).
- След безплатния период White-label струва €9.99 на сървър на месец. Това е повече на сървър,
  отколкото струваше място в Agency (Agency 10 беше €39.99 за 10 сървъра). Казваме го честно.

## Преди да пратиш — условие

White-label трябва реално да може да се купи в Discord **преди първата дата, на която изтича
безплатен период** (деплоят + 30 дни). Ако магазинът и SKU-тата още не са пуснати в Developer
Portal, сървърите губят White-label без начин да го купят. Тогава не деплойвай, а ми кажи.

## Първо — провери кого засяга (само четене, преди деплоя)

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT \"planSource\" AS source, count(*) AS agencies, count(*) FILTER (WHERE active OR \"accessUntil\" > now()) AS live, count(*) FILTER (WHERE \"stripeSubscriptionId\" IS NOT NULL) AS with_stripe FROM \"agencies\" GROUP BY \"planSource\";" -c "SELECT count(*) AS seats FROM \"servers\" WHERE \"agencyId\" IS NOT NULL;"'
```

- **0 реда и `seats` = 0:** няма засегнати. Известие не е нужно. Деплоят може да тръгне.
- **Ред с `source` = `discord`:** спри и ми кажи. Такъв абонамент се таксува от Discord и кодът
  не може да го спре.
- **`with_stripe` > 0:** деплоят ще спре тези абонаменти сам. За това backend-ът иска
  `STRIPE_SECRET_KEY` в `.env` на сървъра. Без него контейнерът нарочно не тръгва и нищо не се
  записва. Командите за деплоя го проверяват.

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
  бота. Изтриването е тихо, без ЛС. Сървърите, загубили правото отдавна, също получават 28 дни от
  първия пуск на метлата.

### Какво иска предизвестие

- **EULA и Terms** (цените в евро са ориентировъчни, срокове на транскриптите, кой продава в Discord,
  пътищата за изтриване): по Terms §16 и EULA 18.2 — **14 дни**. Влизат в същото известие като
  Agency. Деплойни поне 14 дни след него или питай юриста.
- **DPA** (имейлът става канал за известия, Brevo е планиран подизпълнител, сроковете): по DPA 12.3 и
  4.3 — **30 дни**. Пощата в кода е **изключена**, докато не сложиш ключа. Сложи го чак 30 дни след
  известието.
- **Политиката за поверителност и ROPA** описват обработване, което вече се случва. Те влизат при
  деплоя, но се обявяват (съобщението по-долу).

### Кратко съобщение за Support сървъра (поверителност)

> **Privacy update with version 3.18.0.** We describe more precisely what we keep after you delete
> your data (your Discord user ID stays on a few records), where server operators can send data
> (webhooks, API, export), how long request logs and transcript links live, and that ticket text
> and application answers are now encrypted at rest. Everyone is signed out of the dashboard once.
> Details: the Privacy Policy on our site. Questions: info@carbonstealth.eu.

### Твоите стъпки (извън кода)

- **Sentry:** изтрий старите събития и следи на проекта (бисквитките в тях вече не важат след
  изхода, но са лични данни).
- **Brevo:** потвърди домейна на подателя и създай ключ. След 30-те дни сложи `BREVO_API_KEY` и
  `MAIL_FROM` в `.env` на сървъра (mode 600).
- **Stripe Dashboard:** конфигурацията на портала по подразбиране да няма смяна на план. Кодът сам
  ползва собствена конфигурация „само за управление“. `stripe-setup.sh` деактивира старата
  `supreme_v3_portal`.

## Въпроси към юриста

- Може ли да прекратим „valid until cancelled“ план с предизвестие по Terms §10, или трябва да
  изчакаме края на периода, който клиентът е започнал? Нашият дизайн дава повече (платеният
  период плюс поне 30 дни).
- Важи ли чл. 19 от Директива 2019/770 за B2B агенции? Повечето платци са оператори на сървъри,
  но някои може да са потребители.
- Промяната по Terms §5.3 и EULA (дефиниция, 7.1, 8.4, 8.6) по Terms §16 влиза 14 дни след
  уведомлението. Достатъчно ли е, че самата услуга не се влошава в тези 14 дни?
- Пазене на платежните записи: изтриваме нашите копия, оригиналите са в Stripe. Политиката и ROPA
  казват 7 години, ЗСч чл. 12 — 10 години за регистрите. Счетоводителят да потвърди.
- Имейл за служебни известия: основание чл. 6(1)(б)/(в). Достатъчно ли е 30-дневното известие по
  DPA 4.3 за Brevo, или трябва писмено съгласие по DPA 12.3 (съществена промяна)?
- Анонимизираният потребител (Discord ID, дата, език) се пази без срок, защото тикетите и
  кандидатурите сочат към него. Нужен ли е срок, или е достатъчно, че текстът го казва честно?
- Задължително ли е 14-дневното предизвестие за поправките в EULA, които само уточняват
  (ориентировъчна цена, срокове, пътища за изтриване)?
