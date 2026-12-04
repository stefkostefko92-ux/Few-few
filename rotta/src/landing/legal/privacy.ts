import { SUPPLIER } from '../../contract/supplier.js';
import type { LandingLang } from '../content.js';
import { SUPPLIER_ADDRESS } from './common.js';
import type { LegalText } from './types.js';

/**
 * Поверителност и бисквитки на сайта и услугата (SPEC инв. 88). Само фактите от кода: nginx без дневник на
 * посещенията, IP само в паметта за лимита на опитите, една техническа бисквитка след вход, без статистика и без
 * външни ресурси. Не е правен съвет — преглед от Правния Разбирач и от човек преди пускане.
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
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.it}, EIK ${SUPPLIER.eik}. Per ogni domanda sulla privacy: ${P}.`,
        ],
      },
      {
        h2: 'Quali dati raccogliamo quando visiti il sito?',
        paras: [
          'Quasi nessuno. Le pagine pubbliche non usano cookie, strumenti di statistica o pubblicità, né servizi esterni: caratteri, immagini e script arrivano dal nostro server. Il server web non tiene un registro delle visite.',
          'Per proteggere l’accesso, gli inviti e i collegamenti pubblici dai tentativi ripetuti, l’indirizzo IP resta nella memoria del server per un massimo di 15 minuti e non viene salvato. Il registro degli errori del server annota solo gli errori critici: se uno riguarda una richiesta può contenere l’indirizzo IP e si cancella con la rotazione dei log, entro 14 giorni. Base giuridica: legittimo interesse alla sicurezza del servizio (art. 6, par. 1, lett. f GDPR).',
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
          'Usiamo il tuo nome, l’email o il telefono e il contenuto del messaggio solo per risponderti e, se lo chiedi, per preparare una prova o un’offerta (art. 6, par. 1, lett. b GDPR). Li conserviamo per il tempo necessario a seguire la richiesta; se nasce un contratto, vale quanto indicato nelle condizioni.',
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
          'L’azienda che usa Rotta: è lei il titolare dei dati che inserisce (autisti, posizioni durante il viaggio, clienti, destinatari, firme, foto). Noi li trattiamo per suo conto come responsabile (art. 28 GDPR), secondo l’accordo pubblicato qui sotto. L’autista legge nell’app, prima del viaggio, quando si registra la sua posizione, per quanto tempo e chi la vede.',
        ],
        links: [{ id: 'dpa', label: 'Accordo art. 28 GDPR' }],
      },
      {
        h2: 'A chi arrivano i dati?',
        paras: [
          'Solo ai fornitori che servono a far funzionare il servizio, vincolati da contratto. Non vendiamo dati, non facciamo profilazione né decisioni automatizzate.',
        ],
        items: [
          'netcup GmbH (Germania): server, database e backup.',
          'Sendinblue SAS — Brevo (Francia): invio delle email del servizio.',
          'OpenCage GmbH (Germania): conversione degli indirizzi delle fermate in coordinate, solo l’indirizzo.',
          'Revolut Bank UAB (Lituania): pagamento degli abbonamenti.',
          'Google — Firebase Cloud Messaging: solo se le notifiche push sono attive, riceve il token dell’app e un segnale senza contenuto. È l’unico trasferimento possibile fuori dallo Spazio economico europeo, basato sul Data Privacy Framework UE-USA (art. 45 GDPR).',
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
          'Connessione HTTPS con HSTS, server e backup cifrati nell’Unione europea, accesso con password e verifica in due passaggi per i ruoli che amministrano, registro di audit che non si può modificare. Le misure complete sono all’art. 12 dell’accordo art. 28.',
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
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.en}, EIK ${SUPPLIER.eik}. For any privacy question: ${P}.`,
        ],
      },
      {
        h2: 'What data do we collect when you visit the website?',
        paras: [
          'Almost none. The public pages use no cookies, no analytics or advertising tools and no external services: fonts, images and scripts come from our own server. The web server keeps no log of visits.',
          'To protect sign-in, invitations and public links from repeated attempts, the IP address stays in the server’s memory for at most 15 minutes and is not stored. The server error log records only critical errors: if one concerns a request it may contain the IP address, and it is deleted by log rotation within 14 days. Legal basis: legitimate interest in the security of the service (art. 6(1)(f) GDPR).',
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
          'We use your name, email or phone and the content of your message only to answer you and, if you ask, to prepare a trial or an offer (art. 6(1)(b) GDPR). We keep them as long as needed to follow up your request; if a contract follows, the terms apply.',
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
          'The company that uses Rotta: it is the controller of the data it enters (drivers, positions during trips, customers, consignees, signatures, photos). We process it on the company’s behalf as processor (art. 28 GDPR), under the agreement published below. Before each trip, the driver reads in the app when their location is recorded, for how long and who sees it.',
        ],
        links: [{ id: 'dpa', label: 'Art. 28 GDPR agreement' }],
      },
      {
        h2: 'Who receives the data?',
        paras: [
          'Only the providers needed to run the service, bound by contract. We do not sell data and do no profiling or automated decision-making.',
        ],
        items: [
          'netcup GmbH (Germany): servers, database and backups.',
          'Sendinblue SAS — Brevo (France): sending the service’s emails.',
          'OpenCage GmbH (Germany): converting stop addresses into coordinates, the address only.',
          'Revolut Bank UAB (Lithuania): subscription payments.',
          'Google — Firebase Cloud Messaging: only if push notifications are on, it receives the app token and a signal with no content. This is the only possible transfer outside the European Economic Area, based on the EU-US Data Privacy Framework (art. 45 GDPR).',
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
          'HTTPS with HSTS, encrypted servers and backups in the European Union, sign-in with password and two-step verification for administrative roles, and an audit log that cannot be changed. The full measures are in art. 12 of the Art. 28 agreement.',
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
          `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER_ADDRESS.bg}, ЕИК ${SUPPLIER.eik}. За всеки въпрос за поверителността: ${P}.`,
        ],
      },
      {
        h2: 'Какви данни събираме, когато посещаваш сайта?',
        paras: [
          'Почти никакви. Публичните страници не ползват бисквитки, инструменти за статистика или реклама, нито външни услуги: шрифтовете, снимките и скриптовете идват от нашия сървър. Уеб сървърът не води дневник на посещенията.',
          'За да пазим входа, поканите и публичните връзки от повторни опити, IP адресът остава в паметта на сървъра най-много 15 минути и не се записва. Дневникът на грешките на сървъра записва само критичните грешки: ако някоя засяга заявка, може да съдържа IP адреса и се изтрива с ротацията на логовете, в срок до 14 дни. Правно основание: законен интерес от сигурността на услугата (чл. 6, пар. 1, буква е) GDPR).',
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
          'Ползваме името, имейла или телефона ти и съдържанието на съобщението само за да ти отговорим и, ако поискаш, за да подготвим пробен период или оферта (чл. 6, пар. 1, буква б) GDPR). Пазим ги толкова, колкото е нужно, за да довършим запитването; ако последва договор, важат условията.',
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
          'Фирмата, която ползва Rotta: тя е администратор на данните, които въвежда (шофьори, позиции по време на курса, клиенти, получатели, подписи, снимки). Ние ги обработваме от нейно име като обработващ (чл. 28 GDPR), по споразумението, публикувано по-долу. Преди всеки курс шофьорът прочита в приложението кога се записва позицията му, колко време се пази и кой я вижда.',
        ],
        links: [{ id: 'dpa', label: 'Договор по чл. 28 GDPR' }],
      },
      {
        h2: 'Кой получава данните?',
        paras: [
          'Само доставчиците, нужни за работата на услугата, обвързани с договор. Не продаваме данни, не правим профилиране, нито автоматизирани решения.',
        ],
        items: [
          'netcup GmbH (Германия): сървъри, база данни и резервни копия.',
          'Sendinblue SAS — Brevo (Франция): изпращане на имейлите на услугата.',
          'OpenCage GmbH (Германия): превръщане на адресите на спирките в координати, само адресът.',
          'Revolut Bank UAB (Литва): плащане на абонаментите.',
          'Google — Firebase Cloud Messaging: само ако push известията са включени, получава токена на приложението и сигнал без съдържание. Това е единственото възможно предаване извън Европейското икономическо пространство, на основание Рамката за защита на данните между ЕС и САЩ (чл. 45 GDPR).',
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
          'HTTPS с HSTS, шифровани сървъри и резервни копия в Европейския съюз, вход с парола и потвърждение в две стъпки за ролите, които администрират, и одитен дневник, който не може да се променя. Пълните мерки са в чл. 12 от договора по чл. 28.',
        ],
      },
    ],
  },
};
