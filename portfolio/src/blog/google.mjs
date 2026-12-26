// blog/google.mjs — „Защо сайтът ми не излиза в Google“ (BG е източникът, EN/IT са преводи).
// Всеки факт е от изброените страници на Google, прочетени на 2026-12-26.
export default {
  id: "zashto-saitat-ne-izliza-v-google", date: "2026-12-26", updated: "2026-12-26", cover: "/img/previews/bg/restorant.webp",
  slug: { bg: "zashto-saitat-mi-ne-izliza-v-google", en: "why-is-my-website-not-showing-up-on-google", it: "perche-il-mio-sito-non-appare-su-google" },
  keywords: { bg: ["защо сайтът ми не излиза в Google", "сайтът не се индексира", "Google Search Console", "site: проверка", "Google Business Profile"], en: ["why is my website not showing up on Google", "website not indexed", "Google Search Console", "site: search", "Google Business Profile"], it: ["perché il mio sito non appare su Google", "sito non indicizzato", "Google Search Console", "ricerca site:", "Google Business Profile"] },
  sources: [
    { name: "Google Search Console Help — Why is my page missing from Google Search?", url: "https://support.google.com/webmasters/answer/7474347" },
    { name: "Google Search Central — SEO Starter Guide", url: "https://developers.google.com/search/docs/fundamentals/seo-starter-guide" },
    { name: "Google Business Profile Help — Tips to improve your local ranking", url: "https://support.google.com/business/answer/7091" },
  ],
  t: {
    bg: {
      title: "Защо сайтът ми не излиза в Google? Проверка в пет стъпки",
      metaTitle: "Защо сайтът ми не излиза в Google? | Carbon Stealth", metaDesc: "Проверете със site:, вижте какво казва Search Console и махнете блокировките. Пет стъпки по документацията на Google и колко време е нормално да чакате.",
      desc: "Проверете със site:, вижте какво казва Search Console, махнете блокировките и попълнете бизнес профила. Пет стъпки по документацията на Google.",
      lede: "Кратък отговор: или Google още не е обходил сайта, или нещо му пречи, или сайтът е в индекса, но стои назад в резултатите. Това са три различни проблема. Първо разберете кой е вашият, иначе плащате за грешната поправка.",
      sections: [
        { h: "Как да проверя дали сайтът ми е в Google?", p: ["Напишете в Google site: и домейна си без интервал, например site:example.com. Ако излязат страници, сайтът е в индекса и въпросът е на кое място стои. Ако не излезе нищо, проверете и конкретна страница по същия начин.", "Google препоръчва преди проверката да изключите SafeSearch, защото филтърът може да крие резултати."] },
        { h: "Колко време е нормално да чакам нов сайт?", p: ["Според Google обикновено минават от ден-два до няколко седмици. След подадена карта на сайта или заявка за индексиране изчакайте поне седмица, преди да приемете, че има проблем.", "Промените по вече индексиран сайт също не се виждат веднага: някои се отразяват за часове, други за месеци. Google съветва да изчакате няколко седмици, преди да прецените има ли ефект."] },
        { h: "Какво най-често пречи на Google да покаже страницата?", p: ["Блокировка, оставена по погрешка: файлът robots.txt, маркер noindex или парола. Често остава от времето, когато сайтът е бил в разработка. Инструментът за проверка на URL в Search Console показва дали страницата е в индекса и ако не е, коя е причината.", "Другите чести причини са преместване на нов адрес без пренасочване 301, страници, до които не води нито една връзка, и съдържание, което Google смята за дубликат на друга страница."] },
        { h: "В индекса съм, но ме няма на първа страница. Защо?", p: ["Защото индексирането и класирането са различни неща. Google показва страницата, която отговаря най-добре на търсенето. Ако продавате пет услуги и всичките са в един абзац на началната, няма страница, която да отговори на въпроса за никоя от тях.", "Помага отделна страница за всяка услуга, със заглавие, каквото клиентът би написал, и с отговор още в първите изречения. Никой не може да ви гарантира първо място, а ако някой го обещава, това е причина да се откажете."] },
        { h: "Как да излизам в картите за моя град?", p: ["С попълнен и потвърден бизнес профил в Google. Местните резултати се подреждат по съответствие с търсенето, разстояние и известност. Google пише изрично, че по-добро място там не може да се поиска или да се купи.", "Попълнете точен адрес, работно време, категория и снимки и отговаряйте на отзивите. Името, адресът и телефонът трябва да са едни и същи в профила и на сайта."] },
      ],
    },
    en: {
      title: "Why is my website not showing up on Google? A five-step check",
      metaTitle: "Why is my site not on Google? | Carbon Stealth", metaDesc: "Check with site:, read what Search Console says and remove what blocks you. Five steps based on Google's own documentation, and how long waiting is normal.",
      desc: "Check with site:, read what Search Console says, remove what blocks you and complete your business profile. Five steps based on Google's documentation.",
      lede: "Short answer: either Google has not crawled the site yet, or something blocks it, or the site is indexed but ranks far down. These are three different problems. Find out which one is yours first, or you will pay for the wrong fix.",
      sections: [
        { h: "How do I check whether my site is on Google?", p: ["Type site: followed by your domain with no space, for example site:example.com. If pages appear, the site is indexed and the question is where it ranks. If nothing appears, check a specific page the same way.", "Google recommends turning off SafeSearch before the check, because the filter may hide results."] },
        { h: "How long is it normal to wait for a new site?", p: ["According to Google, typically from a day or two to a few weeks. After submitting a sitemap or an indexing request, allow at least a week before assuming there is a problem.", "Changes to an indexed site are not instant either: some take hours, others several months. Google suggests waiting a few weeks before judging whether they had an effect."] },
        { h: "What most often stops Google from showing a page?", p: ["A block left in place by mistake: the robots.txt file, a noindex tag or a password. It often dates from when the site was under construction. The URL Inspection tool in Search Console tells you whether the page is indexed and, if not, why.", "Other common causes are moving to a new address without 301 redirects, pages no link leads to, and content Google treats as a duplicate of another page."] },
        { h: "I am indexed but not on the first page. Why?", p: ["Because indexing and ranking are different things. Google shows the page that best answers the search. If you sell five services and all of them sit in one paragraph on the home page, no page answers the question about any of them.", "What helps is a separate page for each service, with a title the customer would type and an answer in the first sentences. Nobody can guarantee first place, and anyone who promises it has given you a reason to walk away."] },
        { h: "How do I appear on the map in my town?", p: ["With a complete, verified Google Business Profile. Local results are based on relevance, distance and prominence. Google states explicitly that a better local position cannot be requested or bought.", "Fill in the exact address, opening hours, category and photos, and reply to reviews. Name, address and phone number should be identical in the profile and on the website."] },
      ],
    },
    it: {
      title: "Perché il mio sito non appare su Google? Verifica in cinque passi",
      metaTitle: "Perché il mio sito non è su Google? | Carbon Stealth", metaDesc: "Verifica con site:, leggi cosa dice Search Console e togli i blocchi. Cinque passi dalla documentazione di Google e quanto tempo è normale aspettare.",
      desc: "Verifica con site:, leggi cosa dice Search Console, togli i blocchi e completa il profilo dell'attività. Cinque passi dalla documentazione di Google.",
      lede: "Risposta breve: o Google non ha ancora scansionato il sito, o qualcosa lo blocca, o il sito è nell'indice ma compare molto in basso. Sono tre problemi diversi. Prima capisci qual è il tuo, altrimenti paghi la correzione sbagliata.",
      sections: [
        { h: "Come verifico se il mio sito è su Google?", p: ["Scrivi su Google site: seguito dal tuo dominio, senza spazio, per esempio site:example.com. Se compaiono pagine, il sito è nell'indice e la domanda è in che posizione si trova. Se non compare nulla, verifica allo stesso modo una pagina precisa.", "Google consiglia di disattivare SafeSearch prima della verifica, perché il filtro può nascondere risultati."] },
        { h: "Quanto è normale aspettare per un sito nuovo?", p: ["Secondo Google di solito da uno o due giorni a qualche settimana. Dopo aver inviato una sitemap o una richiesta di indicizzazione, aspetta almeno una settimana prima di pensare a un problema.", "Anche le modifiche a un sito già indicizzato non si vedono subito: alcune richiedono ore, altre diversi mesi. Google suggerisce di aspettare qualche settimana prima di valutarne l'effetto."] },
        { h: "Cosa impedisce più spesso a Google di mostrare una pagina?", p: ["Un blocco lasciato per errore: il file robots.txt, un tag noindex o una password. Spesso risale a quando il sito era in costruzione. Lo strumento Controllo URL di Search Console dice se la pagina è nell'indice e, se non c'è, perché.", "Altre cause frequenti sono il passaggio a un nuovo indirizzo senza reindirizzamenti 301, le pagine a cui non porta nessun link e i contenuti che Google considera duplicati di un'altra pagina."] },
        { h: "Sono nell'indice ma non in prima pagina. Perché?", p: ["Perché indicizzazione e posizionamento sono due cose diverse. Google mostra la pagina che risponde meglio alla ricerca. Se vendi cinque servizi e sono tutti in un paragrafo della home, nessuna pagina risponde alla domanda su uno di essi.", "Aiuta una pagina separata per ogni servizio, con un titolo che il cliente scriverebbe e la risposta nelle prime frasi. Nessuno può garantire il primo posto, e chi lo promette ti ha dato un buon motivo per rinunciare."] },
        { h: "Come compaio sulla mappa nella mia città?", p: ["Con un profilo dell'attività su Google completo e verificato. I risultati locali si basano su pertinenza, distanza ed evidenza. Google scrive esplicitamente che una posizione locale migliore non si può richiedere né comprare.", "Inserisci indirizzo esatto, orari, categoria e foto e rispondi alle recensioni. Nome, indirizzo e telefono devono essere identici nel profilo e sul sito."] },
      ],
    },
  },
};
