"""Текстовете на трите начални (it/en/bg). Българският е изходният; факти и числа — само проверими.

Пакетите и цените идват от src/pricing.json, петте направления — от scripts/generate-solutions.py,
адресите — от scripts/site_shell.py. Тук са само думите."""

LANGS = ("it", "en", "bg")

S = {
    # ── начало ──
    "h1": ("Software su misura per aziende e industria", "Custom software for business and industry", "Софтуер по поръчка за фирми и индустрия"),
    "lead": ("Ordini, magazzino, fatture, macchine: ogni azienda ha già i suoi fili. Noi li tessiamo in un solo sistema.",
             "Orders, stock, invoices, machines: every company already has its threads. We weave them into one system.",
             "Поръчки, склад, фактури, машини: всяка фирма вече има своите нишки. Ние ги втъкаваме в една система."),
    "desc": ("Progettiamo e sviluppiamo ERP e software gestionale su misura, software per la produzione, siti web ed e-commerce, con la precisione di un'officina di ingegneria. Lavoriamo con l'intelligenza artificiale: 37 agenti AI specializzati e un modello Qwen 4 sul nostro server nell'UE, per i dati che non devono arrivare a fornitori esterni.",
             "We design and build custom ERP and business software, production software, websites and e-commerce, with the precision of an engineering shop. We work with artificial intelligence: 37 specialized AI agents and a Qwen 4 model on our EU server, for data that must not reach outside AI providers.",
             "Проектираме и разработваме ERP и бизнес софтуер по поръчка, софтуер за производството, сайтове и онлайн магазини, с прецизността на инженерен цех. Работим с изкуствен интелект: 37 специализирани AI агента и модел Qwen 4 на наш сървър в ЕС, за данни, които не бива да стигат до външни доставчици."),
    "alt_hero": ("Paesaggio di fibra di carbonio attraversato da un filo di luce", "A carbon-fibre landscape crossed by a thread of light", "Пейзаж от карбонови влакна, пресечен от нишка светлина"),
    "alt_loom": ("Fili sciolti che diventano tessuto", "Loose threads becoming a woven cloth", "Свободни нишки, които се превръщат в тъкан"),
    "before": ("Prima: fogli Excel, email e carta.", "Before: spreadsheets, emails and paper.", "Преди: таблици в Excel, имейли и хартия."),
    "after": ("Dopo: un gestionale che tiene insieme tutto.", "After: one system that holds it all together.", "След това: една система, която държи всичко заедно."),
    # ── сградата ──
    "tower_h": ("A ogni piano, uno strato in più", "Every floor adds a layer", "На всеки етаж още един слой"),
    "tower_p": ("Scendete con noi. Ogni piano aggiunge un pezzo e al piano terra il sistema è completo.",
                "Ride down with us. Every floor adds a part, and by the ground floor the system is complete.",
                "Слезте с нас. Всеки етаж добавя част, а на партера системата е готова."),
    "alt_tower": ("Edificio in sezione: ogni piano è una soluzione di Carbon Stealth", "Cutaway building: every floor is a Carbon Stealth solution", "Сграда в разрез: всеки етаж е решение на Carbon Stealth"),
    "floors": ("Piani", "Floors", "Етажи"), "floor": ("Piano", "Floor", "Етаж"),
    "all_sol": ("Tutte le soluzioni", "All solutions", "Всички решения"),
    # ── вратите ──
    "built_h": ("Ecco cosa abbiamo già costruito", "Here is what we have already built", "Ето какво вече построихме"),
    "built_p": ("Quattro strati, quattro lavori veri.", "Four layers, four real projects.", "Четири слоя, четири истински проекта."),
    "alt_dev": ("Un sistema composto da cinque strati", "A system made of five layers", "Система от пет слоя"),
    "see": ("Vedi il progetto", "See the project", "Вижте проекта"),
    "one_h": ("Un solo sistema, un solo fornitore", "One system, one supplier", "Една система, един доставчик"),
    "one_p": ("Si parte da quello che serve oggi. Gli altri strati si aggiungono quando l'azienda cresce.",
              "Start with what you need today. The other layers come in as the company grows.",
              "Започвате с това, което ви трябва днес. Другите слоеве се добавят, когато фирмата расте."),
    # ── още проекти ──
    "more_h": ("Altri lavori", "More of our work", "Още наши проекти"),
    "more_p": ("Tutti i progetti, raccolti su un solo sito:", "Every project, collected on one site:", "Всички проекти, събрани на един сайт:"),
    "prev": ("Precedenti", "Previous", "Предишни"), "next": ("Successivi", "Next", "Следващи"),
    # ── платформи ──
    "prod_h": ("Le nostre piattaforme", "Our platforms", "Нашите платформи"),
    "store": ("Chrome Web Store", "Chrome Web Store", "Chrome Web Store"),
    "publisher": ("Nella scheda del Chrome Web Store: «Established publisher», creato dal proprietario del sito indicato, nessuna violazione delle norme. 63 lingue.",
                  "On its Chrome Web Store listing: “Established publisher”, created by the owner of the listed website, no history of policy violations. 63 languages.",
                  "В страницата в Chrome Web Store: „Established publisher“, създадено от собственика на посочения сайт, без нарушения на правилата. 63 езика."),
    # ── лаборатория ──
    "lab_h": ("Dal fisico al digitale e ritorno", "From physical to digital and back", "От физичното към дигиталното и обратно"),
    "lab_p": ("Reverse engineering di componenti e dispositivi: scansione, ricostruzione CAD, analisi di protocolli e firmware. Poi stampiamo in 3D prototipi, ricambi introvabili e piccole serie: dal pezzo rotto al file STL al pezzo nuovo.",
              "Reverse engineering of parts and devices: scanning, CAD reconstruction, protocol and firmware analysis. Then we 3D print prototypes, unobtainable spare parts and small batches: from broken part to STL file to new part.",
              "Reverse engineering на части и устройства: сканиране, CAD реконструкция, анализ на протоколи и фърмуер. След това принтираме на 3D принтер прототипи, ненамираеми резервни части и малки серии: от счупената част през STL файла до новата."),
    "lab_l": (["Scansione e ricostruzione CAD di parti meccaniche", "Stampa 3D: prototipi, ricambi, piccole serie (FDM)", "Analisi di protocolli, firmware e dispositivi embedded"],
              ["Scanning and CAD reconstruction of mechanical parts", "3D printing: prototypes, spare parts, small batches (FDM)", "Protocol, firmware and embedded device analysis"],
              ["Сканиране и CAD реконструкция на механични части", "3D печат: прототипи, резервни части, малки серии (FDM)", "Анализ на протоколи, фърмуер и embedded устройства"]),
    "lab_cta": ("Portaci il pezzo", "Bring us the part", "Донесете ни частта"),
    "alt_lab": ("Strato meccanico del sistema, con ruota e guide", "The mechanical layer of the system, with wheel and rails", "Механичният слой на системата, с колело и водачи"),
    # ── браншове ──
    "sect_h": ("Per settore", "By industry", "По бранш"),
    "sect_first": ("Aziende ascensoristiche", "Elevator companies", "Асансьорни фирми"),
    "sect_tag": ("ERP di produzione, rilievi impianti e cataloghi B2B: tre sistemi reali per il settore.",
                 "Production ERP, installation surveys and B2B catalogs: three real systems for the sector.",
                 "Производствен ERP, огледи на уредби и B2B каталози: три реални системи за бранша."),
    "sect_all": ("Tutti i settori", "All industries", "Всички браншове"),
    # ── цени ──
    "price_all": ("Listino completo, IVA e condizioni", "Full price list, VAT and terms", "Пълен ценоразпис, ДДС и условия"),
    "price_note": ("Prezzi in euro, IVA esclusa: l'IVA non si paga solo ed esclusivamente se sei un'azienda con partita IVA valida, i privati pagano sempre l'IVA (20%). ERP, software su misura e app mobile: preventivo fisso dopo l'analisi.",
                   "Prices in euro, excluding VAT: VAT is waived only and exclusively for companies with a valid VAT number, private individuals always pay VAT (20%). ERP, custom software and mobile apps: fixed quote after analysis.",
                   "Всички цени са в евро, с включен 20% ДДС. ERP, софтуер по поръчка и мобилни приложения: фиксирана оферта след анализ."),
    "tools_p": ("Non sai da dove partire?", "Not sure where to start?", "Не знаете откъде да започнете?"),
    "tools_calc": ("Calcola il preventivo del sito", "Estimate your website cost", "Сметнете цената на сайта"),
    "tools_test": ("Analizza gratis il sito che hai", "Analyse your current site for free", "Анализирайте безплатно сегашния си сайт"),
    # ── за нас ──
    "about_h": ("Creiamo soluzioni digitali che funzionano: dai giochi per browser ai sistemi per ascensori, dall'e-commerce alla sicurezza dei server.",
                "We build digital solutions that work: from browser games to elevator systems, from e-commerce to server security.",
                "Създаваме дигитални решения, които работят: от браузър игри до системи за асансьори, от онлайн магазини до защита на сървъри."),
    "about_p": ("Carbon Stealth è un'agenzia digitale completa: web app, giochi multiplayer, dashboard IoT, programmazione PLC. Da Bobov Dol per il mondo intero.",
                "Carbon Stealth is a full-spectrum digital agency: web apps, multiplayer games, IoT dashboards, PLC programming. From Bobov Dol to the entire world.",
                "Carbon Stealth е дигитална агенция с пълен спектър от услуги: уеб приложения, мултиплейър игри, IoT, PLC програмиране. От Бобов дол за целия свят."),
    "stats": ([("37", "agenti AI nel nostro lavoro"), ("14", "progetti online nel portfolio"), ("3", "lingue: italiano, inglese, bulgaro"), ("0", "template usati")],
              [("37", "AI agents in our work"), ("14", "live projects in the portfolio"), ("3", "languages: Italian, English, Bulgarian"), ("0", "templates used")],
              [("37", "AI агента в работата ни"), ("14", "проекта на живо в портфолиото"), ("3", "езика: български, италиански, английски"), ("0", "шаблона")]),
    "about_more": ("Chi siamo", "About us", "За нас"),
    "why": ("L'assistenza dopo la consegna è compresa: da 30 giorni a 12 mesi, secondo il pacchetto.",
            "Support after delivery is included: from 30 days to 12 months, depending on the package.",
            "Поддръжката след предаването е включена: от 30 дни до 12 месеца според пакета."),
    "cov_h": ("Dalla Bulgaria a Milano", "From Bulgaria to Milan", "От България до Милано"),
    "cov_p": ("Due hub reali, una sola tolleranza. Tra Bobov Dol e Milano ci sono 1.158 km in linea d'aria; per il resto dell'UE lavoriamo da remoto.",
              "Two real hubs, one tolerance. Bobov Dol and Milan are 1,158 km apart in a straight line; across the rest of the EU we work remotely.",
              "Два реални хъба, един толеранс. Между Бобов дол и Милано има 1158 км по въздух; в останалата част от ЕС работим от разстояние."),
    "a": ("Bobov Dol", "Bobov Dol", "Бобов дол"), "b": ("Milano", "Milan", "Милано"),
    "cities": ("Dove lavoriamo", "Where we work", "Къде работим"), "cities_all": ("Tutte le città", "All cities", "Всички градове"),
    # ── игри ──
    "games_p": ("Giochi browser multiplayer con le regole sul server: Nexus Dominion, FiveM Bulgaria.",
                "Multiplayer browser games with the rules on the server: Nexus Dominion, FiveM Bulgaria.",
                "Мултиплейър браузър игри с правилата на сървъра: Nexus Dominion, FiveM Bulgaria."),
    "games_l": ("Scopri i giochi", "Explore the games", "Вижте игрите"),
    # ── въпроси, форма ──
    "guides_h": ("Guide utili", "Useful guides", "Полезни статии"),
    "faq_h": ("Domande frequenti", "Frequently asked questions", "Въпроси и отговори"),
    "form_h": ("Hai un progetto?", "Got a project?", "Имате проект?"),
    "form_p": ("Raccontacelo in due righe. Rispondiamo entro 24 ore con un preventivo gratuito.",
               "Tell us in two lines. We reply within 24 hours with a free quote.",
               "Разкажете ни в два реда. Отговаряме до 24 часа с безплатна оферта."),
    "alt_scene": ("Marchio Carbon Stealth VCC", "The Carbon Stealth VCC mark", "Знакът на Carbon Stealth VCC"),
}

# етаж → направление в generate-solutions.py; връзките водят към услугите (индекси в site_shell.U[…]["svc"])
FLOORS = [
    dict(k=4, dir="business", slab="logic", links=[(3, ("ERP su misura", "Custom ERP", "ERP по поръчка")), (2, ("Software e gestionali", "Business software", "Софтуер по поръчка")), (None, ("Integrazioni API", "API integrations", "API интеграции"))],
         alt=("Ufficio con il gestionale sugli schermi", "Office with the business software on screen", "Офис със софтуера на екраните")),
    dict(k=3, dir="industrial", slab="gear", links=[(None, ("Reverse engineering", "Reverse engineering", "Реверсивен инженеринг")), (None, ("Stampa 3D", "3D printing", "3D печат")), (None, ("DXF e G-code", "DXF and G-code", "DXF и G-code"))],
         alt=("Officina con robot e fresa", "Workshop with a robot and a milling machine", "Цех с робот и фреза")),
    dict(k=2, dir="web", slab="lid", links=[(0, ("Siti", "Websites", "Сайтове")), (1, ("E-commerce", "E-commerce", "Онлайн магазини")), (4, ("App", "Apps", "Приложения")), (5, ("SEO, GEO e AEO", "SEO, GEO and AEO", "SEO, GEO и AEO"))],
         alt=("Magazzino di un e-commerce", "The warehouse of an online store", "Склад на онлайн магазин")),
    dict(k=1, dir="ai", slab="core", links=[(None, ("37 agenti specializzati", "37 specialized agents", "37 специализирани агента")), (None, ("Assistenza clienti con AI", "AI customer support", "Обслужване на клиенти с AI")), (None, ("LLM privato sul nostro server", "Private LLM on our server", "Частен LLM на наш сървър"))],
         alt=("Sala server", "Server room", "Сървърно помещение")),
    dict(k=0, dir=None, slab="base", links=[(6, ("Hosting nell'UE", "EU hosting", "Хостинг в ЕС")), (None, ("Manutenzione", "Maintenance", "Поддръжка")), (None, ("Sicurezza informatica", "Cybersecurity", "Киберсигурност"))],
         name=("Hosting e assistenza", "Hosting and support", "Хостинг и поддръжка"),
         text=("La base che regge tutto: server nell'UE, backup, aggiornamenti e sicurezza.", "The base that carries everything: servers in the EU, backups, updates and security.", "Основата, която държи всичко: сървъри в ЕС, резервни копия, обновления и сигурност."),
         go=("Scopri l'hosting", "Explore hosting", "Вижте хостинга"),
         alt=("Ingresso al piano terra", "Ground-floor entrance", "Вход на партера")),
]
GO = {"business": ("Scopri il software aziendale", "Explore business software", "Вижте бизнес софтуера"),
      "industrial": ("Scopri la tecnologia industriale", "Explore industrial technology", "Вижте индустриалните технологии"),
      "web": ("Scopri siti ed e-commerce", "Explore websites and e-commerce", "Вижте сайтовете и магазините"),
      "ai": ("Scopri l'intelligenza artificiale", "Explore artificial intelligence", "Вижте изкуствения интелект")}

# четирите проекта зад вратите: слой по слой (k = стъпка на скрола)
BUILT = [
    dict(k=2, dir="web", shot="panev-ascensori", name="Panev Ascensori", url="asc", live="https://panevascensori.it",
         text=("Staffe brevettate per ascensori: listino di 48 articoli con vista 3D fotorealistica, in tre lingue.", "Patented elevator brackets: a 48-item price list with a photorealistic 3D view, in three languages.", "Патентовани скоби за асансьори: ценоразпис от 48 артикула с фотореалистичен 3D изглед, на три езика.")),
    dict(k=3, dir="business", shot="erp-ascensori", name="ERP Ascensori", url="cs_erp", live="https://erp.carbonstealth.eu",
         text=("ERP per un produttore di ascensori: produzione, magazzino, fatture, 7 livelli di accesso.", "ERP for an elevator manufacturer: production, warehouse, invoices, 7 access levels.", "ERP за производител на асансьори: производство, склад, фактури, 7 нива на достъп.")),
    dict(k=4, dir="ai", shot="chatchat", name="ChatChat", url="cs_chat", live=None,
         text=("Supporto tecnico con AI per i quadri di manovra: risponde solo dai manuali e indica la fonte.", "AI technical support for elevator control panels: it answers only from the manuals and cites the source.", "Техническа поддръжка с AI за асансьорни табла: отговаря само по наръчниците и посочва източника.")),
    dict(k=5, dir="industrial", shot="korpora", name="Korpora", url=None, live="https://korpora.carbonstealth.eu",
         text=("Mobili su misura nel browser, dal 3D al G-code per le macchine.", "Made-to-measure furniture in the browser, from 3D to G-code for the machines.", "Мебели по мярка в браузъра, от 3D модела до G-code за машините.")),
]

# останалите проекти: (снимка, адрес, име it/en, име bg, описание)
WORKS = [
    ("rilievi", "https://rilievi.carbonstealth.eu", "Rilievi Impianti", None, ("Schede di rilievo dal telefono che preparano gli ordini ai costruttori.", "Survey sheets filled in on a phone that prepare the manufacturers' orders.", "Схеми за оглед от телефона, които подготвят поръчките към производителите.")),
    ("fakturist", "https://fakturist.carbonstealth.eu", "Fakturist", "Фактурист", ("Fatturazione online per aziende e studi contabili bulgari, con XML strutturato EN 16931.", "Online invoicing for Bulgarian companies and accounting firms, with EN 16931 structured XML.", "Онлайн фактуриране за български фирми и счетоводни кантори, със структуриран XML по EN 16931.")),
    ("nexus-dominion", "https://nexus.carbonstealth.eu", "Nexus Dominion", None, ("MMO browser dark fantasy medievale: gilde, dungeon, battaglie PvP ed economia gestita dai giocatori.", "Medieval dark-fantasy browser MMO: guilds, dungeons, PvP battles and a player-driven economy.", "Средновековна dark fantasy браузър MMO игра: гилдии, подземия, PvP битки и икономика, управлявана от играчите.")),
    ("treti-mart", "https://tretimart.carbonstealth.eu", "Treti Mart", None, ("Il marketplace bulgaro: annunci gratuiti e pagamenti sicuri.", "The Bulgarian marketplace: free listings and secure payments.", "Българският маркетплейс: безплатни обяви и сигурни плащания.")),
    ("zabobovdol", "https://zabobovdol.carbonstealth.eu", "Za Bobov Dol", "За Бобов дол", ("Portale civico per la città di Bobov Dol: servizi, segnalazioni, trasparenza.", "Civic portal for the town of Bobov Dol: services, citizen reports, transparency.", "Граждански портал за град Бобов дол: услуги, сигнали, прозрачност.")),
    ("eternal-touch", "https://eternaltouch.it", "Eternal Touch", None, ("Atelier di decorazioni in gesso fatte a mano: vetrina e catalogo in tre lingue.", "Handmade plaster decorations atelier: showcase and catalogue in three languages.", "Ателие за ръчни гипсови декорации: витрина и каталог на три езика.")),
    ("ospedali-trasparenti", "https://ospedalitrasparenti.it", "Ospedali Trasparenti", None, ("Dati pubblici sugli ospedali italiani, accessibili e confrontabili.", "Public data on Italian hospitals, accessible and comparable.", "Публични и сравними данни за италианските болници.")),
    ("mastilko", "https://mastilko-bg.com", "Mastilko", "Мастилко", ("Etichette, biglietti da visita e CV gratuiti, pronti per la stampa, senza registrazione.", "Free labels, business cards and CVs, print-ready, no signup.", "Безплатни етикети, визитки и CV, готови за печат, без регистрация.")),
    ("vizitka", "https://vizitka-bg.com", "Vizitka", None, ("Biglietto da visita digitale con QR permanente: cambi numero e tutti i biglietti si aggiornano.", "Digital business card with a permanent QR: change your number and every card updates itself.", "Дигитална визитка с постоянен QR код: сменяте телефона и всички визитки се обновяват.")),
    ("evanita-sport", "https://evanita-bg.com", "Evanita Sport", None, ("Studio femminile di Kangoo Jumps e allenamento della forza a Dupnitsa.", "Women's Kangoo Jumps and strength training studio in Dupnitsa.", "Дамско студио за Kangoo Jumps и силови тренировки в Дупница.")),
    ("ou-vaptsarov", "https://ouvaptsarov.com", "OU Nikola Vaptsarov", "ОУ „Никола Вапцаров“", ("Il sito ufficiale della scuola di Bobov Dol, con sezione notizie.", "The official website of the school in Bobov Dol, with a news section.", "Официалният сайт на училището в Бобов дол, с раздел за новини.")),
]

ADBLOCK = dict(url="https://adblock.carbonstealth.eu", store="https://chromewebstore.google.com/detail/supreme-adblock/chbjbiabkgocfbbfhednpbhfeipjcclk",
               text=("Estensione Chrome (MV3) che blocca la pubblicità: annunci video YouTube, sponsorizzati FB/IG, tracker e muri anti-adblock. Nessuna telemetria.",
                     "Chrome extension (MV3) that blocks ads: YouTube video ads, FB/IG sponsored posts, trackers and anti-adblock walls. Zero telemetry.",
                     "Chrome разширение (MV3), което блокира реклами: видео реклами в YouTube, спонсорирани във FB/IG, тракери и anti-adblock стени. Без телеметрия."))
PRODUCTS = [
    ("Supreme Bot", "https://supremebot.carbonstealth.eu", ("Bot Discord per ticket e piattaforma SaaS multi-tenant: ticket, moduli di candidatura, pannelli, bot white-label e AI.", "Discord ticket bot and multi-tenant SaaS platform: tickets, application forms, panels, white-label bots and AI.", "Discord бот за тикети и multi-tenant SaaS платформа: тикети, формуляри за кандидатстване, панели, white-label ботове и AI.")),
    ("FiveM Bulgaria", "https://fivembulgaria.carbonstealth.eu", ("Tutti i server FiveM RP bulgari in un posto: stato online, giocatori, framework, whitelist e Discord. Aggiornamento automatico.", "Every Bulgarian FiveM RP server in one place: online status, player count, framework, whitelist and Discord. Auto-updating.", "Всички български FiveM RP сървъри на едно място: онлайн статус, брой играчи, рамка, whitelist и Discord. Обновява се автоматично.")),
    ("CS ERP Demo", "https://erp.carbonstealth.eu", ("Demo live del sistema ERP: prova i moduli CRM, magazzino, contabilità e dashboard BI.", "Live demo of the ERP system: try the CRM, warehouse, accounting and BI dashboard modules.", "Демо на живо на ERP системата: пробвайте модулите CRM, склад, счетоводство и BI табло.")),
]

SECTORS = [
    ("produzione-industria", ("Produzione e industria", "Manufacturing and industry", "Производство и индустрия")),
    ("artigiani-officine", ("Artigiani e officine", "Artisans and workshops", "Занаятчии и сервизи")),
    ("servizi-professionali", ("Servizi professionali", "Professional services", "Професионални услуги")),
    ("scuole-formazione", ("Scuole e formazione", "Schools and training", "Училища и обучение")),
    ("ecommerce-alimentari", ("E-commerce alimentari", "Food e-commerce", "Хранителни онлайн магазини")),
    ("studi-medici", ("Studi medici", "Medical practices", "Медицински кабинети")),
]

CITIES = [
    ("milano", "Milano", "Milan", "Милано"), ("roma", "Roma", "Rome", "Рим"), ("torino", "Torino", "Turin", "Торино"), ("firenze", "Firenze", "Florence", "Флоренция"),
    ("napoli", "Napoli", "Naples", "Неапол"), ("bologna", "Bologna", "Bologna", "Болоня"), ("verona", "Verona", "Verona", "Верона"), ("genova", "Genova", "Genoa", "Генуа"),
    ("bari", "Bari", "Bari", "Бари"), ("padova", "Padova", "Padua", "Падуа"), ("sofia", "Sofia", "Sofia", "София"), ("plovdiv", "Plovdiv", "Plovdiv", "Пловдив"),
    ("varna", "Varna", "Varna", "Варна"), ("burgas", "Burgas", "Burgas", "Бургас"), ("ruse", "Ruse", "Ruse", "Русе"), ("stara-zagora", "Stara Zagora", "Stara Zagora", "Стара Загора"),
    ("veliko-tarnovo", "Veliko Tarnovo", "Veliko Tarnovo", "Велико Търново"), ("blagoevgrad", "Blagoevgrad", "Blagoevgrad", "Благоевград"),
    ("kyustendil", "Kyustendil", "Kyustendil", "Кюстендил"), ("dupnitsa", "Dupnitsa", "Dupnitsa", "Дупница"),
]

FAQ = {
    "it": [
        ("Quali servizi offre Carbon Stealth VCC?", "Carbon Stealth offre sviluppo web (React, Node.js, PostgreSQL), sviluppo giochi (FiveM, browser MMO), sistemi embedded e IoT (PLC, Modbus, Eurotherm), DevOps (Docker, Nginx, server VPS nell'UE), branding e design, e consulenza tecnica."),
        ("Usate l'intelligenza artificiale? Dove finiscono i miei dati?", "Sì. Per i dati riservati usiamo Qwen 4 sul nostro server nell'Unione europea: non li inviamo a nessun fornitore di AI esterno. Per i compiti più complessi usiamo Claude tramite Google Vertex AI nella regione UE; nello sviluppo usiamo Claude Code, senza i vostri dati personali o riservati. Prima di iniziare vi diciamo quale strada usiamo, e decidete voi. Lavoriamo con 37 agenti AI specializzati, con la sicurezza informatica prima di tutto. Claude è un marchio di Anthropic e Qwen di Alibaba Cloud: non siamo loro partner."),
        ("Dove si trova Carbon Stealth?", "Sede legale a Bobov Dol, Bulgaria (EIK: 208725180, indirizzo: ul. Samuil 3, 2670). Serviamo clienti da remoto in tutta Europa e nel mondo."),
        ("Cos'è Nexus Dominion?", "Un MMO browser dark fantasy medievale costruito con React, Vite, Three.js, Node.js, TypeScript, SQLite e Docker. Ha 36 pagine di gioco, più di 50 tabelle nel database, battaglie a turni, arena PvP, chat e notifiche in tempo reale."),
        ("Carbon Stealth sviluppa risorse FiveM?", "Sì. Sviluppiamo risorse FiveM: sistemi anti-cheat con euristiche comportamentali, tablet meccanico, script e risorse racing. Supporto multi-framework QBCore e ESX."),
        ("Con quali sistemi embedded e IoT lavorate?", "Controller forni Eurotherm EPC3004 via Modbus RTU/TCP, PLC WAGO PFC200 con CODESYS, schede controllo ascensori con 102 punti I/O e macchine a 14 stati, dispositivi IoT Arduino/ESP32."),
        ("Qual è lo stack tecnologico?", "React, Node.js, TypeScript, Python, Prisma ORM, PostgreSQL, Redis, Docker, Nginx, Three.js, WebGL, GSAP, Socket.IO. Infrastruttura: VPS nell'UE, Ubuntu 24.04, Let's Encrypt SSL."),
    ],
    "en": [
        ("What services does Carbon Stealth VCC offer?", "Carbon Stealth offers web development (React, Node.js, PostgreSQL), game development (FiveM, browser MMOs), embedded systems (PLC, Modbus, Eurotherm), DevOps (Docker, Nginx, VPS servers in the EU), branding, and code rescue consulting."),
        ("Do you use artificial intelligence? Where does my data go?", "Yes. For confidential data we use Qwen 4 on our server in the European Union: we do not send it to any outside AI provider. For the most complex tasks we use Claude through Google Vertex AI in the EU region; in development we use Claude Code, without your personal or confidential data. Before we start we tell you which route we use, and you choose. We work with 37 specialized AI agents, with cybersecurity first. Claude is a trademark of Anthropic and Qwen of Alibaba Cloud: we are not their partners."),
        ("Where is Carbon Stealth located?", "Based in Bobov Dol, Bulgaria (EIK: 208725180, address: ul. Samuil 3, 2670). Serving clients remotely across Europe and worldwide."),
        ("What is Nexus Dominion?", "A medieval dark fantasy browser MMO built with React, Vite, Three.js, Node.js, TypeScript, SQLite and Docker. It has 36 game pages, more than 50 database tables, turn-based battles, a PvP arena, and real-time chat and notifications."),
        ("Does Carbon Stealth build FiveM resources?", "Yes. We build FiveM resources: anti-cheat systems with behavioral heuristics, mechanic tablet systems, scripts and racing resources. Multi-framework QBCore and ESX support."),
        ("What embedded and IoT systems does Carbon Stealth work with?", "Eurotherm EPC3004 oven controllers via Modbus RTU/TCP, WAGO PFC200 PLCs with CODESYS, elevator control boards with 102 I/O points and 14-state state machines, Arduino/ESP32 IoT devices."),
        ("What is the tech stack?", "React, Node.js, TypeScript, Python, Prisma ORM, PostgreSQL, Redis, Docker, Nginx, Three.js, WebGL, GSAP, Socket.IO. Infrastructure: VPS in the EU, Ubuntu 24.04, Let's Encrypt SSL."),
    ],
    "bg": [
        ("Какви услуги предлага Carbon Stealth VCC?", "Carbon Stealth предлага уеб разработка (React, Node.js, PostgreSQL), разработка на игри (FiveM, браузър MMO), вградени системи и IoT (PLC, Modbus, Eurotherm), DevOps (Docker, Nginx, VPS сървъри в ЕС), брандинг и технически консултации."),
        ("Ползвате ли изкуствен интелект? Къде отиват данните ми?", "Да. За поверителни данни ползваме Qwen 4 на наш сървър в Европейския съюз: не ги изпращаме на външен доставчик на AI. За най-сложните задачи ползваме Claude през Google Vertex AI в региона на ЕС; в разработката ползваме Claude Code, без вашите лични или поверителни данни. Преди да започнем, ви казваме кой път ползваме, и вие избирате. Работим с 37 специализирани AI агента, с киберсигурността на първо място. Claude е търговска марка на Anthropic, а Qwen — на Alibaba Cloud: не сме техни партньори."),
        ("Къде се намира Carbon Stealth?", "Седалище в Бобов дол, България (ЕИК: 208725180, адрес: ул. Самуил 3, 2670). Обслужваме клиенти дистанционно в цяла Европа и света."),
        ("Какво е Nexus Dominion?", "Средновековно dark fantasy браузър MMO, изградено с React, Vite, Three.js, Node.js, TypeScript, SQLite и Docker. Има 36 игрови страници, над 50 таблици в базата данни, походови битки, PvP арена, чат и известия в реално време."),
        ("Carbon Stealth разработва ли FiveM ресурси?", "Да. Разработваме FiveM ресурси: античийт системи с поведенчески евристики, таблет системи за механици, скриптове и състезателни ресурси. Поддръжка на QBCore и ESX."),
        ("С какви вградени и IoT системи работи Carbon Stealth?", "Контролери за пещи Eurotherm EPC3004 чрез Modbus RTU/TCP, PLC WAGO PFC200 с CODESYS, платки за управление на асансьори със 102 I/O точки и 14 състояния, IoT устройства Arduino/ESP32."),
        ("Какъв е технологичният стек?", "React, Node.js, TypeScript, Python, Prisma ORM, PostgreSQL, Redis, Docker, Nginx, Three.js, WebGL, GSAP, Socket.IO. Инфраструктура: VPS в ЕС, Ubuntu 24.04, Let's Encrypt SSL."),
    ],
}


def t(lang):
    i = LANGS.index(lang)
    return {k: x[i] for k, x in S.items()}

# статиите, към които началната праща (заглавието идва от самата статия)
GUIDES = ["quanto-costa-sito-web", "cos-e-un-erp", "seo-per-piccole-imprese", "woocommerce-vs-shopify"]
