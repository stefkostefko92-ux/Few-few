# Ключови думи: коя фраза на коя страница

Проверено на 22.12.2026. Една фраза = една страница, за да не се конкурират две наши страници помежду си.
Източник на истината за заглавия, описания, H1 и ключови думи е `scripts/seo-titles.py` (`PAGES`); тук е защо.

**Доказателство.** „Търси се“ означава, че Google сам предлага фразата, докато човек пише (автоматичните подсказки за
Италия, България и английски, снети на 22.12.2026). Обеми **няма**: Semrush иска нов вход, а числа не измисляме.
Истинската мярка след деплоя е Search Console → „Ефективност“ (импресии, позиция, заявки).

## Пари: страници, които продават

| Фраза (търси се) | Страница | Старо заглавие (до 22.12.2026) |
|---|---|---|
| realizzazione siti web professionali / prezzi | `/servizi/sviluppo-siti-web/` | Realizzazione Siti Web Professionali da €658 + IVA |
| realizzazione siti e-commerce prezzi | `/servizi/ecommerce/` | Realizzazione E-Commerce e Negozi Online da €1.825 + IVA |
| software su misura per aziende | `/` | Web Agency: Siti Web, E-commerce, ERP e SEO |
| ERP per PMI | `/servizi/erp/`, статията `/blog/erp-per-pmi/` (с кога и колко) | Sistemi ERP su Misura per PMI da €5.000 |
| software gestionale personalizzato | `/soluzioni/software-aziendale/` | Software aziendale e gestionale su misura |
| gestionale per ascensoristi | `/settori/ascensori/` | Siti Web e Software per Aziende Ascensoristiche |
| gestionale produzione | `/settori/produzione-industria/` | Siti Web e Software per Produzione e Industria |
| preventivo sito web online | `/strumenti/preventivo/` | Calcolatore Preventivo Sito Web Gratis (една входяща връзка) |
| agenti AI / chatbot per aziende | `/soluzioni/intelligenza-artificiale/` | Intelligenza artificiale per aziende: agenti AI |
| stampa 3D ricambi, reverse engineering 3D | `/soluzioni/tecnologia-industriale/` | Tecnologia industriale: dal pezzo al file CNC |
| manutenzione sito web costo, hosting gestito | `/servizi/hosting/` | Hosting Cloud Gestito da €13/mese + IVA |
| analisi sito web gratis | `/test/` | Analisi Gratuita del Tuo Sito |
| изработка на сайт цени | `/bg/uslugi/web-razrabotka/`, `/bg/ceni/` | Изработка на сайт и уеб дизайн от €790 с ДДС |
| изработка на онлайн магазин цена | `/bg/uslugi/ecommerce/` | Изработка на онлайн магазин от €2190 с ДДС |
| ERP система цена, складов софтуер | `/bg/uslugi/erp/`, `/bg/resheniya/biznes-softuer/` | ERP Система за Бизнеса от €5000 |
| поддръжка на сайт цена | `/bg/uslugi/hosting/` | Управляван Хостинг от €15/месец с ДДС |
| AI чатбот за сайт, AI агенти | `/bg/resheniya/izkustven-intelekt/` | Изкуствен интелект за фирми: AI агенти |
| 3D сканиране цена | `/bg/resheniya/industrialni-tehnologii/` | Индустриални технологии: от детайла до CNC файла |
| website cost calculator | `/en/tools/quote-calculator/` | Free Website Quote Calculator |
| elevator / lift company software | `/en/industries/ascensori/` | Web & Software for Elevator Companies |
| private LLM for business, AI agents for small business | `/en/solutions/artificial-intelligence/` | Artificial intelligence for business: AI agents |
| software company Bulgaria, web design Bulgaria | `/en/` | Web Design & Development, E-commerce, ERP, SEO |

## Без подсказки в Google — не гоним

calcolo preventivo sito web · sviluppo software su misura costo · sito aziendale prezzi · custom ERP for small business ·
калкулатор цена на сайт · 3D печат на резервни части · софтуер за асансьори.
Думите могат да стоят в текста, но не са водеща фраза на страница.

## Предложени нови статии (не са написани; решава собственикът)

1. **„Quanto costa un gestionale personalizzato“** (IT/EN/BG): много подсказки (magazzino, ristorante, hotel, su misura), а
   в прегледаните резултати няма ясни цени в евро. Имаме реален пример: ERP Ascensori.
2. **„Preventivo sito web: esempio e come leggerlo“**: търсят се „esempio“ и „pdf“; води към калкулатора.
3. **„LLM locale o AI in cloud per l'azienda“**: търсят се „llm locale“ и „ai on premise vs cloud“; пишем от собствен опит.
4. **„Складова програма за производство“** (BG): търси се с „безплатна“, „за магазин“, „за производство“.

## Правила

- Нови страници „<услуга> <град>“ не правим (`scripts/seo-index-policy.py`): град се индексира само с реален клиент или офис.
- Заглавие до 60 знака, описание 70–165; скриптът спира при нарушение.
- Мета `keywords` не тежи в Google; стои заради Bing/Yandex/Seznam и правилото на репото. Тежат заглавието, H1, първият абзац и
  връзките между страниците.
