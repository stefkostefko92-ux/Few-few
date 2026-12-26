import { ERROR_LOG_DAYS } from '../../contract/retention.js';
import { SUPPLIER } from '../../contract/supplier.js';
import type { LandingLang } from '../content.js';
import { SUPPLIER_ADDRESS } from './common.js';
import type { LegalText } from './types.js';

/**
 * Поверителност и бисквитки на сайта и услугата (SPEC инв. 88). Само фактите от кода: nginx без дневник на
 * посещенията, IP само в паметта (лимитът на опитите в приложението — 15 мин.; таблицата на nginx — без срок, само
 * в паметта; единственото изключение е дневникът на грешките само `crit`), една техническа бисквитка след вход, без
 * статистика и без външни ресурси; запитванията без договор — 12 месеца след последния контакт на лицето; без DPO. Не е правен съвет — преглед от Правния Разбирач и от човек преди пускане.
 */
const P = SUPPLIER.privacyEmail;

export const PRIVACY: Record<LandingLang, LegalText> = {
  it: {
    title: 'Privacy e cookie — Rotta',
    description:
      'Chi tratta i dati sul sito e nel servizio Rotta, perché e per quanto: un solo cookie tecnico dopo l’accesso, nessuna statistica, server nell’Unione europea.',
    keywords: [
      'informativa privacy Rotta',
      'cookie tecnici',
      'GDPR software trasporti',
      'protezione dati autisti',
      'trattamento dati personali',
      'Carbon Stealth',
    ],
    h1: 'Privacy e cookie',
    intro:
      'Questa informativa spiega quali dati trattiamo quando visiti questo sito, quando ci scrivi e quando la tua azienda usa Rotta (art. 13 GDPR).',
    sections: [
      {
        h2: 'Chi è il titolare del trattamento?',
        paras: [
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.it}, EIK ${SUPPLIER.eik}. Non abbiamo designato un responsabile della protezione dei dati (DPO): per ogni domanda sulla privacy scrivi a ${P}.`,
        ],
      },
      {
        h2: 'Quali dati raccogliamo quando visiti il sito?',
        paras: [
          'Quasi nessuno. Le pagine pubbliche non usano cookie, strumenti di statistica o pubblicità, né servizi esterni: caratteri, immagini e script arrivano dal nostro server. Il server web non tiene un registro delle visite.',
          `Per proteggere il servizio dalle richieste ripetute, l’indirizzo IP di chi visita il sito o usa il servizio è tenuto solo nella memoria del server: l’applicazione lo dimentica 15 minuti dopo l’ultimo tentativo; il server web lo tiene in una tabella che viene sovrascritta dalle nuove richieste e svuotata al riavvio. L’unica eccezione è il registro degli errori del server, che annota solo gli errori critici: se uno riguarda una richiesta, può contenere l’indirizzo IP e l’indirizzo della pagina richiesta, che si cancellano automaticamente entro ${ERROR_LOG_DAYS} giorni. Base giuridica: legittimo interesse alla sicurezza del servizio (art. 6, par. 1, lett. f GDPR).`,
        ],
      },
      {
        h2: 'Quali cookie usa Rotta?',
        paras: [
          'Uno solo, tecnico: rotta_session. Nasce solo quando un utente dell’ufficio accede all’area riservata e serve a mantenerlo collegato. È httpOnly (gli script non lo leggono), Secure, SameSite=Strict e scade dopo 12 ore o all’uscita.',
          'Essendo strettamente necessario, non richiede consenso e per questo il sito non mostra un banner. Lingua e tema dell’area riservata sono salvati nel profilo sul server, non nel browser.',
        ],
      },
      {
        h2: 'Cosa succede se ci scrivi o ci chiami?',
        paras: [
          'Usiamo il tuo nome, l’email o il telefono e il contenuto del messaggio solo per risponderti e, se lo chiedi, per preparare una prova o un’offerta per la tua azienda. Base giuridica: il nostro legittimo interesse a rispondere alle richieste delle aziende (art. 6, par. 1, lett. f GDPR); se scrivi come imprenditore individuale, le misure precontrattuali che chiedi (lett. b). Se non nasce un contratto, li cancelliamo 12 mesi dopo il tuo ultimo contatto con noi; se nasce, vale quanto indicato nelle condizioni. Fornirli non è obbligatorio, ma senza non possiamo risponderti.',
        ],
      },
      {
        h2: 'Quali dati trattiamo per le aziende abbonate?',
        paras: [
          'Per i dati dell’azienda e delle persone di contatto (titolare dell’account, legale rappresentante) siamo titolari del trattamento: li usiamo per il contratto, la fatturazione e gli obblighi fiscali. I pagamenti passano da Revolut Bank UAB; i dati della carta non arrivano ai nostri sistemi. Dettagli e tempi di conservazione: art. 9.2 delle condizioni.',
        ],
        links: [{ id: 'terms', label: 'Condizioni di abbonamento' }],
      },
      {
        h2: 'Chi decide sui dati di autisti e clienti inseriti in Rotta?',
        paras: [
          'L’azienda che usa Rotta: è lei il titolare dei dati che inserisce (autisti, posizioni durante il viaggio, clienti, destinatari, firme, foto e, con «Commesse da documenti», gli ordini caricati). Noi li trattiamo per suo conto come responsabile (art. 28 GDPR), secondo l’accordo pubblicato qui sotto. L’autista legge nell’app, prima del viaggio, quando si registra la sua posizione, per quanto tempo e chi la vede.',
        ],
        links: [{ id: 'dpa', label: 'Accordo art. 28 GDPR' }],
      },
      {
        h2: 'A chi arrivano i dati?',
        paras: [
          'Solo a chi serve a far funzionare il servizio: i fornitori sono vincolati da contratto; Revolut Bank UAB tratta i dati dei pagamenti come titolare autonomo. Non vendiamo dati, non facciamo profilazione né decisioni automatizzate.',
        ],
        items: [
          'netcup GmbH (Germania): server, database e backup.',
          'Sendinblue SAS — Brevo (Francia): invio delle email del servizio.',
          'Register S.p.A. — Register.it (Italia): la casella email che riceve i messaggi che ci invii.',
          'OpenCage GmbH (Germania): conversione degli indirizzi delle fermate in coordinate, solo l’indirizzo.',
          'Revolut Bank UAB (Lituania): pagamento degli abbonamenti.',
          'Google Cloud EMEA Limited (Irlanda) — Vertex AI: solo se un’azienda abbonata attiva «Commesse da documenti», riceve l’ordine caricato (PDF o testo di un’email) e restituisce la bozza della commessa, nella multi-regione UE; Google non usa i dati per addestrare i modelli; gli eventuali trasferimenti verso i suoi sub-responsabili fuori dallo Spazio economico europeo si basano sul Data Privacy Framework UE-USA (art. 45 GDPR) per gli Stati Uniti e sulle clausole contrattuali tipo (art. 46 GDPR) per gli altri paesi.',
          'Consulenti contabili e fiscali del fornitore (Bulgaria) e, quando la legge lo impone, le autorità fiscali: solo per i dati delle aziende abbonate.',
          'Google — Firebase Cloud Messaging: solo se le notifiche push sono attive, riceve il token dell’app e un segnale senza contenuto. È l’unico trasferimento fuori dallo Spazio economico europeo che decidiamo noi, basato sul Data Privacy Framework UE-USA (art. 45 GDPR); per i sub-responsabili di Google Cloud vale quanto indicato sopra; i sistemi che un’azienda abbonata collega a Rotta con la funzione «API e webhook» li sceglie l’azienda, che ne risponde come titolare, comprese le garanzie per il trasferimento.',
        ],
      },
      {
        h2: 'Quali sono i tuoi diritti?',
        paras: [
          `Puoi chiedere accesso, rettifica, cancellazione, limitazione e portabilità dei dati e opporti al trattamento basato sul legittimo interesse (artt. 15–22 GDPR), scrivendo a ${P}. Se i dati sono stati inseriti da un’azienda che usa Rotta, inoltriamo la richiesta all’azienda, che decide. Puoi presentare reclamo al Garante per la protezione dei dati personali o alla Commissione bulgara per la protezione dei dati personali.`,
        ],
      },
      {
        h2: 'Come proteggiamo i dati?',
        paras: [
          'Connessione HTTPS con HSTS, server nell’Unione europea, file caricati e backup cifrati, accesso con password e verifica in due passaggi per i ruoli che amministrano, registro di audit che non si può modificare. Le misure complete sono all’art. 12 dell’accordo art. 28.',
        ],
      },
    ],
  },
  en: {
    title: 'Privacy and cookies — Rotta',
    description:
      'Who processes data on the Rotta website and service, why and for how long: one technical cookie after sign-in, no analytics, servers in the EU.',
    keywords: [
      'Rotta privacy notice',
      'technical cookies',
      'GDPR transport software',
      'driver data protection',
      'personal data processing',
      'Carbon Stealth',
    ],
    h1: 'Privacy and cookies',
    intro:
      'This notice explains what data we process when you visit this website, when you write to us and when your company uses Rotta (art. 13 GDPR).',
    sections: [
      {
        h2: 'Who is the controller?',
        paras: [
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.en}, EIK ${SUPPLIER.eik}. We have not appointed a data protection officer (DPO): for any privacy question, write to ${P}.`,
        ],
      },
      {
        h2: 'What data do we collect when you visit the website?',
        paras: [
          'Almost none. The public pages use no cookies, no analytics or advertising tools and no external services: fonts, images and scripts come from our own server. The web server keeps no log of visits.',
          `To protect the service from repeated requests, the IP address of anyone who visits the website or uses the service is kept only in the server’s memory: the application forgets it 15 minutes after the last attempt; the web server keeps it in a table that is overwritten by new requests and cleared on restart. The only exception is the server error log, which records only critical errors: if one concerns a request, it may contain the IP address and the address of the requested page, which are deleted automatically within ${ERROR_LOG_DAYS} days. Legal basis: legitimate interest in the security of the service (art. 6(1)(f) GDPR).`,
        ],
      },
      {
        h2: 'Which cookies does Rotta use?',
        paras: [
          'Only one, a technical cookie: rotta_session. It is set only when an office user signs in to the private area, to keep them signed in. It is httpOnly (scripts cannot read it), Secure, SameSite=Strict, and expires after 12 hours or at sign-out.',
          'Because it is strictly necessary, it needs no consent, which is why the website shows no banner. Language and theme of the private area are saved in the profile on the server, not in the browser.',
        ],
      },
      {
        h2: 'What happens if you write to us or call us?',
        paras: [
          'We use your name, email or phone and the content of your message only to answer you and, if you ask, to prepare a trial or an offer for your company. Legal basis: our legitimate interest in answering business enquiries (art. 6(1)(f) GDPR); if you write as a sole trader, the pre-contractual steps you request (point (b)). If no contract follows, we delete them 12 months after your last contact with us; if one does, the terms apply. Providing them is not mandatory, but without them we cannot answer.',
        ],
      },
      {
        h2: 'What data do we process for subscribing companies?',
        paras: [
          'For data about the company and its contact persons (account holder, legal representative) we are the controller: we use it for the contract, invoicing and tax obligations. Payments go through Revolut Bank UAB; card details never reach our systems. Details and retention periods: art. 9.2 of the terms.',
        ],
        links: [{ id: 'terms', label: 'Subscription terms' }],
      },
      {
        h2: 'Who decides about the driver and customer data entered in Rotta?',
        paras: [
          'The company that uses Rotta: it is the controller of the data it enters (drivers, positions during trips, customers, consignees, signatures, photos and, with “Commesse da documenti”, the uploaded orders). We process it on the company’s behalf as processor (art. 28 GDPR), under the agreement published below. Before each trip, the driver reads in the app when their location is recorded, for how long and who sees it.',
        ],
        links: [{ id: 'dpa', label: 'Art. 28 GDPR agreement' }],
      },
      {
        h2: 'Who receives the data?',
        paras: [
          'Only those needed to run the service: the providers are bound by contract; Revolut Bank UAB processes payment data as an independent controller. We do not sell data and do no profiling or automated decision-making.',
        ],
        items: [
          'netcup GmbH (Germany): servers, database and backups.',
          'Sendinblue SAS — Brevo (France): sending the service’s emails.',
          'Register S.p.A. — Register.it (Italy): the mailbox that receives the messages you send us.',
          'OpenCage GmbH (Germany): converting stop addresses into coordinates, the address only.',
          'Revolut Bank UAB (Lithuania): subscription payments.',
          'Google Cloud EMEA Limited (Ireland) — Vertex AI: only if a subscribing company turns on “Commesse da documenti”, it receives the uploaded order (a PDF or the text of an email) and returns the draft order, in the EU multi-region; Google does not use the data to train models; any transfers to its sub-processors outside the European Economic Area are based on the EU-US Data Privacy Framework (art. 45 GDPR) for the United States and on standard contractual clauses (art. 46 GDPR) for other countries.',
          'The provider’s accounting and tax advisers (Bulgaria) and, where the law requires, the tax authorities: only for data about subscribing companies.',
          'Google — Firebase Cloud Messaging: only if push notifications are on, it receives the app token and a signal with no content. This is the only transfer outside the European Economic Area that we decide, based on the EU-US Data Privacy Framework (art. 45 GDPR); for the Google Cloud sub-processors, what is stated above applies; the systems a subscribing company connects to Rotta with the “API e webhook” function are chosen by that company, which is responsible for them as controller, including the safeguards for the transfer.',
        ],
      },
      {
        h2: 'What are your rights?',
        paras: [
          `You can ask for access, rectification, erasure, restriction and portability of your data and object to processing based on legitimate interest (arts. 15–22 GDPR) by writing to ${P}. If the data was entered by a company that uses Rotta, we forward the request to that company, which decides. You can lodge a complaint with the Italian Data Protection Authority (Garante per la protezione dei dati personali) or the Bulgarian Commission for Personal Data Protection.`,
        ],
      },
      {
        h2: 'How do we protect the data?',
        paras: [
          'HTTPS with HSTS, servers in the European Union, encrypted uploaded files and backups, sign-in with password and two-step verification for administrative roles, and an audit log that cannot be changed. The full measures are in art. 12 of the Art. 28 agreement.',
        ],
      },
    ],
  },
  bg: {
    title: 'Поверителност и бисквитки — Rotta',
    description:
      'Кой обработва данни на сайта и в услугата Rotta, защо и колко дълго: една техническа бисквитка след вход, без статистика, сървъри в Европейския съюз.',
    keywords: [
      'политика за поверителност Rotta',
      'технически бисквитки',
      'GDPR софтуер за превози',
      'защита на данните на шофьорите',
      'обработване на лични данни',
      'Carbon Stealth',
    ],
    h1: 'Поверителност и бисквитки',
    intro:
      'Тази информация обяснява какви данни обработваме, когато посещаваш сайта, когато ни пишеш и когато фирмата ти ползва Rotta (чл. 13 GDPR).',
    sections: [
      {
        h2: 'Кой е администраторът?',
        paras: [
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.bg}, ЕИК ${SUPPLIER.eik}. Не сме определили длъжностно лице по защита на данните (DPO): за всеки въпрос за поверителността пиши на ${P}.`,
        ],
      },
      {
        h2: 'Какви данни събираме, когато посещаваш сайта?',
        paras: [
          'Почти никакви. Публичните страници не ползват бисквитки, инструменти за статистика или реклама, нито външни услуги: шрифтовете, снимките и скриптовете идват от нашия сървър. Уеб сървърът не води дневник на посещенията.',
          `За да пазим услугата от повторни заявки, IP адресът на всеки, който посещава сайта или ползва услугата, се пази само в паметта на сървъра: приложението го забравя 15 минути след последния опит; уеб сървърът го държи в таблица, която се презаписва от новите заявки и се изчиства при рестарт. Единственото изключение е дневникът на грешките на сървъра, който записва само критичните грешки: ако някоя засяга заявка, може да съдържа IP адреса и адреса на поисканата страница, които се изтриват автоматично в рамките на ${ERROR_LOG_DAYS} дни. Правно основание: законен интерес от сигурността на услугата (чл. 6, пар. 1, буква е) GDPR).`,
        ],
      },
      {
        h2: 'Какви бисквитки ползва Rotta?',
        paras: [
          'Само една, техническа: rotta_session. Създава се само когато потребител от офиса влезе в затворената част, и го държи вписан. Тя е httpOnly (скриптовете не я четат), Secure, SameSite=Strict и изтича след 12 часа или при изход.',
          'Понеже е строго необходима, не изисква съгласие и затова сайтът не показва банер. Езикът и темата в затворената част се пазят в профила на сървъра, не в браузъра.',
        ],
      },
      {
        h2: 'Какво става, ако ни пишеш или се обадиш?',
        paras: [
          'Ползваме името, имейла или телефона ти и съдържанието на съобщението само за да ти отговорим и, ако поискаш, за да подготвим пробен период или оферта за фирмата ти. Правно основание: законният ни интерес да отговаряме на запитвания от фирми (чл. 6, пар. 1, буква е) GDPR); ако пишеш като едноличен търговец — преддоговорните стъпки, които поискаш (буква б). Ако не последва договор, ги изтриваме 12 месеца след последния ти контакт с нас; ако последва — важат условията. Не е задължително да ги дадеш, но без тях не можем да ти отговорим.',
        ],
      },
      {
        h2: 'Какви данни обработваме за абонираните фирми?',
        paras: [
          'За данните на фирмата и на лицата за контакт (титуляр на акаунта, законен представител) сме администратор: ползваме ги за договора, фактурирането и данъчните задължения. Плащанията минават през Revolut Bank UAB; данните на картата не стигат до нашите системи. Подробности и срокове: чл. 9.2 от условията.',
        ],
        links: [{ id: 'terms', label: 'Условия на абонамента' }],
      },
      {
        h2: 'Кой решава за данните на шофьорите и клиентите в Rotta?',
        paras: [
          'Фирмата, която ползва Rotta: тя е администратор на данните, които въвежда (шофьори, позиции по време на курса, клиенти, получатели, подписи, снимки и, с „Commesse da documenti“, качените поръчки). Ние ги обработваме от нейно име като обработващ (чл. 28 GDPR), по споразумението, публикувано по-долу. Преди всеки курс шофьорът прочита в приложението кога се записва позицията му, колко време се пази и кой я вижда.',
        ],
        links: [{ id: 'dpa', label: 'Договор по чл. 28 GDPR' }],
      },
      {
        h2: 'Кой получава данните?',
        paras: [
          'Само тези, които са нужни за работата на услугата: доставчиците са обвързани с договор; Revolut Bank UAB обработва данните за плащанията като самостоятелен администратор. Не продаваме данни, не правим профилиране, нито автоматизирани решения.',
        ],
        items: [
          'netcup GmbH (Германия): сървъри, база данни и резервни копия.',
          'Sendinblue SAS — Brevo (Франция): изпращане на имейлите на услугата.',
          'Register S.p.A. — Register.it (Италия): пощенската кутия, която получава съобщенията ти до нас.',
          'OpenCage GmbH (Германия): превръщане на адресите на спирките в координати, само адресът.',
          'Revolut Bank UAB (Литва): плащане на абонаментите.',
          'Google Cloud EMEA Limited (Ирландия) — Vertex AI: само ако фирма абонат включи „Commesse da documenti“, получава качената поръчка (PDF или текст на имейл) и връща черновата на поръчката, в мулти-региона на ЕС; Google не използва данните за обучение на модели; евентуалното предаване към неговите подизпълнители извън Европейското икономическо пространство се основава на Рамката за защита на данните между ЕС и САЩ (чл. 45 GDPR) за Съединените щати и на стандартни договорни клаузи (чл. 46 GDPR) за другите държави.',
          'Счетоводните и данъчните консултанти на доставчика (България) и, когато законът изисква, данъчните органи: само за данните на абонираните фирми.',
          'Google — Firebase Cloud Messaging: само ако push известията са включени, получава токена на приложението и сигнал без съдържание. Това е единственото предаване извън Европейското икономическо пространство, за което решаваме ние, на основание Рамката за защита на данните между ЕС и САЩ (чл. 45 GDPR); за подизпълнителите на Google Cloud важи посоченото по-горе; системите, които абонирана фирма свързва с Rotta чрез функцията „API e webhook“, се избират от фирмата и тя отговаря за тях като администратор, включително за гаранциите при предаването.',
        ],
      },
      {
        h2: 'Какви са правата ти?',
        paras: [
          `Можеш да поискаш достъп, коригиране, изтриване, ограничаване и преносимост на данните и да възразиш срещу обработването на основание законен интерес (чл. 15–22 GDPR), като пишеш на ${P}. Ако данните са въведени от фирма, която ползва Rotta, препращаме искането на фирмата, която решава. Можеш да подадеш жалба до Комисията за защита на личните данни или до италианския Garante per la protezione dei dati personali.`,
        ],
      },
      {
        h2: 'Как пазим данните?',
        paras: [
          'HTTPS с HSTS, сървъри в Европейския съюз, шифровани качени файлове и резервни копия, вход с парола и потвърждение в две стъпки за ролите, които администрират, и одитен дневник, който не може да се променя. Пълните мерки са в чл. 12 от договора по чл. 28.',
        ],
      },
    ],
  },
};
