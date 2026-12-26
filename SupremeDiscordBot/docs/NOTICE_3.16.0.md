# Известие за 3.16.0 — платената функция „AI първи отговор“ отпада

Чернова за собственика. Изпраща се от човек, не от продукта. Основа: одитът на Правния
Разбирач от 16.12.2026. Това е обща информация, не правен съвет. Окончателния текст и
момента на изпращане потвърди с юрист.

## Защо е нужно

- **Terms §10** (`frontend/src/pages/TermsPage.jsx`) обещава на Premium абонатите поне 30
  дни предизвестие при съществена промяна на услугата. AI отговорите бяха изброени като
  част от Premium.
- **Директива (ЕС) 2019/770, чл. 19:** при влошаване на цифрова услуга, което е повече от
  незначително, потребителят трябва да бъде информиран предварително на траен носител
  (имейл). Той може да прекрати безплатно в 30 дни и да си получи парите за неизползвания
  период.
- **DPA §4.3** обещава на операторите 30 дни при „any intended changes“ в подизпълнителите.
  Махането само стеснява обработването и правото на възражение не се задейства. Едно
  уведомление обаче е по-чистият вариант.

## Първо — провери кого засяга (само четене)

На сървъра, **преди** деплоя (след него колоната я няма):

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS ai_on FROM \"servers\" WHERE \"aiRepliesEnabled\" = true;"'
```

- **`ai_on` = 0:** никой сървър не е ползвал функцията, така че никой не губи нещо, което е
  ползвал. Деплоят може да тръгне веднага. Известието остава като любезност към всички
  Premium абонати и операторите.
- **`ai_on` > 0:** има засегнати. Изборът е на собственика:
  - (а) изпрати известието и деплойни след 30 дни;
  - (б) деплойни веднага, защото така трансферът на данни към САЩ спира по-рано. Тогава в
    известието изрично предложи безплатно прекратяване и подкрепа за връщане на парите.

Ако `GEMINI_API_KEY` или `AI_REPLY_TRAINING_ATTESTED=true` липсват в `.env` на сървъра,
функцията изобщо не е работила (от 3.4.0 е fail-closed). Тогава засегнати на практика няма.

## Поправката на Premium транскриптите (същият деплой)

3.16.0 поправя и бъг: Premium, купен през Discord, и сървърите на агенция имаха срок 30 дни
вместо безсрочен, затова транскриптите им се триеха 30 дни след затварянето. Миграция v63 и
нощната задача `premium-transcript-restore` го оправят сами. Колко сървъра засяга, преди деплоя
(само четене):

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS paid_30 FROM \"servers\" WHERE \"isPremium\" = true AND \"archiveRetentionDays\" = 30;"'
```

След деплоя `paid_30` трябва да е 0. От 3.17.0 срокът е избор на оператора и покупката не го пипа,
затова по-късно платен сървър с 30 дни е избор, не бъг. На следващата сутрин (задачата тръгва в 03:30 UTC, по 200
тикета на нощ) провери колко транскрипта остават за възстановяване:

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT count(*) AS to_restore FROM \"tickets\" t JOIN \"servers\" s ON s.id = t.\"serverId\" WHERE s.\"isPremium\" = true AND s.\"archiveRetentionDays\" IS NULL AND t.status IN ('"'"'CLOSED'"'"', '"'"'ARCHIVED'"'"') AND t.\"archiveHtml\" IS NULL AND EXISTS (SELECT 1 FROM \"ticket_messages\" m WHERE m.\"ticketId\" = t.id);"'
```

Числото трябва да пада всяка нощ до 0. Ако `paid_30` е било над 0, засегнатите абонати
заслужават кратко съобщение: транскриптите им са върнати от пазените съобщения.

## След деплоя — задължително

1. Отмени API ключа при бившия доставчик и изтрий проекта му. Запази доказателство (снимка
   на екрана с датата). ROPA дейност 5 го описва като ангажимент.
2. По желание махни `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_REPLY_TRAINING_ATTESTED` и
   `AI_REPLY_TIMEOUT_MS` от `.env` на сървъра. Кодът вече не ги чете.

## Имейл до Premium и White-label абонатите (и старите Stripe абонати)

**Subject:** Supreme Bot: the AI first-reply feature is being removed

> Hello,
>
> We are writing to you as a Supreme Bot Premium subscriber about a change to the service.
>
> **What changes.** From [DATE], Supreme Bot no longer offers the optional automatic first
> reply in new tickets that was written by a language model. The feature and the settings it
> stored (the on/off switch and your custom instructions) are removed. Everything else in your
> plan stays as it is, including the knowledge base, canned responses, SLA timers and
> round-robin assignment.
>
> **Why.** We decided to stop offering artificial intelligence in Supreme Bot. Removing it also
> means that no ticket text is sent to a model provider in the USA any more.
>
> **What it costs you.** Nothing. Your price does not change and there is nothing to pay or do.
>
> **If the feature mattered to you.** You can cancel your subscription free of charge in
> Discord (User Settings → Subscriptions) within 30 days of this e-mail or of the change,
> whichever is later. Write to us at info@carbonstealth.eu within that period and we will
> support your request to Discord for a refund of the unused part of your billing period.
> Card subscribers from before the move to Discord can cancel from the dashboard, and we refund
> the unused part directly.
>
> The updated Privacy Policy and EULA (16 December 2026) are at
> https://supremebot.carbonstealth.eu/privacy and https://supremebot.carbonstealth.eu/eula.
>
> Questions? Reply to this e-mail or write to info@carbonstealth.eu.
>
> Carbon Stealth VCC — Supreme Bot

## Добавка за операторите (DPA)

Към същия имейл или отделно до администраторските контакти на сървърите:

> **For server operators (Data Processing Agreement).** Version 1.4 of our DPA removes one
> sub-processor: the language-model provider (USA) used for the automated first reply. No
> sub-processor was added, processing only becomes narrower, and you do not need to do
> anything. The current list of sub-processors is in your dashboard under Privacy Settings.

## Кратко съобщение за Support сървъра и таблото

> **Change to Premium:** the optional AI first reply in tickets is being removed on [DATE].
> Nothing else in your plan changes and the price stays the same. If this affects you, you can
> cancel free of charge within 30 days — write to info@carbonstealth.eu and we will help with
> a refund of the unused period.

## Въпроси към юриста

- Кой е „търговецът“ по чл. 19 от Директива 2019/770, когато Discord продава абонамента
  (seller of record)? Ние сме преки обещатели по Terms §10 и EULA §11.4.
- Точният член от ЗПЦСЦУ (транспонирането на чл. 19) и от ЗЗП (чл. 143 — неравноправни
  клаузи).
- Дали Terms §10 и EULA §11.4 да получат текст с „основателна причина“. Предложение на
  Правния Разбирач (английски, еднакво в двата документа):

  > We may change or remove features of the Service for a valid reason: to comply with law
  > or a regulator's request, to address a security or data-protection risk, because a
  > third-party service we rely on changes or ends, or because a feature is rarely used and
  > disproportionately costly to maintain. Such changes cost you nothing extra. If a change
  > reduces your access to or use of a paid feature more than marginally, we will tell you by
  > e-mail at least 30 days in advance (or as soon as possible where a legal or security risk
  > cannot wait), describing the change and its date, and you may end your subscription free
  > of charge within 30 days of our notice or of the change, whichever is later, with a refund
  > of the unused part of the period (for Discord purchases, we will support your refund
  > request to Discord).

  Самата промяна на Terms и EULA е съществена. По EULA §18.2 и Terms §16 тя влиза в сила
  14 дни след уведомлението.
