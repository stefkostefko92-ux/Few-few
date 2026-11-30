/**
 * Typed UI dictionary for the marketing site (chrome, landing page, legal
 * pages, metadata). BG is the source of truth — its shape is the canonical
 * `Dict` type that EN and IT must satisfy in full (compile-time parity).
 *
 * Game- and FAQ-content strings are NOT here: they live as per-locale fields on
 * the structured content (src/content/*), so their JSON-LD / SEO shape stays
 * intact. This dictionary covers the surrounding chrome and page copy.
 *
 * BG keeps the „…“ typographic quotes per house style.
 */
import type { Locale } from "./locales";

export interface Dict {
  nav: {
    games: string;
    faq: string;
    about: string;
    play: string;
  };
  footer: {
    games: string;
    faq: string;
    about: string;
    terms: string;
    privacy: string;
    cookies: string;
    responsible: string;
    accessibility: string;
    disclaimer: string;
    credit: string;
  };
  langSwitcher: {
    label: string;
  };
  home: {
    eyebrow: string;
    lead: string;
    playNow: string;
    browseGames: string;
    /** Ред с факти под заглавието (без плочки с големи числа). */
    facts: string[];
    features: {
      heading: string;
      sub: string;
      items: { title: string; text: string }[];
    };
    steps: {
      heading: string;
      sub: string;
      items: { title: string; text: string }[];
    };
    games: { heading: string; sub: string; minutesShort: string; viewAll: string };
    faq: { heading: string; sub: string; allQuestions: string };
    final: {
      heading: string;
      trust: string[];
      cta: string;
    };
    breadcrumbHome: string;
    /** Рейвънхолд лендинг: чипове в героя, категории, витрина на масите, честна игра. */
    hero: { chips: string[]; shotAlts: [string, string, string]; badge: string };
    cats: { all: string; cards: string; board: string; cue: string; party: string };
    showcase: { eyebrow: string; heading: string; text: string; points: { title: string; text: string }[]; shotAlt: string };
    fair: { eyebrow: string; heading: string; text: string; points: string[] };
  };
  games: {
    breadcrumb: string;
    indexTitle: string;
    indexLead: string;
    playersShort: string;
    minutesShort: string;
    play: string;
    howToPlay: string;
    faqHeading: string;
    bettingNote: string;
    backToAll: string;
    metaTitleSuffix: string;
  };
  faqPage: {
    breadcrumb: string;
    heading: string;
    sub: string;
    cta: string;
    ctaLink: string;
  };
  about: {
    breadcrumb: string;
    heading: string;
    p1: string;
    p2: string;
    createdByPrefix: string;
  };
  legal: {
    /** Prefix before the date, e.g. "Последна актуализация:". */
    updatedLabel: string;
  };
  notFound: {
    heading: string;
    text: string;
    back: string;
  };
  og: {
    eyebrow: string;
    footer: string;
  };
  /** Names used in JSON-LD breadcrumbs and shared labels. */
  breadcrumbs: {
    home: string;
    games: string;
    faq: string;
    about: string;
    terms: string;
    privacy: string;
    cookies: string;
    responsible: string;
    accessibility: string;
  };
}

const bg: Dict = {
  nav: { games: "Игри", faq: "Въпроси", about: "За нас", play: "Играй сега" },
  footer: {
    games: "Игри",
    faq: "Въпроси",
    about: "За нас",
    terms: "Общи условия",
    privacy: "Поверителност",
    cookies: "Бисквитки",
    responsible: "Отговорна игра",
    accessibility: "Достъпност",
    disclaimer: "Социална игра за забавление. Само за 18+.",
    credit: "Created and Designed by Carbon Stealth VCC",
  },
  langSwitcher: { label: "Език" },
  home: {
    eyebrow: "Премиум клуб за игри",
    lead: "21 класически игри на карти, маса, кий спортове и настолни в реално време. Белот, Сантасе, Шах, Табла, билярд и снукър — срещу приятели и ботове, направо в браузъра.",
    playNow: "Играй сега",
    browseGames: "Разгледай игрите",
    facts: ["21 игри", "3 езика", "маси денонощно", "без изтегляне"],
    features: {
      heading: "Защо АСО",
      sub: "Класиката, която обичаш — с качеството, което заслужава.",
      items: [
        { title: "Правилата са пълни", text: "Белот с наддаване на пет карти и обяви, Сантасе до 66, снукър с фалове и свободна топка. Нищо не е опростено." },
        { title: "Сървърът води играта", text: "Всеки ход се проверява на сървъра и всеки играч получава само своите карти." },
        { title: "Ботове на три нива", text: "Няма свободен съперник? Сядаш веднага срещу бот — лесен, нормален или труден." },
        { title: "Класации и сезони", text: "Рейтинг за всяка игра, дневни мисии, сезони и постижения." },
      ],
    },
    steps: {
      heading: "Как се започва",
      sub: "Три стъпки до първата ти ръка.",
      items: [
        { title: "Влез за секунди", text: "С имейл, Google или Facebook — без дълги формуляри." },
        { title: "Избери игра", text: "21 заглавие, всяко с матчмейкинг по ниво." },
        { title: "Играй и се изкачвай", text: "Трупай нива, постижения и място в класацията." },
      ],
    },
    games: { heading: "Игрите", sub: "21 игри с пълните им правила. Избери маса и играй направо в браузъра.", minutesShort: "мин", viewAll: "Виж всички игри" },
    faq: { heading: "Често задавани въпроси", sub: "Бързи отговори, преди да седнеш на масата.", allQuestions: "Всички въпроси" },
    final: {
      heading: "Масата те чака.",
      trust: ["Без изтегляне", "Телефон, таблет или компютър", "Само за 18+"],
      cta: "Играй сега",
    },
    breadcrumbHome: "Начало",
    hero: {
      chips: ["Без изтегляне", "На всяко устройство", "Социална игра · 18+"],
      shotAlts: ["Магнат — 3D дъска със средновековен град", "Белот — маса в замъка", "Снукър — 3D маса с физика"],
      badge: "Живи маси",
    },
    cats: { all: "Всички", cards: "Карти", board: "Настолни", cue: "Билярд", party: "Бързи" },
    showcase: {
      eyebrow: "Изработено с внимание",
      heading: "Как изглеждат масите",
      text: "Всяка игра се играе в залата на замък под светлината на факли. Орехът, сукното, месингът и камъкът са истински материали, изпечени за сцената, не картинки.",
      points: [
        { title: "3D маси", text: "Шах, Табла, Дама, Не се сърди човече, билярд и Магнат в пълно 3D." },
        { title: "Пълни правила", text: "Белот с 5 + 3 карти и обяви, Сантасе до 66, снукър с фалове и свободна топка — без опростявания." },
        { title: "Навсякъде", text: "Телефон, таблет или компютър — направо в браузъра." },
      ],
      shotAlt: "Магнат — средновековният град расте с всяка построена къща",
    },
    fair: {
      eyebrow: "Честна игра",
      heading: "Сървърът е съдията",
      text: "Всеки ход се проверява по правилата на сървъра, а тестетата и заровете се генерират криптографски — клиентът не може да ги пипне.",
      points: ["Тестетата и заровете — криптографски случайни", "Всеки ход — проверен на сървъра", "Чуждите карти никога не стигат до браузъра ти"],
    },
  },
  games: {
    breadcrumb: "Игри",
    indexTitle: "Игри",
    indexLead: "Научи правилата на всяка игра, после играй безплатно в браузъра.",
    playersShort: "играчи",
    minutesShort: "мин",
    play: "Играй",
    howToPlay: "Как се играе",
    faqHeading: "Често задавани въпроси",
    bettingNote: "⚠️ Социална игра с виртуални чипове — не е хазарт за реални пари. Чиповете не се обменят и не се изплащат.",
    backToAll: "← Всички игри",
    metaTitleSuffix: "правила и онлайн игра",
  },
  faqPage: {
    breadcrumb: "Въпроси",
    heading: "Често задавани въпроси",
    sub: "Всичко за АСО на едно място.",
    cta: "Готов за игра?",
    ctaLink: "Влез и играй",
  },
  about: {
    breadcrumb: "За нас",
    heading: "За АСО",
    p1: "АСО е премиум браузърен портал за 21 класически игри на карти и маса в реално време. Играй срещу приятели и ботове, изкачвай класацията и отключвай козметика — всичко безплатно, направо в браузъра.",
    p2: "Никакъв „плати, за да печелиш“. Парите купуват облик, комфорт и чипове за вход на масите — не по-добри карти, ходове или рейтинг. Игрите със залог се играят само с виртуални чипове — социална игра, не хазарт за реални пари.",
    createdByPrefix: "Създадено от",
  },
  legal: { updatedLabel: "Последна актуализация:" },
  notFound: {
    heading: "404",
    text: "Страницата не е намерена.",
    back: "← Към началото",
  },
  og: {
    eyebrow: "Премиум клуб за игри",
    footer: "21 игри · 3 езика · направо в браузъра",
  },
  breadcrumbs: {
    home: "Начало",
    games: "Игри",
    faq: "Въпроси",
    about: "За нас",
    terms: "Общи условия",
    privacy: "Политика за поверителност",
    cookies: "Бисквитки",
    responsible: "Отговорна игра",
    accessibility: "Достъпност",
  },
};

const en: Dict = {
  nav: { games: "Games", faq: "FAQ", about: "About", play: "Play now" },
  footer: {
    games: "Games",
    faq: "FAQ",
    about: "About",
    terms: "Terms",
    privacy: "Privacy",
    cookies: "Cookies",
    responsible: "Responsible play",
    accessibility: "Accessibility",
    disclaimer: "A social game for fun. 18+ only.",
    credit: "Created and Designed by Carbon Stealth VCC",
  },
  langSwitcher: { label: "Language" },
  home: {
    eyebrow: "A premium games club",
    lead: "21 classic card, table, cue-sport and board games in real time. Belote, Santase, Chess, Backgammon, pool and snooker — against friends and bots, right in your browser.",
    playNow: "Play now",
    browseGames: "Browse the games",
    facts: ["21 games", "3 languages", "tables open around the clock", "no download"],
    features: {
      heading: "Why АСО",
      sub: "The classics you love — with the quality they deserve.",
      items: [
        { title: "Complete rules", text: "Belote bid on five cards with declarations, Santase to 66, snooker with fouls and free ball. Nothing is simplified." },
        { title: "The server runs the game", text: "Every move is checked on the server, and each player receives only their own cards." },
        { title: "Bots at three levels", text: "No opponent free? Sit down against a bot right away — easy, normal or hard." },
        { title: "Rankings and seasons", text: "A rating for every game, daily missions, seasons and achievements." },
      ],
    },
    steps: {
      heading: "How to get started",
      sub: "Three steps to your first hand.",
      items: [
        { title: "Sign in seconds", text: "With email, Google or Facebook — no long forms." },
        { title: "Pick a game", text: "21 titles, each with skill-based matchmaking." },
        { title: "Play and climb", text: "Earn levels, achievements and a place on the leaderboard." },
      ],
    },
    games: { heading: "The games", sub: "21 games with their full rules. Pick a table and play right in your browser.", minutesShort: "min", viewAll: "See all games" },
    faq: { heading: "Frequently asked questions", sub: "Quick answers before you take a seat.", allQuestions: "All questions" },
    final: {
      heading: "The table is waiting.",
      trust: ["No download", "Phone, tablet or computer", "18+ only"],
      cta: "Play now",
    },
    breadcrumbHome: "Home",
    hero: {
      chips: ["No download", "On any device", "Social play · 18+"],
      shotAlts: ["Magnat — 3D board with a medieval town", "Belote — a table in the castle hall", "Snooker — 3D table with real physics"],
      badge: "Live tables",
    },
    cats: { all: "All", cards: "Cards", board: "Board", cue: "Cue sports", party: "Quick" },
    showcase: {
      eyebrow: "Crafted with care",
      heading: "What the tables look like",
      text: "Every game is played in a torch-lit castle hall. The walnut, felt, brass and stone are real baked materials, not flat pictures.",
      points: [
        { title: "3D tables", text: "Chess, Backgammon, Draughts, Ludo, pool and Magnat in full 3D." },
        { title: "Full rules", text: "Belote dealt 5 + 3 with declarations, Santase to 66, snooker with fouls and free ball — nothing simplified." },
        { title: "Anywhere", text: "Phone, tablet or computer — right in your browser." },
      ],
      shotAlt: "Magnat — the medieval town grows with every house you build",
    },
    fair: {
      eyebrow: "Fair play",
      heading: "The server is the referee",
      text: "Every move is checked against the rules on the server, and decks and dice are generated cryptographically — the client can't touch them.",
      points: ["Cryptographically random decks and dice", "Every move validated on the server", "Other players' cards never reach your browser"],
    },
  },
  games: {
    breadcrumb: "Games",
    indexTitle: "Games",
    indexLead: "Learn the rules of each game, then play free in your browser.",
    playersShort: "players",
    minutesShort: "min",
    play: "Play",
    howToPlay: "How to play",
    faqHeading: "Frequently asked questions",
    bettingNote: "⚠️ A social game with virtual chips — not real-money gambling. Chips cannot be exchanged or cashed out.",
    backToAll: "← All games",
    metaTitleSuffix: "rules and online play",
  },
  faqPage: {
    breadcrumb: "FAQ",
    heading: "Frequently asked questions",
    sub: "Everything about АСО in one place.",
    cta: "Ready to play?",
    ctaLink: "Sign in and play",
  },
  about: {
    breadcrumb: "About",
    heading: "About АСО",
    p1: "АСО is a premium browser portal for 21 classic card and table games in real time. Play against friends and bots, climb the leaderboard and unlock cosmetics — all free, right in your browser.",
    p2: "No “pay to win” whatsoever. Money buys appearance, comfort and chips to enter tables — never better cards, moves or rating. Wager games are played with virtual chips alone — a social game, not real-money gambling.",
    createdByPrefix: "Created by",
  },
  legal: { updatedLabel: "Last updated:" },
  notFound: {
    heading: "404",
    text: "Page not found.",
    back: "← Back home",
  },
  og: {
    eyebrow: "A premium games club",
    footer: "21 games · 3 languages · right in your browser",
  },
  breadcrumbs: {
    home: "Home",
    games: "Games",
    faq: "FAQ",
    about: "About",
    terms: "Terms",
    privacy: "Privacy Policy",
    cookies: "Cookies",
    responsible: "Responsible play",
    accessibility: "Accessibility",
  },
};

const it: Dict = {
  nav: { games: "Giochi", faq: "FAQ", about: "Chi siamo", play: "Gioca ora" },
  footer: {
    games: "Giochi",
    faq: "FAQ",
    about: "Chi siamo",
    terms: "Termini",
    privacy: "Privacy",
    cookies: "Cookie",
    responsible: "Gioco responsabile",
    accessibility: "Accessibilità",
    disclaimer: "Gioco sociale per divertimento. Solo 18+.",
    credit: "Created and Designed by Carbon Stealth VCC",
  },
  langSwitcher: { label: "Lingua" },
  home: {
    eyebrow: "Un club di giochi premium",
    lead: "21 giochi classici di carte, da tavolo, sport di stecca e da tavoliere in tempo reale. Belote, Santase, Scacchi, Backgammon, biliardo e snooker — contro amici e bot, direttamente nel browser.",
    playNow: "Gioca ora",
    browseGames: "Esplora i giochi",
    facts: ["21 giochi", "3 lingue", "tavoli aperti giorno e notte", "senza download"],
    features: {
      heading: "Perché АСО",
      sub: "I classici che ami — con la qualità che meritano.",
      items: [
        { title: "Regole complete", text: "Belote con asta su cinque carte e dichiarazioni, Santase a 66, snooker con falli e palla libera. Niente è semplificato." },
        { title: "Il server guida il gioco", text: "Ogni mossa è verificata sul server e ogni giocatore riceve solo le proprie carte." },
        { title: "Bot a tre livelli", text: "Nessun avversario libero? Siediti subito contro un bot — facile, normale o difficile." },
        { title: "Classifiche e stagioni", text: "Un punteggio per ogni gioco, missioni giornaliere, stagioni e obiettivi." },
      ],
    },
    steps: {
      heading: "Come si inizia",
      sub: "Tre passi fino alla tua prima mano.",
      items: [
        { title: "Entra in pochi secondi", text: "Con email, Google o Facebook — senza moduli lunghi." },
        { title: "Scegli un gioco", text: "21 titoli, ciascuno con matchmaking per livello." },
        { title: "Gioca e scala la classifica", text: "Ottieni livelli, obiettivi e un posto in classifica." },
      ],
    },
    games: { heading: "I giochi", sub: "21 giochi con le regole complete. Scegli un tavolo e gioca direttamente nel browser.", minutesShort: "min", viewAll: "Vedi tutti i giochi" },
    faq: { heading: "Domande frequenti", sub: "Risposte rapide prima di sederti al tavolo.", allQuestions: "Tutte le domande" },
    final: {
      heading: "Il tavolo ti aspetta.",
      trust: ["Senza download", "Telefono, tablet o computer", "Solo 18+"],
      cta: "Gioca ora",
    },
    breadcrumbHome: "Home",
    hero: {
      chips: ["Senza download", "Su ogni dispositivo", "Gioco sociale · 18+"],
      shotAlts: ["Magnat — tabellone 3D con una città medievale", "Belote — un tavolo nella sala del castello", "Snooker — tavolo 3D con fisica reale"],
      badge: "Tavoli dal vivo",
    },
    cats: { all: "Tutti", cards: "Carte", board: "Da tavolo", cue: "Biliardo", party: "Veloci" },
    showcase: {
      eyebrow: "Fatto con cura",
      heading: "Come sono i tavoli",
      text: "Ogni gioco si gioca nella sala di un castello illuminata dalle torce. Noce, panno, ottone e pietra sono materiali reali preparati per la scena, non immagini piatte.",
      points: [
        { title: "Tavoli 3D", text: "Scacchi, Backgammon, Dama, Ludo, biliardo e Magnat in pieno 3D." },
        { title: "Regole complete", text: "Belote con 5 + 3 carte e dichiarazioni, Santase a 66, snooker con falli e palla libera — senza semplificazioni." },
        { title: "Ovunque", text: "Telefono, tablet o computer — direttamente nel browser." },
      ],
      shotAlt: "Magnat — la città medievale cresce con ogni casa costruita",
    },
    fair: {
      eyebrow: "Gioco leale",
      heading: "Il server è l'arbitro",
      text: "Ogni mossa è verificata dal server secondo le regole, e mazzi e dadi sono generati in modo crittografico — il client non può toccarli.",
      points: ["Mazzi e dadi casuali in modo crittografico", "Ogni mossa verificata sul server", "Le carte degli altri non arrivano mai al tuo browser"],
    },
  },
  games: {
    breadcrumb: "Giochi",
    indexTitle: "Giochi",
    indexLead: "Impara le regole di ogni gioco, poi gioca gratis nel browser.",
    playersShort: "giocatori",
    minutesShort: "min",
    play: "Gioca a",
    howToPlay: "Come si gioca a",
    faqHeading: "Domande frequenti",
    bettingNote: "⚠️ Gioco sociale con fiches virtuali — non è gioco d'azzardo con denaro reale. Le fiches non si scambiano né si incassano.",
    backToAll: "← Tutti i giochi",
    metaTitleSuffix: "regole e gioco online",
  },
  faqPage: {
    breadcrumb: "FAQ",
    heading: "Domande frequenti",
    sub: "Tutto su АСО in un unico posto.",
    cta: "Pronto a giocare?",
    ctaLink: "Entra e gioca",
  },
  about: {
    breadcrumb: "Chi siamo",
    heading: "Chi è АСО",
    p1: "АСО è un portale browser premium per 21 giochi classici di carte e da tavolo in tempo reale. Gioca contro amici e bot, scala la classifica e sblocca elementi estetici — tutto gratis, direttamente nel browser.",
    p2: "Nessun “paga per vincere”. Il denaro acquista estetica, comodità e gettoni per entrare ai tavoli — mai carte, mosse o punteggio migliori. I giochi con puntate si giocano esclusivamente con gettoni virtuali — un gioco sociale, non gioco d'azzardo con denaro reale.",
    createdByPrefix: "Creato da",
  },
  legal: { updatedLabel: "Ultimo aggiornamento:" },
  notFound: {
    heading: "404",
    text: "Pagina non trovata.",
    back: "← Torna alla home",
  },
  og: {
    eyebrow: "Un club di giochi premium",
    footer: "21 giochi · 3 lingue · direttamente nel browser",
  },
  breadcrumbs: {
    home: "Home",
    games: "Giochi",
    faq: "FAQ",
    about: "Chi siamo",
    terms: "Termini",
    privacy: "Informativa sulla privacy",
    cookies: "Cookie",
    responsible: "Gioco responsabile",
    accessibility: "Accessibilità",
  },
};

export const DICTIONARIES: Record<Locale, Dict> = { bg, en, it };

export function getDict(locale: Locale): Dict {
  return DICTIONARIES[locale] ?? bg;
}
