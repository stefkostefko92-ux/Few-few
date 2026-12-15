import { SUPPLIER } from '../../contract/supplier.js';
import type { LandingLang } from '../content.js';
import type { LegalText } from './types.js';

/**
 * Декларацията за достъпност (SPEC инв. 88): доброволна, цел WCAG 2.1 AA, честно частично съответствие.
 * Ограниченията са тези, които знаем от кода (PDF без тагове, картата, подписът). Не е правен съвет.
 */
const DATE = '2026-12-04';

export const ACCESSIBILITY: Record<LandingLang, LegalText> = {
  it: {
    title: 'Dichiarazione di accessibilità — Rotta',
    description:
      'Quanto sono accessibili il sito, l’area dell’ufficio e l’app autisti di Rotta: obiettivo WCAG 2.1 AA, limiti noti e come segnalarci un problema.',
    keywords: [
      'accessibilità Rotta',
      'WCAG 2.1 AA',
      'EN 301 549',
      'dichiarazione di accessibilità',
      'app accessibile autisti',
      'Carbon Stealth',
    ],
    h1: 'Dichiarazione di accessibilità',
    intro:
      'Rotta è un servizio per imprese. Pubblichiamo questa dichiarazione volontariamente, per dire con chiarezza cosa funziona e cosa ancora no.',
    sections: [
      {
        h2: 'Qual è l’obiettivo?',
        paras: [
          'Il livello AA delle WCAG 2.1, richiamate dalla norma EN 301 549, per il sito, l’area dell’ufficio e l’app Android per gli autisti. Oggi Rotta è parzialmente conforme: i limiti sono elencati qui sotto.',
        ],
      },
      {
        h2: 'Cosa abbiamo già fatto?',
        paras: [],
        items: [
          'Le funzioni dell’ufficio sono progettate per l’uso con la tastiera, con il fuoco visibile (verificato con prove manuali, non con un controllo completo); nel piano dei viaggi il pulsante «Pianifica» sostituisce il trascinamento.',
          'Contrasto dei colori verificato con test automatici nel tema chiaro e scuro dell’app.',
          'Testi che si adattano al carattere grande del telefono e pulsanti che vanno a capo sugli schermi stretti.',
          'Le finestre di dialogo dell’app sono segnalate ai lettori di schermo come finestre di dialogo (verificato con test automatici).',
          'Animazioni ridotte quando il sistema lo chiede; nessun contenuto lampeggiante.',
        ],
      },
      {
        h2: 'Cosa non è ancora accessibile?',
        paras: [],
        items: [
          'I PDF generati (prova di consegna, lettera di vettura, copia della fattura, contratto) non hanno i tag di accessibilità. Le stesse informazioni sono nelle pagine del servizio e, per il contratto, nelle pagine di questo sito.',
          'La mappa dal vivo è visiva: le fermate e lo stato dei viaggi sono anche in forma di testo, la posizione sulla mappa no.',
          'La firma del destinatario nell’app richiede di disegnare sullo schermo.',
        ],
      },
      {
        h2: 'Come è stata preparata questa dichiarazione?',
        paras: [
          `Con un’autovalutazione del fornitore, il ${DATE}: test automatici sull’app Android (contrasto dei colori, finestre di dialogo) e prove manuali sul sito e sull’area dell’ufficio. Una verifica automatica completa del sito e dell’area dell’ufficio non è ancora stata fatta. La aggiorniamo quando cambiano le funzioni o i limiti.`,
        ],
      },
      {
        h2: 'Come segnalare un problema?',
        paras: [
          `Scrivi a ${SUPPLIER.email} indicando la pagina o la schermata e cosa non riesci a fare. Ti rispondiamo e, se possibile, ti diamo le informazioni in un formato accessibile.`,
        ],
      },
    ],
  },
  en: {
    title: 'Accessibility statement — Rotta',
    description:
      'How accessible Rotta’s website, office area and driver app are: WCAG 2.1 AA target, known limits and how to report a problem to us.',
    keywords: [
      'Rotta accessibility',
      'WCAG 2.1 AA',
      'EN 301 549',
      'accessibility statement',
      'accessible driver app',
      'Carbon Stealth',
    ],
    h1: 'Accessibility statement',
    intro:
      'Rotta is a business-to-business service. We publish this statement voluntarily, to say clearly what works and what does not yet.',
    sections: [
      {
        h2: 'What is the target?',
        paras: [
          'Level AA of WCAG 2.1, as referenced by the EN 301 549 standard, for the website, the office area and the Android driver app. Today Rotta is partially conformant: the limits are listed below.',
        ],
      },
      {
        h2: 'What have we done already?',
        paras: [],
        items: [
          'Office functions are designed for keyboard use, with visible focus (checked manually, not with a full audit); in the trip plan the “Plan” button replaces drag and drop.',
          'Colour contrast checked by automated tests in the app’s light and dark themes.',
          'Text adapts to the phone’s large font size and buttons wrap on narrow screens.',
          'App dialogs are reported to screen readers as dialogs (checked by automated tests).',
          'Reduced animation when the system asks for it; no flashing content.',
        ],
      },
      {
        h2: 'What is not accessible yet?',
        paras: [],
        items: [
          'Generated PDFs (proof of delivery, consignment note, invoice copy, contract) have no accessibility tags. The same information is in the service’s pages and, for the contract, on the pages of this website.',
          'The live map is visual: stops and trip status are also available as text, the position on the map is not.',
          'The recipient’s signature in the app requires drawing on the screen.',
        ],
      },
      {
        h2: 'How was this statement prepared?',
        paras: [
          `Through a self-assessment by the provider on ${DATE}: automated tests on the Android app (colour contrast, dialogs) and manual checks on the website and the office area. A full automated check of the website and the office area has not been done yet. We update it when features or limits change.`,
        ],
      },
      {
        h2: 'How do I report a problem?',
        paras: [
          `Write to ${SUPPLIER.email} with the page or screen and what you cannot do. We answer and, where possible, give you the information in an accessible format.`,
        ],
      },
    ],
  },
  bg: {
    title: 'Декларация за достъпност — Rotta',
    description:
      'Колко достъпни са сайтът, частта за офиса и приложението за шофьори на Rotta: цел WCAG 2.1 AA, известни ограничения и как да ни съобщиш за проблем.',
    keywords: [
      'достъпност Rotta',
      'WCAG 2.1 AA',
      'EN 301 549',
      'декларация за достъпност',
      'достъпно приложение за шофьори',
      'Carbon Stealth',
    ],
    h1: 'Декларация за достъпност',
    intro:
      'Rotta е услуга за фирми. Публикуваме тази декларация доброволно, за да кажем ясно какво работи и какво още не.',
    sections: [
      {
        h2: 'Каква е целта?',
        paras: [
          'Ниво AA на WCAG 2.1, към които препраща стандартът EN 301 549, за сайта, частта за офиса и Android приложението за шофьори. Днес Rotta съответства частично: ограниченията са изброени по-долу.',
        ],
      },
      {
        h2: 'Какво вече сме направили?',
        paras: [],
        items: [
          'Функциите в офиса са направени за ползване от клавиатурата, с видим фокус (проверено ръчно, не с пълна проверка); в плана на курсовете бутонът „Планирай“ заменя влаченето.',
          'Контрастът на цветовете се проверява с автоматични тестове в светлата и тъмната тема на приложението.',
          'Текстът се приспособява към едрия шрифт на телефона, а бутоните минават на нов ред на тесни екрани.',
          'Диалозите в приложението се обявяват на екранните четци като диалози (проверено с автоматични тестове).',
          'По-малко анимация, когато системата го поиска; без мигащо съдържание.',
        ],
      },
      {
        h2: 'Какво още не е достъпно?',
        paras: [],
        items: [
          'Генерираните PDF файлове (доказателство за доставка, товарителница, копие на фактура, договор) нямат тагове за достъпност. Същата информация е в страниците на услугата, а за договора — в страниците на този сайт.',
          'Картата на живо е визуална: спирките и състоянието на курсовете са и като текст, позицията на картата — не.',
          'Подписът на получателя в приложението изисква рисуване на екрана.',
        ],
      },
      {
        h2: 'Как е изготвена декларацията?',
        paras: [
          `Със самооценка на доставчика на ${DATE}: автоматични тестове на Android приложението (контраст, диалози) и ръчни проверки на сайта и частта за офиса. Пълна автоматична проверка на сайта и частта за офиса още не е правена. Обновяваме я, когато се променят функциите или ограниченията.`,
        ],
      },
      {
        h2: 'Как да съобщя за проблем?',
        paras: [
          `Пиши на ${SUPPLIER.email}, като посочиш страницата или екрана и какво не успяваш да направиш. Отговаряме и, ако е възможно, ти даваме информацията в достъпен формат.`,
        ],
      },
    ],
  },
};
