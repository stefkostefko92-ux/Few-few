/**
 * i18n dictionary for the four static legal pages (Terms, Privacy, Cookies,
 * Responsible Play). Bulgarian is the source of truth — the `bg` entries are
 * copied verbatim from the original page files; `en` and `it` are faithful
 * translations that preserve section numbers, headings, list items and links.
 *
 * Pages render these blocks generically. Inline markup is encoded as a small,
 * stable set of tokens that the page post-processes:
 *   - `{org}`              → link to the operator (Carbon Stealth VCC)
 *   - `**bold**`           → <strong> run (markdown-style)
 *   - `{begambleaware}`    → external link with visible text "BeGambleAware"
 *   - `{terms}` `{privacy}` `{cookies}` `{responsible}`
 *                         → localized internal cross-links (footer paragraph)
 * Known email addresses (legal@carbonstealth.eu, privacy@carbonstealth.eu) are
 * written inline as plain text and linkified by the page.
 */
import type { Locale } from "./locales";

export type Block =
  | { type: "h2"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] };

export interface LegalPage {
  metaTitle: string;
  metaDescription: string;
  /** "Последна актуализация" value; omitted on the Responsible page. */
  updated?: string;
  h1: string;
  blocks: Block[];
}

export interface LegalDict {
  terms: LegalPage;
  privacy: LegalPage;
  cookies: LegalPage;
  responsible: LegalPage;
}

export const LEGAL: Record<Locale, LegalDict> = {
  bg: {
    terms: {
      metaTitle: "Общи условия",
      metaDescription:
        "Общи условия за ползване на АСО — премиум браузърен портал за игри на карти и маса.",
      updated: "ноември 2026 г.",
      h1: "Общи условия",
      blocks: [
        { type: "h2", text: "1. Кои сме ние" },
        {
          type: "p",
          text: "„АСО“ е браузърен портал за социални игри на карти и маса, предоставян от {org} („ние“, „нас“, „Операторът“). С достъпа до или използването на услугата приемате тези Общи условия.",
        },
        {
          type: "p",
          text: "**Импресум.** Оператор: {org}. Седалище и адрес на управление: ул. Самуил 3, 2670 Бобов дол, България. Вписано в Търговския регистър при Агенцията по вписванията, ЕИК 208725180. ДДС №: BG208725180. Имейл за контакт: legal@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "**Алтернативно решаване на спорове (АРС).** При потребителски спор можеш да се обърнеш към Комисията за защита на потребителите (КЗП) и към компетентните помирителни комисии към нея като органи за алтернативно решаване на спорове. (Европейската платформа за онлайн решаване на спорове (ОРС) е закрита през 2025 г.)",
        },
        { type: "h2", text: "2. Възраст и допустимост" },
        {
          type: "p",
          text: "Услугата е предназначена за лица на възраст **18 години и повече**. С регистрацията декларирате, че сте навършили 18 години. Запазваме си правото да прекратим акаунти, за които има основание да смятаме, че принадлежат на непълнолетни.",
        },
        { type: "h2", text: "3. Социална игра — не е хазарт за реални пари" },
        {
          type: "p",
          text: "АСО е **социална игра**. Виртуалните чипове и скъпоценни камъни нямат парична стойност, не подлежат на осребряване, теглене или прехвърляне между играчи и служат единствено за игра в рамките на платформата. Игрите със залог се играят само с виртуални чипове. Това не е хазарт за реални пари.",
        },
        { type: "h2", text: "4. Акаунт" },
        {
          type: "p",
          text: "Отговаряте за поверителността на данните за вход и за всички действия чрез акаунта си. Уведомете ни незабавно при неоторизиран достъп. Един човек може да поддържа само един акаунт.",
        },
        { type: "h2", text: "5. Покупки и виртуални стоки" },
        {
          type: "p",
          text: "Плащанията се обработват от Stripe. Купуват се виртуални стоки (камъни, чипове, козметика) и VIP абонамент — за облик, комфорт и чипове за вход на масите. Покупката не влияе на раздаването, на ходовете и на рейтинга („без плати, за да печелиш“).",
        },
        {
          type: "p",
          text: "**Еднократни виртуални стоки** (камъни, чипове, козметика) са цифрово съдържание, което не се доставя на материален носител. При покупка изрично се съгласяваш съдържанието да бъде предоставено незабавно и потвърждаваш, че **губиш правото си на 14-дневен отказ** по чл. 57, т. 13 ЗЗП (чл. 16, б. „м“ от Директива 2011/83/ЕС), тъй като предоставянето започва веднага. Затова тези стоки **не подлежат на връщане**, освен ако законът не изисква друго.",
        },
        {
          type: "p",
          text: "**VIP абонаментът** е цифрова услуга с месечно автоматично подновяване до отказ. За него запазваш **правото на отказ в рамките на 14 дни** (чл. 16, б. „а“ от Директива 2011/83/ЕС). Ако поискаш услугата да започне веднага и след това се откажеш, дължиш пропорционална част от цената за реално ползвания период. Може да управляваш и прекратиш абонамента по всяко време. Ако плащането за даден месец бъде върнато (refund) или оспорено пред банката (chargeback), **камъните, получени за този месец, се вземат обратно** — до наличния баланс, без той да става отрицателен; ако спорът се реши в наша полза, връщаме ги.",
        },
        { type: "h2", text: "6. Правила за поведение" },
        {
          type: "p",
          text: "Забранено е: измама, ботове и автоматизация, колюзия, тормоз, реч на омраза, спам в чата, опити за заобикаляне на сигурността и всяка незаконна дейност. Нарушенията може да доведат до ограничения, заглушаване в чата или блокиране на акаунта.",
        },
        { type: "h2", text: "7. Честна игра" },
        {
          type: "p",
          text: "Игрите се изпълняват на сървъра с детерминистична логика и проверими разигравания. Откриваме съмнения за колюзия чрез автоматични сигнали, които се преглеждат от хора — никога автоматични банове.",
        },
        { type: "h2", text: "8. Прекратяване" },
        {
          type: "p",
          text: "Можете да изтриете акаунта си по всяко време от настройките. Може да ограничим или прекратим достъп при нарушение на тези условия. При прекратяване виртуалните стоки се губят без компенсация.",
        },
        { type: "h2", text: "9. Отговорност" },
        {
          type: "p",
          text: "Услугата се предоставя „както е“. В максималната позволена от закона степен не носим отговорност за непреки или случайни вреди, произтичащи от ползването на услугата.",
        },
        { type: "h2", text: "10. Промени и контакт" },
        {
          type: "p",
          text: "Може да актуализираме тези условия; съществените промени ще бъдат обявени в приложението. Въпроси: legal@carbonstealth.eu.",
        },
        { type: "h2", text: "11. Модерация на съдържанието и обжалване" },
        {
          type: "p",
          text: "Този раздел описва как ограничаваме съдържанието, което публикуваш в АСО (съобщения в чата на масата, име на играч, бележки в докладите), и как можеш да обжалваш решенията ни (чл. 14, 16 и 17 от Регламент (ЕС) 2022/2065). Ограничаваме съдържание или акаунт само когато е незаконно или нарушава раздел 6.",
        },
        {
          type: "ul",
          items: [
            "**Автоматичен филтър в чата:** всяко съобщение се съкращава до допустимата дължина, невидимите символи се премахват, а думите от списък с ругатни се маскират. Твърде честите съобщения се отказват. Филтърът не наказва и не блокира акаунти.",
            "**Заглушаване:** можеш да заглушиш противник само за себе си. Това не е мярка на екипа и не засяга акаунта му.",
            "**Доклади от играчи:** от масата можеш да докладваш противник за обидно поведение или незаконно съдържание. Всеки доклад се преглежда от човек от екипа.",
            "**Уведомяване за незаконно съдържание:** всеки, включително човек без акаунт, може да ни уведоми на legal@carbonstealth.eu. Посочи защо смяташ съдържанието за незаконно, къде точно е (игра, маса или мач, име на играч, час), своето име и имейл и декларирай, че добросъвестно смяташ сведенията за точни и пълни. Ще потвърдим получаването и ще те уведомим за решението.",
            "**Сигнали за колюзия:** автоматичните проверки само отбелязват съмнение. Решение взема човек от екипа след преглед; автоматични наказания не налагаме.",
            "**Възможни мерки:** маскиране на съобщение, заглушаване в чата, временно или безсрочно блокиране на акаунта.",
          ],
        },
        {
          type: "p",
          text: "**Мотиви.** Когато ограничим съдържанието или акаунта ти, ще ти съобщим ясно: каква е мярката и колко трае; на какви факти се основава и дали е по доклад или по наша проверка; дали са използвани автоматични средства; кое правило от тези условия или от закона е нарушено и защо; и как можеш да обжалваш. При блокиране причината и срокът се показват при опит за вход.",
        },
        {
          type: "p",
          text: "**Обжалване.** Ако не си съгласен(на) с наше решение, включително с решение по твой доклад, пиши на legal@carbonstealth.eu до 6 месеца след решението. Посочи името си на играч, решението и защо смяташ, че е грешно. Обжалването е безплатно, разглежда го човек от екипа и отговаряме до 14 дни. Ако жалбата е основателна, отменяме мярката без забавяне. Това не ограничава правото ти да се обърнеш към съд или към органите по раздел 1.",
        },
        {
          type: "p",
          text: "**Опасност за живота или безопасността.** Ако научим за информация, която поражда подозрение за престъпление, застрашаващо живота или безопасността на човек, уведомяваме компетентните органи (чл. 18 от Регламент (ЕС) 2022/2065).",
        },
        {
          type: "p",
          text: "**Единна точка за контакт** за органите и за ползвателите (чл. 11 и 12 от Регламент (ЕС) 2022/2065): legal@carbonstealth.eu. Можеш да ни пишеш на български, английски или италиански; отговаря човек, а не автоматична система.",
        },
        { type: "h2", text: "12. Приложимо право и подсъдност" },
        {
          type: "p",
          text: "Тези Общи условия се уреждат от българското право. Ако ползваш АСО като **потребител** и обичайно пребиваваш в друга държава от ЕС, изборът на българско право не те лишава от защитата, която ти дават императивните разпоредби на правото на тази държава (чл. 6, пар. 2 от Регламент (ЕО) № 593/2008 „Рим I“).",
        },
        {
          type: "p",
          text: "Ако живееш в държава от ЕС, като потребител можеш да предявиш иск срещу {org} пред съда по своето местоживеене или пред съдилищата в България. Ние можем да предявим иск срещу теб само пред съдилищата в държавата, в която живееш (чл. 18 от Регламент (ЕС) № 1215/2012). Преди да се обърнеш към съд, можеш да ни пишеш на legal@carbonstealth.eu или да използваш алтернативното решаване на спорове по раздел 1.",
        },
        {
          type: "p",
          text: "Вижте също {privacy}, {cookies} и {responsible}.",
        },
      ],
    },
    privacy: {
      metaTitle: "Политика за поверителност",
      metaDescription: "Как АСО събира, използва и защитава личните данни (GDPR).",
      updated: "ноември 2026 г.",
      h1: "Политика за поверителност",
      blocks: [
        {
          type: "p",
          text: "Тази политика обяснява как {org} („администратор на лични данни“) обработва данните Ви в АСО, съгласно Общия регламент за защита на данните (GDPR).",
        },
        { type: "h2", text: "1. Какви данни събираме" },
        {
          type: "ul",
          items: [
            "**Акаунт:** имейл, име на играч, хеширана парола (argon2id).",
            "**Външен вход:** при вход с Google/Facebook — идентификатор и имейл от доставчика.",
            "**Игра и икономика:** рейтинг, нива, виртуални чипове и камъни, инвентар, история на мачове.",
            "**Плащания:** обработват се от Stripe; ние пазим само запис за покупката (без номера на карти).",
            "**Технически:** IP адрес и журнали за сигурност и предотвратяване на злоупотреби.",
            "**Чат:** съобщенията в чата на масата се препращат в реално време само до играчите на същата маса и **не се записват** в базата ни.",
            "**Доклади:** когато докладвате играч, пазим кой докладва, за кой мач и място на масата, бележката Ви (тя може да цитира съобщението) и статуса на разглеждането.",
            "**Приятели и известия:** поканите за приятелство и списъкът Ви с приятели (кой, на кого, статус, дата), известията в приложението и дали са прочетени.",
            "**Отговорна игра:** настройките, които сами избирате — напомняне за време, дневен лимит и чакаща промяна по него, срок на самоизключване — и минутите в мачове за текущия ден.",
            "**Честна игра:** автоматични сигнали за възможна колюзия между двама играчи — играта, видът на съмнението, оценка на тежестта, подкрепящата статистика от мачовете и резултатът от прегледа.",
            "**Модерация:** при ограничение на акаунта — мярката, причината и срокът.",
          ],
        },
        { type: "h2", text: "2. Защо ги обработваме (основания)" },
        {
          type: "ul",
          items: [
            "**Изпълнение на договор:** предоставяне на акаунта, игрите и покупките, на приятелите и известията и на инструментите за отговорна игра, които сами настройвате.",
            "**Легитимен интерес** (чл. 6, пар. 1, б. „е“ GDPR): сигурност; модерация на чата и разглеждане на доклади; откриване на колюзия и измами, за да е честна играта за всички. Преценили сме, че правата и свободите Ви не надделяват над тези интереси, защото ползваме само данни от самата игра, решенията ги взема човек и имате право на възражение. Повече за тази преценка: privacy@carbonstealth.eu.",
            "**Съгласие:** незадължителни бисквитки, където е приложимо.",
            "**Законово задължение:** счетоводни записи за покупки.",
          ],
        },
        {
          type: "p",
          text: "**Автоматични сигнали за колюзия (профилиране).** За да пазим честната игра, програма анализира статистиката от мачовете (например резултатите на двама играчи един срещу друг) и отбелязва съмнение за колюзия. Това е профилиране по смисъла на чл. 4, т. 4 GDPR. Сигналът **сам по себе си няма последици за Вас**: всеки сигнал се преглежда от човек от екипа, който решава дали има нарушение. Затова не вземаме решения, основани единствено на автоматизирано обработване (чл. 22 GDPR). Основанието е легитимен интерес. Имате **право на възражение** (чл. 21 GDPR) по всяко време на privacy@carbonstealth.eu. Тогава ще спрем обработването, освен ако имаме убедителни законни основания, които имат предимство пред интересите Ви — например защитата на другите играчи от измама — или ако данните ни трябват за правен спор.",
        },
        { type: "h2", text: "3. Споделяне" },
        {
          type: "p",
          text: "Споделяме данни само с обработващи и получатели, необходими за услугата. Не продаваме лични данни. Получатели:",
        },
        {
          type: "ul",
          items: [
            "**Stripe** — обработка на плащания.",
            "**Доставчик на имейли** — потвърждение на регистрация и възстановяване на парола.",
            "**Хостинг инфраструктура** — предоставяне на услугата.",
            "**Discord Inc.** — при регистрация изпращаме името на играча в служебен събитиен канал (оперативен лог). Discord е установен в САЩ; трансферът е на основание Рамката за защита на данните ЕС–САЩ (DPF) и/или стандартни договорни клаузи (СКК).",
            "**Sentry** — технически данни за грешки (диагностика и стабилност на услугата).",
          ],
        },
        { type: "h2", text: "4. Трансфери извън ЕС" },
        {
          type: "p",
          text: "Когато получател е извън ЕС/ЕИП (напр. Discord, а при определени конфигурации — доставчик на грешки или хостинг), трансферът се извършва на основание решение за адекватност (вкл. Рамката ЕС–САЩ за защита на данните) или стандартни договорни клаузи, приети от Европейската комисия.",
        },
        { type: "h2", text: "5. Съхранение" },
        {
          type: "p",
          text: "Пазим данните на акаунта, докато е активен. При изтриване анонимизираме личните данни, а приятелите и известията изтриваме веднага. Записите за покупки може да се запазят в анонимизиран вид за счетоводни цели за законоустановения срок. Конкретни срокове (изтриват се автоматично всяка нощ):",
        },
        {
          type: "ul",
          items: [
            "**Известия:** до 90 дни след прочитане.",
            "**Доклади за чата:** до 12 месеца от подаването, след като разглеждането е приключило.",
            "**Сигнали за колюзия:** отхвърлените — до 6 месеца от прегледа; потвърдените — до 24 месеца от решението.",
            "**Ограничения на акаунта:** докато мярката е в сила; в журнала на действията на екипа — до 24 месеца.",
            "**Самоизключване:** докато е в сила, а след това — докато акаунтът е активен.",
            "**IP адреси:** за ограничаване на честотата на заявките — само за няколко минути; в журнала на уеб сървъра — до 14 дни. Приложението не записва IP адреси в своите журнали.",
            "**Журнали за грешки (Sentry, ако е включен):** според срока на доставчика, не повече от 90 дни.",
          ],
        },
        {
          type: "p",
          text: "Докладите и сигналите за колюзия **не се изтриват веднага при изтриване на акаунта**, защото засягат и други играчи и може да ни трябват при спор. Пазим ги само за тази цел и само до изтичане на сроковете по-горе (легитимен интерес).",
        },
        { type: "h2", text: "6. Вашите права" },
        {
          type: "p",
          text: "Имате право на достъп, коригиране, изтриване, **ограничаване на обработването** (чл. 18 GDPR), преносимост и възражение. Когато обработваме въз основа на съгласие, можете да **оттеглите съгласието си** по всяко време, без това да засяга законосъобразността на обработването преди оттеглянето. Директно от приложението можете да:",
        },
        {
          type: "ul",
          items: [
            "**изтеглите данните си** (Профил → Поверителност → Изтегли данните ми);",
            "**изтриете акаунта си** (Профил → Поверителност → Изтрий акаунта).",
          ],
        },
        {
          type: "p",
          text: "Можете да подадете и жалба до Комисията за защита на личните данни (КЗЛД).",
        },
        { type: "h2", text: "7. Сигурност" },
        {
          type: "p",
          text: "Паролите се хешират с argon2id; сесиите използват httpOnly бисквитки. Прилагаме технически и организационни мерки за защита на данните.",
        },
        { type: "h2", text: "8. Контакт" },
        {
          type: "p",
          text: "Запитвания за поверителност: privacy@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "Вижте също {terms} и {cookies}.",
        },
      ],
    },
    cookies: {
      metaTitle: "Политика за бисквитки",
      metaDescription: "Как АСО използва бисквитки и подобни технологии.",
      updated: "юни 2026 г.",
      h1: "Политика за бисквитки",
      blocks: [
        {
          type: "p",
          text: "Използваме само строго необходими бисквитки, нужни за работата на услугата, и една бисквитка за езикова преференция. Не използваме рекламни или проследяващи бисквитки на трети страни.",
        },
        { type: "h2", text: "Строго необходими" },
        {
          type: "ul",
          items: [
            "`aso_at`, `aso_rt` — httpOnly бисквитки за сесия (вход и подновяване на достъпа). Без тях не можете да останете вписани.",
            "Краткотрайна бисквитка за състояние при вход с Google/Facebook (CSRF защита).",
          ],
        },
        {
          type: "p",
          text: "Тъй като тези бисквитки са строго необходими, те не изискват съгласие. Можете да ги блокирате от браузъра си, но тогава входът няма да работи.",
        },
        { type: "h2", text: "Езикова преференция" },
        {
          type: "ul",
          items: [
            "`aso_locale` — запомня избрания от теб език (до 12 месеца). Задава се само след като смениш езика и не проследява поведение.",
          ],
        },
        { type: "h2", text: "Локално съхранение" },
        {
          type: "p",
          text: "Пазим дребни предпочитания (език, намалено движение, потвърждение на банера за бисквитки) в локалното хранилище на браузъра — те не напускат устройството Ви.",
        },
        { type: "h2", text: "Контакт" },
        {
          type: "p",
          text: "Въпроси: privacy@carbonstealth.eu. Вижте и {privacy}.",
        },
      ],
    },
    responsible: {
      metaTitle: "Отговорна игра",
      metaDescription:
        "АСО е социална игра. Съвети за балансирана игра и инструменти: напомняне за време, дневен лимит и самоизключване.",
      h1: "Отговорна игра",
      blocks: [
        {
          type: "p",
          text: "АСО е **социална игра** с виртуални чипове, които нямат парична стойност и не подлежат на осребряване. Дори без реални пари искаме играта да остава забавление, а не задължение.",
        },
        { type: "h2", text: "Нашите принципи" },
        {
          type: "ul",
          items: [
            "Само за лица над 18 години.",
            "Виртуалните чипове не са пари и не се теглят.",
            "Без „плати, за да печелиш“ — покупките дават облик, комфорт и чипове за вход на масите, но не и по-добри карти, ходове или рейтинг.",
            "Безплатни чипове всеки ден — не е нужно да купуваш, за да играеш.",
          ],
        },
        { type: "h2", text: "Съвети за баланс" },
        {
          type: "ul",
          items: [
            "Задавай си времеви граници и прави почивки.",
            "Играй за удоволствие, не за да „наваксаш“ загуби.",
            "Не позволявай играта да измества сън, работа или близки.",
          ],
        },
        { type: "h2", text: "Инструменти в профила" },
        {
          type: "p",
          text: "В Профил → Отговорна игра можеш сам(а) да зададеш граници на времето си в АСО:",
        },
        {
          type: "ul",
          items: [
            "**Напомняне за време в играта** — на всеки 30, 60 или 120 минути (или изключено) ти показваме „Играете от X мин“ с бутони „Почивка“ и „Продължи“.",
            "**Дневен лимит за игра** — по избор (30 мин до 6 ч). Броим минутите в мачове; щом стигнеш лимита, нови маси и опашки се затварят до полунощ (софийско време), а започнатият мач се доиграва. По-нисък лимит важи веднага, а по-висок или махането му — след 24 часа.",
            "**Самоизключване** — за 24 часа, 7 дни, 30 дни или 6 месеца. През това време не можеш да сядаш на маса, да влизаш в опашка или да купуваш в магазина. Самоизключването не може да се отмени преди изтичане — това е умишлено, за да е истинска пауза.",
          ],
        },
        { type: "h2", text: "Нужна ли е помощ?" },
        {
          type: "p",
          text: "Ако усещаш, че играта или хазартът ти влияят негативно, потърси подкрепа. В България анонимна консултация дава **Националната информационна линия за наркотиците, алкохола и хазарта** към Асоциация „Солидарност“: телефон 0888 99 18 66 в работни дни, а също чат и имейл на drugsinfo-bg.org. Можеш да се обърнеш и към личния си лекар или към психолог. При непосредствена опасност звъни на **112**. В чужбина можеш да започнеш от {begambleaware}.",
        },
        {
          type: "p",
          text: "Можеш да изтриеш акаунта си по всяко време от Профил → Поверителност. Вижте и {terms}.",
        },
      ],
    },
  },

  en: {
    terms: {
      metaTitle: "Terms of Service",
      metaDescription:
        "Terms of service for АСО — a premium browser portal for card and table games.",
      updated: "November 2026",
      h1: "Terms of Service",
      blocks: [
        { type: "h2", text: "1. Who we are" },
        {
          type: "p",
          text: "“АСО” is a browser portal for social card and table games, provided by {org} (“we”, “us”, “the Operator”). By accessing or using the service you accept these Terms of Service.",
        },
        {
          type: "p",
          text: "**Service imprint.** Operator: {org}. Registered seat and address: 3 Samuil St., 2670 Bobov Dol, Bulgaria. Entered in the Commercial Register at the Registry Agency, UIC 208725180. VAT No.: BG208725180. Contact email: legal@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "**Alternative dispute resolution (ADR).** In a consumer dispute you may turn to the Bulgarian Commission for Consumer Protection (CCP) and its competent conciliation commissions as alternative dispute resolution bodies. (The EU Online Dispute Resolution (ODR) platform was shut down in 2025.)",
        },
        { type: "h2", text: "2. Age and eligibility" },
        {
          type: "p",
          text: "The service is intended for persons aged **18 and over**. By registering you declare that you are at least 18 years old. We reserve the right to terminate accounts that we have reason to believe belong to minors.",
        },
        { type: "h2", text: "3. Social game — not real-money gambling" },
        {
          type: "p",
          text: "АСО is a **social game**. Virtual chips and gems have no monetary value, cannot be cashed out, withdrawn or transferred between players, and serve solely for play within the platform. Wagering games are played only with virtual chips. This is not real-money gambling.",
        },
        { type: "h2", text: "4. Account" },
        {
          type: "p",
          text: "You are responsible for keeping your login details confidential and for all activity through your account. Notify us immediately of any unauthorized access. One person may maintain only one account.",
        },
        { type: "h2", text: "5. Purchases and virtual goods" },
        {
          type: "p",
          text: "Payments are processed by Stripe. Virtual goods (gems, chips, cosmetics) and the VIP subscription are sold — for appearance, comfort and chips to enter tables. A purchase never affects the deal, the moves or the rating (“no pay to win”).",
        },
        {
          type: "p",
          text: "**One-off virtual goods** (gems, chips, cosmetics) are digital content not supplied on a tangible medium. On purchase you expressly consent to the content being supplied immediately and confirm that you **lose your 14-day right of withdrawal** (Art. 16(m) of Directive 2011/83/EU), because delivery begins at once. These goods are therefore **non-refundable**, unless the law requires otherwise.",
        },
        {
          type: "p",
          text: "**The VIP subscription** is a digital service with monthly automatic renewal until cancelled. For it you keep the **14-day right of withdrawal** (Art. 16(a) of Directive 2011/83/EU). If you ask the service to start immediately and then withdraw, you owe a proportionate amount for the period actually used. You can manage and cancel the subscription at any time. If the payment for a month is refunded or disputed with your bank (chargeback), **the gems received for that month are taken back** — up to your available balance, never below zero; if the dispute is resolved in our favour, we give them back.",
        },
        { type: "h2", text: "6. Code of conduct" },
        {
          type: "p",
          text: "The following are prohibited: cheating, bots and automation, collusion, harassment, hate speech, chat spam, attempts to circumvent security and any unlawful activity. Violations may lead to restrictions, chat muting or account suspension.",
        },
        { type: "h2", text: "7. Fair play" },
        {
          type: "p",
          text: "Games run on the server with deterministic logic and verifiable hands. We detect suspected collusion through automated signals that are reviewed by humans — never automatic bans.",
        },
        { type: "h2", text: "8. Termination" },
        {
          type: "p",
          text: "You can delete your account at any time from the settings. We may restrict or terminate access in case of a breach of these terms. Upon termination, virtual goods are lost without compensation.",
        },
        { type: "h2", text: "9. Liability" },
        {
          type: "p",
          text: "The service is provided “as is”. To the maximum extent permitted by law, we are not liable for indirect or incidental damages arising from the use of the service.",
        },
        { type: "h2", text: "10. Changes and contact" },
        {
          type: "p",
          text: "We may update these terms; material changes will be announced in the app. Questions: legal@carbonstealth.eu.",
        },
        { type: "h2", text: "11. Content moderation and appeals" },
        {
          type: "p",
          text: "This section describes how we restrict the content you post on АСО (table chat messages, player name, notes in reports) and how you can appeal our decisions (Art. 14, 16 and 17 of Regulation (EU) 2022/2065). We restrict content or an account only where it is illegal or breaches section 6.",
        },
        {
          type: "ul",
          items: [
            "**Automatic chat filter:** every message is shortened to the permitted length, invisible characters are removed and words from a list of profanities are masked. Messages sent too often are rejected. The filter does not penalize or suspend accounts.",
            "**Muting:** you can mute an opponent for yourself only. This is not a measure taken by the team and does not affect their account.",
            "**Player reports:** from the table you can report an opponent for abusive behaviour or illegal content. Every report is reviewed by a member of the team.",
            "**Notices of illegal content:** anyone, including a person without an account, can notify us at legal@carbonstealth.eu. State why you consider the content illegal, exactly where it is (game, table or match, player name, time), your name and email, and declare that you believe in good faith that the information is accurate and complete. We will confirm receipt and inform you of our decision.",
            "**Collusion signals:** automated checks only flag a suspicion. A member of the team decides after a review; we do not impose automatic penalties.",
            "**Possible measures:** masking a message, chat muting, temporary or indefinite account suspension.",
          ],
        },
        {
          type: "p",
          text: "**Statement of reasons.** When we restrict your content or your account, we will tell you clearly: what the measure is and how long it lasts; the facts it is based on and whether it follows a report or our own check; whether automated means were used; which rule of these terms or of the law was breached and why; and how you can appeal. In the case of a suspension, the reason and its duration are shown when you try to sign in.",
        },
        {
          type: "p",
          text: "**Appeals.** If you disagree with a decision of ours, including a decision on a report you made, write to legal@carbonstealth.eu within 6 months of the decision. Give your player name, the decision and why you think it is wrong. Appeals are free of charge, are reviewed by a member of the team, and we reply within 14 days. If the appeal is well founded, we lift the measure without delay. This does not limit your right to go to court or to the bodies referred to in section 1.",
        },
        {
          type: "p",
          text: "**Danger to life or safety.** If we become aware of information giving rise to a suspicion of a criminal offence that threatens the life or safety of a person, we inform the competent authorities (Art. 18 of Regulation (EU) 2022/2065).",
        },
        {
          type: "p",
          text: "**Single point of contact** for authorities and for users (Art. 11 and 12 of Regulation (EU) 2022/2065): legal@carbonstealth.eu. You can write to us in Bulgarian, English or Italian; a person replies, not an automated system.",
        },
        { type: "h2", text: "12. Governing law and jurisdiction" },
        {
          type: "p",
          text: "These Terms of Service are governed by Bulgarian law. If you use АСО as a **consumer** and are habitually resident in another EU country, the choice of Bulgarian law does not deprive you of the protection afforded to you by the mandatory provisions of the law of that country (Art. 6(2) of Regulation (EC) No 593/2008 “Rome I”).",
        },
        {
          type: "p",
          text: "If you live in an EU country, as a consumer you may bring proceedings against {org} before the courts of the place where you live or before the courts of Bulgaria. We may bring proceedings against you only before the courts of the country in which you live (Art. 18 of Regulation (EU) No 1215/2012). Before going to court, you can write to us at legal@carbonstealth.eu or use alternative dispute resolution under section 1.",
        },
        {
          type: "p",
          text: "See also {privacy}, {cookies} and {responsible}.",
        },
      ],
    },
    privacy: {
      metaTitle: "Privacy Policy",
      metaDescription: "How АСО collects, uses and protects personal data (GDPR).",
      updated: "November 2026",
      h1: "Privacy Policy",
      blocks: [
        {
          type: "p",
          text: "This policy explains how {org} (“data controller”) processes your data in АСО, in accordance with the General Data Protection Regulation (GDPR).",
        },
        { type: "h2", text: "1. What data we collect" },
        {
          type: "ul",
          items: [
            "**Account:** email, player name, hashed password (argon2id).",
            "**External sign-in:** when signing in with Google/Facebook — identifier and email from the provider.",
            "**Game and economy:** rating, levels, virtual chips and gems, inventory, match history.",
            "**Payments:** processed by Stripe; we keep only a record of the purchase (no card numbers).",
            "**Technical:** IP address and logs for security and abuse prevention.",
            "**Chat:** table chat messages are relayed in real time only to the players at the same table and are **not stored** in our database.",
            "**Reports:** when you report a player, we keep who made the report, for which match and seat at the table, your note (it may quote the message) and the status of the review.",
            "**Friends and notifications:** friend requests and your friends list (who, to whom, status, date), in-app notifications and whether they have been read.",
            "**Responsible play:** the settings you choose yourself — play-time reminder, daily limit and any pending change to it, self-exclusion period — and your minutes in matches for the current day.",
            "**Fair play:** automated signals of possible collusion between two players — the game, the type of suspicion, a severity score, the supporting match statistics and the outcome of the review.",
            "**Moderation:** in the case of an account restriction — the measure, the reason and its duration.",
          ],
        },
        { type: "h2", text: "2. Why we process it (legal bases)" },
        {
          type: "ul",
          items: [
            "**Performance of a contract:** providing the account, the games and the purchases, friends and notifications, and the responsible play tools you set yourself.",
            "**Legitimate interest** (Art. 6(1)(f) GDPR): security; chat moderation and handling of reports; detecting collusion and fraud so that play is fair for everyone. We have assessed that your rights and freedoms do not override these interests, because we use only data from the game itself, decisions are taken by a person and you have the right to object. More about this assessment: privacy@carbonstealth.eu.",
            "**Consent:** optional cookies, where applicable.",
            "**Legal obligation:** accounting records for purchases.",
          ],
        },
        {
          type: "p",
          text: "**Automated collusion signals (profiling).** To protect fair play, a program analyzes match statistics (for example, the results of two players against each other) and flags a suspicion of collusion. This is profiling within the meaning of Art. 4(4) GDPR. A signal **has no consequences for you on its own**: every signal is reviewed by a member of the team, who decides whether there has been a breach. We therefore do not take decisions based solely on automated processing (Art. 22 GDPR). The legal basis is legitimate interest. You have the **right to object** (Art. 21 GDPR) at any time at privacy@carbonstealth.eu. We will then stop the processing, unless we have compelling legitimate grounds that override your interests — for example, protecting the other players from fraud — or we need the data for a legal dispute.",
        },
        { type: "h2", text: "3. Sharing" },
        {
          type: "p",
          text: "We share data only with processors and recipients necessary for the service. We do not sell personal data. Recipients:",
        },
        {
          type: "ul",
          items: [
            "**Stripe** — payment processing.",
            "**Email provider** — registration confirmation and password recovery.",
            "**Hosting infrastructure** — providing the service.",
            "**Discord Inc.** — on registration we send the player name to an internal event channel (operational log). Discord is established in the USA; the transfer relies on the EU–US Data Privacy Framework (DPF) and/or standard contractual clauses (SCC).",
            "**Sentry** — technical error data (diagnostics and service stability).",
          ],
        },
        { type: "h2", text: "4. Transfers outside the EU" },
        {
          type: "p",
          text: "Where a recipient is outside the EU/EEA (e.g. Discord, and in certain configurations an error-tracking or hosting provider), the transfer relies on an adequacy decision (including the EU–US Data Privacy Framework) or standard contractual clauses adopted by the European Commission.",
        },
        { type: "h2", text: "5. Retention" },
        {
          type: "p",
          text: "We keep account data while the account is active. Upon deletion we anonymize personal data and delete friends and notifications immediately. Purchase records may be retained in anonymized form for accounting purposes for the statutory period. Specific periods (data is deleted automatically every night):",
        },
        {
          type: "ul",
          items: [
            "**Notifications:** up to 90 days after being read.",
            "**Chat reports:** up to 12 months from submission, once the review has been completed.",
            "**Collusion signals:** dismissed ones — up to 6 months from the review; confirmed ones — up to 24 months from the decision.",
            "**Account restrictions:** while the measure is in force; in the log of team actions — up to 24 months.",
            "**Self-exclusion:** while it is in force, and after that while the account is active.",
            "**IP addresses:** for request rate limiting — only for a few minutes; in the web server log — up to 14 days. The application does not record IP addresses in its own logs.",
            "**Error logs (Sentry, if enabled):** according to the provider's retention period, no more than 90 days.",
          ],
        },
        {
          type: "p",
          text: "Reports and collusion signals **are not deleted immediately when the account is deleted**, because they also concern other players and we may need them in a dispute. We keep them only for that purpose and only until the periods above expire (legitimate interest).",
        },
        { type: "h2", text: "6. Your rights" },
        {
          type: "p",
          text: "You have the right to access, rectification, erasure, **restriction of processing** (Art. 18 GDPR), portability and objection. Where we process on the basis of consent, you may **withdraw your consent** at any time, without affecting the lawfulness of processing before withdrawal. Directly from the app you can:",
        },
        {
          type: "ul",
          items: [
            "**download your data** (Profile → Privacy → Download my data);",
            "**delete your account** (Profile → Privacy → Delete account).",
          ],
        },
        {
          type: "p",
          text: "You can also lodge a complaint with the Commission for Personal Data Protection (CPDP).",
        },
        { type: "h2", text: "7. Security" },
        {
          type: "p",
          text: "Passwords are hashed with argon2id; sessions use httpOnly cookies. We apply technical and organizational measures to protect data.",
        },
        { type: "h2", text: "8. Contact" },
        {
          type: "p",
          text: "Privacy enquiries: privacy@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "See also {terms} and {cookies}.",
        },
      ],
    },
    cookies: {
      metaTitle: "Cookie Policy",
      metaDescription: "How АСО uses cookies and similar technologies.",
      updated: "June 2026",
      h1: "Cookie Policy",
      blocks: [
        {
          type: "p",
          text: "We use only strictly necessary cookies required for the service to work, plus one language-preference cookie. We do not use advertising or third-party tracking cookies.",
        },
        { type: "h2", text: "Strictly necessary" },
        {
          type: "ul",
          items: [
            "`aso_at`, `aso_rt` — httpOnly session cookies (sign-in and access renewal). Without them you cannot stay signed in.",
            "A short-lived state cookie when signing in with Google/Facebook (CSRF protection).",
          ],
        },
        {
          type: "p",
          text: "Because these cookies are strictly necessary, they do not require consent. You can block them in your browser, but then sign-in will not work.",
        },
        { type: "h2", text: "Language preference" },
        {
          type: "ul",
          items: [
            "`aso_locale` — remembers the language you chose (up to 12 months). It is set only after you switch language and does not track behaviour.",
          ],
        },
        { type: "h2", text: "Local storage" },
        {
          type: "p",
          text: "We keep small preferences (language, reduced motion, cookie banner acknowledgement) in the browser's local storage — they never leave your device.",
        },
        { type: "h2", text: "Contact" },
        {
          type: "p",
          text: "Questions: privacy@carbonstealth.eu. See also {privacy}.",
        },
      ],
    },
    responsible: {
      metaTitle: "Responsible Play",
      metaDescription:
        "АСО is a social game. Tips for balanced play and tools: play-time reminder, daily limit and self-exclusion.",
      h1: "Responsible Play",
      blocks: [
        {
          type: "p",
          text: "АСО is a **social game** with virtual chips that have no monetary value and cannot be cashed out. Even without real money, we want play to remain entertainment, not an obligation.",
        },
        { type: "h2", text: "Our principles" },
        {
          type: "ul",
          items: [
            "For persons over 18 only.",
            "Virtual chips are not money and cannot be withdrawn.",
            "No “pay to win” — purchases provide appearance, comfort and chips to enter tables, never better cards, moves or rating.",
            "Free chips every day — you don't need to buy in order to play.",
          ],
        },
        { type: "h2", text: "Tips for balance" },
        {
          type: "ul",
          items: [
            "Set yourself time limits and take breaks.",
            "Play for enjoyment, not to “chase” losses.",
            "Don't let play crowd out sleep, work or loved ones.",
          ],
        },
        { type: "h2", text: "Tools in your profile" },
        {
          type: "p",
          text: "In Profile → Responsible play you can set your own limits on your time on АСО:",
        },
        {
          type: "ul",
          items: [
            "**Play-time reminder** — every 30, 60 or 120 minutes (or off) we show “You've been playing for X min” with “Take a break” and “Continue” buttons.",
            "**Daily play limit** — optional (30 min to 6 h). We count your minutes in matches; once you reach the limit, new tables and queues close until midnight (Sofia time), and a match you've started is played out. A lower limit applies at once; a higher one or removing it takes effect after 24 hours.",
            "**Self-exclusion** — for 24 hours, 7 days, 30 days or 6 months. During that time you can't sit at a table, join a queue or buy in the shop. Self-exclusion can't be undone before it ends — on purpose, so the pause is real.",
          ],
        },
        { type: "h2", text: "Need help?" },
        {
          type: "p",
          text: "If you feel that play or gambling is affecting you negatively, seek support. For players in Bulgaria, anonymous counselling is offered by the Bulgarian **National Information Line on Drugs, Alcohol and Gambling**, run by the Solidarnost Association: telephone 0888 99 18 66 on working days, as well as chat and email at drugsinfo-bg.org. You can also turn to your GP or to a psychologist. In immediate danger, call **112**. Abroad you can start with {begambleaware}.",
        },
        {
          type: "p",
          text: "You can delete your account at any time from Profile → Privacy. See also {terms}.",
        },
      ],
    },
  },

  it: {
    terms: {
      metaTitle: "Termini di servizio",
      metaDescription:
        "Termini di servizio di АСО — portale browser premium per giochi di carte e da tavolo.",
      updated: "novembre 2026",
      h1: "Termini di servizio",
      blocks: [
        { type: "h2", text: "1. Chi siamo" },
        {
          type: "p",
          text: "«АСО» è un portale browser per giochi sociali di carte e da tavolo, fornito da {org} («noi», «ci», «l'Operatore»). Accedendo o utilizzando il servizio accetti i presenti Termini di servizio.",
        },
        {
          type: "p",
          text: "**Dati identificativi (impressum).** Operatore: {org}. Sede legale e indirizzo: Via Samuil 3, 2670 Bobov Dol, Bulgaria. Iscritta nel Registro delle Imprese presso l'Agenzia del Registro, codice UIC 208725180. P. IVA: BG208725180. Email di contatto: legal@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "**Risoluzione alternativa delle controversie (ADR).** In caso di controversia con i consumatori puoi rivolgerti alla Commissione bulgara per la tutela dei consumatori (CCP) e alle sue commissioni di conciliazione competenti quali organismi di risoluzione alternativa delle controversie. (La piattaforma UE di risoluzione delle controversie online (ODR) è stata chiusa nel 2025.)",
        },
        { type: "h2", text: "2. Età e ammissibilità" },
        {
          type: "p",
          text: "Il servizio è destinato a persone di età pari o superiore a **18 anni**. Con la registrazione dichiari di aver compiuto 18 anni. Ci riserviamo il diritto di chiudere gli account che abbiamo motivo di ritenere appartenere a minorenni.",
        },
        { type: "h2", text: "3. Gioco sociale — non è gioco d'azzardo con denaro reale" },
        {
          type: "p",
          text: "АСО è un **gioco sociale**. I gettoni e le gemme virtuali non hanno valore monetario, non possono essere convertiti in denaro, prelevati o trasferiti tra giocatori e servono unicamente per giocare all'interno della piattaforma. I giochi con puntata si giocano solo con gettoni virtuali. Questo non è gioco d'azzardo con denaro reale.",
        },
        { type: "h2", text: "4. Account" },
        {
          type: "p",
          text: "Sei responsabile della riservatezza dei dati di accesso e di tutte le attività svolte tramite il tuo account. Avvisaci immediatamente in caso di accesso non autorizzato. Una persona può mantenere un solo account.",
        },
        { type: "h2", text: "5. Acquisti e beni virtuali" },
        {
          type: "p",
          text: "I pagamenti sono elaborati da Stripe. Si acquistano beni virtuali (gemme, gettoni, oggetti estetici) e l'abbonamento VIP — per estetica, comodità e gettoni per entrare ai tavoli. Un acquisto non influisce mai sulla distribuzione, sulle mosse o sul punteggio («niente pay to win»).",
        },
        {
          type: "p",
          text: "**I beni virtuali una tantum** (gemme, gettoni, oggetti estetici) sono contenuto digitale non fornito su un supporto materiale. Con l'acquisto acconsenti espressamente a che il contenuto sia fornito immediatamente e confermi di **perdere il diritto di recesso di 14 giorni** (art. 16, lett. m, della Direttiva 2011/83/UE), poiché la fornitura inizia subito. Pertanto questi beni **non sono rimborsabili**, salvo quanto diversamente richiesto dalla legge.",
        },
        {
          type: "p",
          text: "**L'abbonamento VIP** è un servizio digitale con rinnovo automatico mensile fino alla disdetta. Per esso mantieni il **diritto di recesso di 14 giorni** (art. 16, lett. a, della Direttiva 2011/83/UE). Se richiedi che il servizio inizi immediatamente e poi recedi, devi un importo proporzionale al periodo effettivamente utilizzato. Puoi gestire e disdire l'abbonamento in qualsiasi momento. Se il pagamento di un mese viene rimborsato o contestato presso la banca (chargeback), **le gemme ricevute per quel mese vengono ritirate** — fino al saldo disponibile, senza che diventi negativo; se la contestazione si risolve a nostro favore, te le restituiamo.",
        },
        { type: "h2", text: "6. Regole di condotta" },
        {
          type: "p",
          text: "Sono vietati: imbroglio, bot e automazione, collusione, molestie, incitamento all'odio, spam in chat, tentativi di aggirare la sicurezza e qualsiasi attività illecita. Le violazioni possono comportare restrizioni, silenziamento in chat o blocco dell'account.",
        },
        { type: "h2", text: "7. Gioco corretto" },
        {
          type: "p",
          text: "I giochi vengono eseguiti sul server con logica deterministica e mani verificabili. Rileviamo i sospetti di collusione tramite segnalazioni automatiche che vengono esaminate da persone — mai ban automatici.",
        },
        { type: "h2", text: "8. Risoluzione" },
        {
          type: "p",
          text: "Puoi eliminare il tuo account in qualsiasi momento dalle impostazioni. Possiamo limitare o revocare l'accesso in caso di violazione dei presenti termini. In caso di risoluzione, i beni virtuali vengono persi senza compensazione.",
        },
        { type: "h2", text: "9. Responsabilità" },
        {
          type: "p",
          text: "Il servizio è fornito «così com'è». Nella misura massima consentita dalla legge non siamo responsabili per danni indiretti o incidentali derivanti dall'uso del servizio.",
        },
        { type: "h2", text: "10. Modifiche e contatti" },
        {
          type: "p",
          text: "Possiamo aggiornare i presenti termini; le modifiche sostanziali saranno annunciate nell'app. Domande: legal@carbonstealth.eu.",
        },
        { type: "h2", text: "11. Moderazione dei contenuti e reclami" },
        {
          type: "p",
          text: "Questa sezione descrive come limitiamo i contenuti che pubblichi su АСО (messaggi nella chat del tavolo, nome del giocatore, note nelle segnalazioni) e come puoi contestare le nostre decisioni (artt. 14, 16 e 17 del Regolamento (UE) 2022/2065). Limitiamo un contenuto o un account solo quando è illegale o viola la sezione 6.",
        },
        {
          type: "ul",
          items: [
            "**Filtro automatico della chat:** ogni messaggio viene accorciato alla lunghezza consentita, i caratteri invisibili vengono rimossi e le parole presenti in un elenco di volgarità vengono mascherate. I messaggi troppo frequenti vengono rifiutati. Il filtro non sanziona né blocca gli account.",
            "**Silenziamento:** puoi silenziare un avversario solo per te. Non è una misura del team e non incide sul suo account.",
            "**Segnalazioni dei giocatori:** dal tavolo puoi segnalare un avversario per comportamento offensivo o contenuti illegali. Ogni segnalazione viene esaminata da una persona del team.",
            "**Segnalazione di contenuti illegali:** chiunque, anche chi non ha un account, può segnalarceli a legal@carbonstealth.eu. Indica perché ritieni il contenuto illegale, dove si trova esattamente (gioco, tavolo o partita, nome del giocatore, ora), il tuo nome e la tua email, e dichiara di ritenere in buona fede che le informazioni siano esatte e complete. Confermeremo la ricezione e ti comunicheremo la decisione.",
            "**Segnali di collusione:** i controlli automatici si limitano a indicare un sospetto. La decisione spetta a una persona del team dopo un esame; non applichiamo sanzioni automatiche.",
            "**Misure possibili:** mascheramento di un messaggio, silenziamento in chat, blocco temporaneo o a tempo indeterminato dell'account.",
          ],
        },
        {
          type: "p",
          text: "**Motivazione.** Quando limitiamo i tuoi contenuti o il tuo account, ti comunicheremo chiaramente: qual è la misura e quanto dura; su quali fatti si basa e se deriva da una segnalazione o da un nostro controllo; se sono stati usati strumenti automatizzati; quale regola dei presenti termini o della legge è stata violata e perché; e come puoi contestarla. In caso di blocco, il motivo e la durata vengono mostrati quando tenti di accedere.",
        },
        {
          type: "p",
          text: "**Reclamo.** Se non sei d'accordo con una nostra decisione, anche con una decisione su una tua segnalazione, scrivi a legal@carbonstealth.eu entro 6 mesi dalla decisione. Indica il tuo nome di giocatore, la decisione e perché ritieni che sia sbagliata. Il reclamo è gratuito, lo esamina una persona del team e rispondiamo entro 14 giorni. Se il reclamo è fondato, revochiamo la misura senza indugio. Ciò non limita il tuo diritto di rivolgerti a un giudice o agli organismi di cui alla sezione 1.",
        },
        {
          type: "p",
          text: "**Pericolo per la vita o la sicurezza.** Se veniamo a conoscenza di informazioni che fanno sospettare un reato che minaccia la vita o la sicurezza di una persona, ne informiamo le autorità competenti (art. 18 del Regolamento (UE) 2022/2065).",
        },
        {
          type: "p",
          text: "**Punto di contatto unico** per le autorità e per gli utenti (artt. 11 e 12 del Regolamento (UE) 2022/2065): legal@carbonstealth.eu. Puoi scriverci in bulgaro, inglese o italiano; risponde una persona, non un sistema automatico.",
        },
        { type: "h2", text: "12. Legge applicabile e foro competente" },
        {
          type: "p",
          text: "I presenti Termini di servizio sono disciplinati dalla legge bulgara. Se utilizzi АСО come **consumatore** e risiedi abitualmente in un altro paese dell'UE, la scelta della legge bulgara non ti priva della protezione assicurata dalle disposizioni inderogabili della legge di quel paese (art. 6, par. 2, del Regolamento (CE) n. 593/2008 «Roma I»).",
        },
        {
          type: "p",
          text: "Se vivi in un paese dell'UE, in qualità di consumatore puoi agire contro {org} davanti al giudice del luogo in cui vivi o davanti ai giudici bulgari. Noi possiamo agire contro di te solo davanti ai giudici del paese in cui vivi (art. 18 del Regolamento (UE) n. 1215/2012). Prima di rivolgerti a un giudice, puoi scriverci a legal@carbonstealth.eu o ricorrere alla risoluzione alternativa delle controversie di cui alla sezione 1.",
        },
        {
          type: "p",
          text: "Vedi anche {privacy}, {cookies} e {responsible}.",
        },
      ],
    },
    privacy: {
      metaTitle: "Informativa sulla privacy",
      metaDescription:
        "Come АСО raccoglie, utilizza e protegge i dati personali (GDPR).",
      updated: "novembre 2026",
      h1: "Informativa sulla privacy",
      blocks: [
        {
          type: "p",
          text: "La presente informativa spiega come {org} («titolare del trattamento») tratta i tuoi dati in АСО, ai sensi del Regolamento generale sulla protezione dei dati (GDPR).",
        },
        { type: "h2", text: "1. Quali dati raccogliamo" },
        {
          type: "ul",
          items: [
            "**Account:** email, nome del giocatore, password con hash (argon2id).",
            "**Accesso esterno:** con l'accesso tramite Google/Facebook — identificatore ed email forniti dal provider.",
            "**Gioco ed economia:** punteggio, livelli, gettoni e gemme virtuali, inventario, cronologia delle partite.",
            "**Pagamenti:** elaborati da Stripe; conserviamo solo un registro dell'acquisto (senza numeri di carta).",
            "**Tecnici:** indirizzo IP e log per la sicurezza e la prevenzione degli abusi.",
            "**Chat:** i messaggi nella chat del tavolo vengono inoltrati in tempo reale solo ai giocatori dello stesso tavolo e **non vengono salvati** nel nostro database.",
            "**Segnalazioni:** quando segnali un giocatore, conserviamo chi ha effettuato la segnalazione, per quale partita e posto al tavolo, la tua nota (può citare il messaggio) e lo stato dell'esame.",
            "**Amici e notifiche:** le richieste di amicizia e il tuo elenco di amici (chi, a chi, stato, data), le notifiche nell'app e se sono state lette.",
            "**Gioco responsabile:** le impostazioni che scegli tu — promemoria del tempo, limite giornaliero ed eventuale modifica in attesa, periodo di autoesclusione — e i minuti in partita nella giornata in corso.",
            "**Gioco corretto:** segnali automatici di possibile collusione tra due giocatori — il gioco, il tipo di sospetto, una valutazione della gravità, le statistiche delle partite a supporto e l'esito dell'esame.",
            "**Moderazione:** in caso di limitazione dell'account — la misura, il motivo e la durata.",
          ],
        },
        { type: "h2", text: "2. Perché li trattiamo (basi giuridiche)" },
        {
          type: "ul",
          items: [
            "**Esecuzione di un contratto:** fornitura dell'account, dei giochi e degli acquisti, delle funzioni amici e notifiche e degli strumenti di gioco responsabile che imposti tu.",
            "**Interesse legittimo** (art. 6, par. 1, lett. f, GDPR): sicurezza; moderazione della chat ed esame delle segnalazioni; rilevamento di collusioni e frodi, perché il gioco sia corretto per tutti. Abbiamo valutato che i tuoi diritti e le tue libertà non prevalgono su questi interessi, perché utilizziamo solo dati provenienti dal gioco stesso, le decisioni le prende una persona e hai il diritto di opporti. Maggiori informazioni su questa valutazione: privacy@carbonstealth.eu.",
            "**Consenso:** cookie facoltativi, ove applicabile.",
            "**Obbligo di legge:** registrazioni contabili degli acquisti.",
          ],
        },
        {
          type: "p",
          text: "**Segnali automatici di collusione (profilazione).** Per tutelare il gioco corretto, un programma analizza le statistiche delle partite (ad esempio i risultati di due giocatori l'uno contro l'altro) e segnala un sospetto di collusione. Si tratta di profilazione ai sensi dell'art. 4, punto 4, GDPR. Il segnale **di per sé non ha conseguenze per te**: ogni segnale viene esaminato da una persona del team, che decide se c'è una violazione. Pertanto non adottiamo decisioni basate unicamente sul trattamento automatizzato (art. 22 GDPR). La base giuridica è l'interesse legittimo. Hai il **diritto di opporti** (art. 21 GDPR) in qualsiasi momento scrivendo a privacy@carbonstealth.eu. In tal caso interromperemo il trattamento, a meno che non abbiamo motivi legittimi cogenti che prevalgono sui tuoi interessi — ad esempio la tutela degli altri giocatori dalle frodi — o che i dati ci servano per una controversia legale.",
        },
        { type: "h2", text: "3. Condivisione" },
        {
          type: "p",
          text: "Condividiamo i dati solo con responsabili del trattamento e destinatari necessari per il servizio. Non vendiamo dati personali. Destinatari:",
        },
        {
          type: "ul",
          items: [
            "**Stripe** — elaborazione dei pagamenti.",
            "**Provider email** — conferma della registrazione e recupero della password.",
            "**Infrastruttura di hosting** — fornitura del servizio.",
            "**Discord Inc.** — al momento della registrazione inviamo il nome del giocatore a un canale eventi interno (log operativo). Discord ha sede negli USA; il trasferimento si basa sul Data Privacy Framework UE–USA (DPF) e/o su clausole contrattuali standard (SCC).",
            "**Sentry** — dati tecnici sugli errori (diagnostica e stabilità del servizio).",
          ],
        },
        { type: "h2", text: "4. Trasferimenti fuori dall'UE" },
        {
          type: "p",
          text: "Quando un destinatario è fuori dall'UE/SEE (ad es. Discord e, in alcune configurazioni, un provider di tracciamento errori o di hosting), il trasferimento si basa su una decisione di adeguatezza (incluso il Data Privacy Framework UE–USA) o su clausole contrattuali standard adottate dalla Commissione europea.",
        },
        { type: "h2", text: "5. Conservazione" },
        {
          type: "p",
          text: "Conserviamo i dati dell'account finché è attivo. In caso di eliminazione anonimizziamo i dati personali e cancelliamo subito amici e notifiche. Le registrazioni degli acquisti possono essere conservate in forma anonimizzata a fini contabili per il periodo previsto dalla legge. Termini specifici (la cancellazione avviene automaticamente ogni notte):",
        },
        {
          type: "ul",
          items: [
            "**Notifiche:** fino a 90 giorni dopo la lettura.",
            "**Segnalazioni sulla chat:** fino a 12 mesi dalla presentazione, una volta concluso l'esame.",
            "**Segnali di collusione:** quelli respinti — fino a 6 mesi dall'esame; quelli confermati — fino a 24 mesi dalla decisione.",
            "**Limitazioni dell'account:** finché la misura è in vigore; nel registro delle azioni del team — fino a 24 mesi.",
            "**Autoesclusione:** finché è in vigore e, in seguito, finché l'account è attivo.",
            "**Indirizzi IP:** per limitare la frequenza delle richieste — solo per pochi minuti; nel log del server web — fino a 14 giorni. L'applicazione non registra indirizzi IP nei propri log.",
            "**Log degli errori (Sentry, se attivo):** secondo il termine di conservazione del provider, non oltre 90 giorni.",
          ],
        },
        {
          type: "p",
          text: "Le segnalazioni e i segnali di collusione **non vengono cancellati subito con l'eliminazione dell'account**, perché riguardano anche altri giocatori e potrebbero servirci in caso di controversia. Li conserviamo solo a tale scopo e solo fino alla scadenza dei termini indicati sopra (interesse legittimo).",
        },
        { type: "h2", text: "6. I tuoi diritti" },
        {
          type: "p",
          text: "Hai diritto di accesso, rettifica, cancellazione, **limitazione del trattamento** (art. 18 GDPR), portabilità e opposizione. Quando trattiamo sulla base del consenso, puoi **revocare il consenso** in qualsiasi momento, senza pregiudicare la liceità del trattamento precedente alla revoca. Direttamente dall'app puoi:",
        },
        {
          type: "ul",
          items: [
            "**scaricare i tuoi dati** (Profilo → Privacy → Scarica i miei dati);",
            "**eliminare il tuo account** (Profilo → Privacy → Elimina account).",
          ],
        },
        {
          type: "p",
          text: "Puoi anche presentare un reclamo alla Commissione per la protezione dei dati personali (CPDP).",
        },
        { type: "h2", text: "7. Sicurezza" },
        {
          type: "p",
          text: "Le password sono sottoposte ad hashing con argon2id; le sessioni utilizzano cookie httpOnly. Applichiamo misure tecniche e organizzative per la protezione dei dati.",
        },
        { type: "h2", text: "8. Contatti" },
        {
          type: "p",
          text: "Richieste sulla privacy: privacy@carbonstealth.eu.",
        },
        {
          type: "p",
          text: "Vedi anche {terms} e {cookies}.",
        },
      ],
    },
    cookies: {
      metaTitle: "Informativa sui cookie",
      metaDescription: "Come АСО utilizza i cookie e tecnologie simili.",
      updated: "giugno 2026",
      h1: "Informativa sui cookie",
      blocks: [
        {
          type: "p",
          text: "Utilizziamo solo cookie strettamente necessari al funzionamento del servizio e un cookie per la preferenza della lingua. Non utilizziamo cookie pubblicitari o di tracciamento di terze parti.",
        },
        { type: "h2", text: "Strettamente necessari" },
        {
          type: "ul",
          items: [
            "`aso_at`, `aso_rt` — cookie di sessione httpOnly (accesso e rinnovo dell'accesso). Senza di essi non puoi rimanere connesso.",
            "Un cookie di stato di breve durata per l'accesso tramite Google/Facebook (protezione CSRF).",
          ],
        },
        {
          type: "p",
          text: "Poiché questi cookie sono strettamente necessari, non richiedono il consenso. Puoi bloccarli dal tuo browser, ma in tal caso l'accesso non funzionerà.",
        },
        { type: "h2", text: "Preferenza della lingua" },
        {
          type: "ul",
          items: [
            "`aso_locale` — ricorda la lingua che hai scelto (fino a 12 mesi). Viene impostato solo dopo che cambi lingua e non traccia il comportamento.",
          ],
        },
        { type: "h2", text: "Archiviazione locale" },
        {
          type: "p",
          text: "Conserviamo piccole preferenze (lingua, movimento ridotto, conferma del banner dei cookie) nell'archiviazione locale del browser — non lasciano il tuo dispositivo.",
        },
        { type: "h2", text: "Contatti" },
        {
          type: "p",
          text: "Domande: privacy@carbonstealth.eu. Vedi anche {privacy}.",
        },
      ],
    },
    responsible: {
      metaTitle: "Gioco responsabile",
      metaDescription:
        "АСО è un gioco sociale. Consigli per un gioco equilibrato e strumenti: promemoria del tempo, limite giornaliero e autoesclusione.",
      h1: "Gioco responsabile",
      blocks: [
        {
          type: "p",
          text: "АСО è un **gioco sociale** con gettoni virtuali che non hanno valore monetario e non possono essere convertite in denaro. Anche senza denaro reale, vogliamo che il gioco resti un divertimento, non un obbligo.",
        },
        { type: "h2", text: "I nostri principi" },
        {
          type: "ul",
          items: [
            "Solo per persone di età superiore a 18 anni.",
            "I gettoni virtuali non sono denaro e non possono essere prelevati.",
            "Niente «pay to win» — gli acquisti offrono estetica, comodità e gettoni per entrare ai tavoli, mai carte, mosse o punteggio migliori.",
            "Fiche gratuite ogni giorno — non è necessario acquistare per giocare.",
          ],
        },
        { type: "h2", text: "Consigli per l'equilibrio" },
        {
          type: "ul",
          items: [
            "Imponiti dei limiti di tempo e fai delle pause.",
            "Gioca per piacere, non per «recuperare» le perdite.",
            "Non lasciare che il gioco tolga spazio al sonno, al lavoro o alle persone care.",
          ],
        },
        { type: "h2", text: "Strumenti nel profilo" },
        {
          type: "p",
          text: "In Profilo → Gioco responsabile puoi impostare tu stesso dei limiti al tuo tempo su АСО:",
        },
        {
          type: "ul",
          items: [
            "**Promemoria del tempo di gioco** — ogni 30, 60 o 120 minuti (o disattivato) mostriamo «Stai giocando da X min» con i pulsanti «Pausa» e «Continua».",
            "**Limite di gioco giornaliero** — facoltativo (da 30 min a 6 h). Contiamo i minuti in partita; raggiunto il limite, nuovi tavoli e code si chiudono fino a mezzanotte (ora di Sofia) e la partita già iniziata si porta a termine. Un limite più basso vale subito; uno più alto o la sua rimozione dopo 24 ore.",
            "**Autoesclusione** — per 24 ore, 7 giorni, 30 giorni o 6 mesi. In questo periodo non puoi sederti a un tavolo, entrare in coda né acquistare nel negozio. L'autoesclusione non può essere annullata prima della scadenza — di proposito, perché la pausa sia vera.",
          ],
        },
        { type: "h2", text: "Hai bisogno di aiuto?" },
        {
          type: "p",
          text: "Se senti che il gioco o il gioco d'azzardo ti stanno influenzando negativamente, cerca supporto. Per i giocatori in Bulgaria, una consulenza anonima è offerta dalla **Linea informativa nazionale bulgara su droghe, alcol e gioco d'azzardo**, gestita dall'associazione «Solidarnost»: telefono 0888 99 18 66 nei giorni lavorativi, oltre a chat ed email su drugsinfo-bg.org. Puoi rivolgerti anche al tuo medico di base o a uno psicologo. In caso di pericolo immediato chiama il **112**. All'estero puoi iniziare da {begambleaware}.",
        },
        {
          type: "p",
          text: "Puoi eliminare il tuo account in qualsiasi momento da Profilo → Privacy. Vedi anche {terms}.",
        },
      ],
    },
  },
};
