// Italiano — Le pagine informative: l’azienda (Chi siamo), il glossario e i servizi a Milano (montaggio, manutenzione,
// assistenza 24 ore: confermati dal titolare il 22/12/2026; gli obblighi di legge sono del DPR 162/1999). I fatti sono quelli del catalogo
// (pag. 07, 09, 11, 12, 66), dei video di montaggio e di ../../products.mjs; fossa e testata sono i due termini
// generali che il catalogo non spiega e che chi cerca «vano ascensore» incontra subito.

export default {
  infoSlugs: {
    about: 'chi-siamo.html',
    glossary: 'glossario-ascensore.html',
    services: 'manutenzione-ascensori-milano.html',
  },
  infoMeta: {
    about: {
      title: 'Chi siamo: produttore di staffe per ascensori | Panev',
      description: 'Panev Ascensori SAS progetta e produce in Italia staffe brevettate per ascensori e montacarichi: sede a Vittuone, produzione a Cornaredo (MI). Vendita B2B.',
      keywords: ['Panev Ascensori', 'produttore staffe ascensori', 'azienda componenti ascensori', 'staffe ascensore Made in Italy', 'componenti ascensori Milano', 'Cornaredo Vittuone', 'Carbon Stealth'],
    },
    glossary: {
      title: 'Glossario ascensore: vano, soglia, contrappeso | Panev',
      description: 'Che cosa sono il vano ascensore, la fossa, la testata, la porta di piano, la soglia, il contrappeso e le sue guide: 20 termini spiegati in parole semplici.',
      keywords: ['vano ascensore cos’è', 'vano corsa ascensore', 'fossa ascensore', 'testata ascensore', 'porta di piano ascensore', 'soglia ascensore', 'contrappeso ascensore', 'glossario ascensore', 'Panev Ascensori', 'Carbon Stealth'],
    },
    services: {
      title: 'Manutenzione ascensori Milano: assistenza 24 ore | Panev',
      description: 'Montaggio e manutenzione di ascensori e montacarichi a Milano e provincia, con assistenza guasti 24 ore su 24. Panev Ascensori, tel. +39 379 296 9699.',
      keywords: ['manutenzione ascensori Milano', 'assistenza ascensori Milano', 'installazione ascensori Milano', 'riparazione ascensori Milano', 'manutenzione montacarichi', 'manutenzione ascensore condominio', 'pronto intervento ascensori', 'Panev Ascensori', 'Carbon Stealth'],
    },
  },
  info: {
    about: {
      crumb: 'Chi siamo',
      kicker: 'Azienda · Vittuone e Cornaredo (MI)',
      h1: 'Panev Ascensori, produttore italiano di staffe per ascensori',
      lead: 'Panev Ascensori SAS progetta e produce in Italia staffe per il fissaggio dei componenti di ascensori e montacarichi: porte di piano e guide del contrappeso. La sede legale è a Vittuone, la produzione a Cornaredo, in provincia di Milano.',
      photosTitle: 'Dalla piegatura al vano',
      photosLead: 'La produzione a Cornaredo e le staffe montate nei cantieri: foto reali.',
      factsTitle: 'Come lavoriamo',
      facts: [
        ['Progettazione e produzione', 'Interamente italiane. Le staffe si tagliano, si forano e si piegano da lamiera d’acciaio conforme UNI EN 10025, da 4 e 5 mm, con finitura zincata.'],
        ['Un sistema pensato per chi monta', 'Forato, snodato e asolato: si regola in cantiere su murature irregolari o fuori squadra, nelle versioni DX e SX.'],
        ['Soluzione brevettata', 'Il fissaggio regolabile a giunto articolato è tutelato dal brevetto per Modello di Utilità N. 202023000002112 (UIBM).'],
        ['Prezzi pubblici', 'Il listino è online, IVA esclusa. Si vende solo a operatori professionali con partita IVA e si ordina via email.'],
        ['Consegna e garanzia', 'Consegna standard in circa 2 – 3 settimane lavorative, express in 1 settimana su richiesta. Garanzia 2 anni sui difetti di fabbricazione.'],
        ['Montaggio e manutenzione', 'A Milano e provincia eseguiamo montaggio e manutenzione di ascensori e montacarichi, con assistenza guasti 24 ore su 24.'],
      ],
      familiesTitle: 'Che cosa produciamo',
      dataTitle: 'Dati aziendali',
      map: 'Apri nella mappa',
      contactsCta: 'Contatti e ordini',
    },
    glossary: {
      crumb: 'Glossario ascensore',
      kicker: 'Glossario · in parole semplici',
      h1: 'Glossario dell’ascensore: vano, porta di piano, contrappeso, staffe',
      lead: 'Il vano ascensore, o vano di corsa, è il pozzo verticale in cui si muovono la cabina e il contrappeso. Alle sue pareti si fissano le guide e, a ogni piano, la porta di piano con la sua soglia: le staffe sono i supporti metallici che le tengono al loro posto. Qui sotto, ogni termine spiegato in una frase.',
      groups: [
        {
          title: 'Il vano e l’impianto',
          // [ancora, termine, spiegazione, pagina collegata]
          terms: [
            ['vano-di-corsa', 'Vano di corsa (vano ascensore)', 'Il pozzo verticale in cui si muovono la cabina e il contrappeso, in genere in muratura o in calcestruzzo.', 'walls'],
            ['fossa', 'Fossa', 'La parte bassa del vano, sotto il pavimento del piano più basso servito dalla cabina.'],
            ['testata', 'Testata', 'La parte alta del vano, tra il piano più alto servito dalla cabina e il soffitto del vano.'],
            ['contrappeso', 'Contrappeso', 'Il peso che bilancia la cabina, muovendosi in senso opposto ad essa.'],
            ['guide-del-contrappeso', 'Guide del contrappeso', 'I binari lungo cui scorre il contrappeso, fissati alle pareti del vano con le staffe.', 'famGuides'],
            ['quota-zero', 'Quota zero', 'Il livello del pavimento del piano, usato come riferimento di montaggio.'],
          ],
        },
        {
          title: 'La porta di piano',
          terms: [
            ['porta-di-piano', 'Porta di piano', 'La porta dell’ascensore presente a ogni piano dell’edificio.', 'famDoors'],
            ['soglia', 'Soglia (soglia di piano)', 'Il profilo a pavimento della porta di piano, su cui scorrono le ante.', 'vidDoors'],
            ['soglia-di-cabina', 'Soglia di cabina', 'Il profilo a pavimento della porta di cabina. In montaggio è il riferimento da cui si misura la distanza della soglia di piano.'],
            ['gruppo-operatore', 'Gruppo operatore', 'Il meccanismo che apre e chiude la porta della cabina.'],
          ],
        },
        {
          title: 'Le staffe e la loro regolazione',
          terms: [
            ['staffa', 'Staffa', 'Il supporto metallico che fissa i componenti della porta o le guide alla parete.', 'products'],
            ['supporto', 'Supporto (SU, SD, SC)', 'La parte fissata alla muratura nelle staffe per guide del contrappeso: universale, decentrato o scorrevole.', 'famGuides'],
            ['staffa-di-giunzione', 'Staffa di giunzione (SG)', 'L’elemento ad L tra il supporto e la guida del contrappeso.', 'famSg'],
            ['graffa', 'Graffa (N1)', 'Il fermo che blocca la guida contro la staffa SG; nel video di montaggio se ne usano due per guida.', 'vidGuides'],
            ['regolazione-angolare', 'Regolazione angolare', 'La possibilità di inclinare la staffa per adattarla a muri non dritti.'],
            ['ambidestra', 'Ambidestra (DX / SX)', 'Disponibile in versione destra o sinistra, speculari fra loro.'],
            ['asola', 'Asola, foro asolato', 'Foro allungato che permette di spostare e regolare il fissaggio.'],
            ['giunto-articolato', 'Giunto articolato (snodo)', 'Il punto in cui la staffa si piega per regolare l’angolo.', 'patent'],
            ['nervatura', 'Nervatura di irrigidimento', 'Il bordo ripiegato che rende la staffa più rigida e resistente.'],
            ['corsa-di-estensione', 'Corsa di estensione', 'Di quanto la staffa può allungarsi e regolarsi, ad esempio 45 – 155 mm per SU 220 160 con SG 80 150.'],
          ],
        },
      ],
      source: 'I termini delle staffe sono quelli del catalogo tecnico 2027.',
      faqTitle: 'Domande frequenti',
      faq: [
        { q: 'Che cos’è il vano ascensore?', a: 'È il pozzo verticale in cui si muovono la cabina e il contrappeso, detto anche vano di corsa. In basso termina con la fossa, in alto con la testata; alle pareti si fissano le guide e, a ogni piano, la porta di piano.' },
        { q: 'A che cosa serve il contrappeso dell’ascensore?', a: 'Bilancia il peso della cabina muovendosi in senso opposto ad essa. Scorre lungo le proprie guide, fissate alle pareti del vano con staffe regolabili.' },
        { q: 'Che differenza c’è tra soglia di piano e soglia di cabina?', a: 'La soglia di piano è il profilo a pavimento della porta di piano, quella di cabina il profilo a pavimento della porta di cabina. Durante il montaggio si misura la distanza tra le due: nel video delle staffe Panev è di 25–32 mm.' },
        { q: 'Che cosa sono le staffe guide ascensore?', a: 'Sono i supporti metallici che fissano le guide alle pareti del vano. Quelle Panev per il contrappeso sono composte da un supporto (SU, SD o SC) e da una staffa di giunzione SG che scorre per regolare la distanza dal muro.' },
      ],
    },
    services: {
      crumb: 'Manutenzione ascensori Milano',
      kicker: 'Servizi · Milano e provincia',
      h1: 'Manutenzione ascensori a Milano, montaggio e assistenza 24 ore su 24',
      lead: 'Panev Ascensori esegue montaggio e manutenzione di ascensori e montacarichi a Milano e provincia e risponde ai guasti 24 ore su 24. Per un guasto si chiama; per un montaggio o una manutenzione si può anche scrivere.',
      call: 'Chiama',
      write: 'Scrivi un’email',
      mailSubject: 'Richiesta per un ascensore',
      mailBody: 'Spett.le Panev Ascensori,\n\nscriviamo per: montaggio / manutenzione / guasto\n\nIndirizzo dell’impianto:\nAscensore o montacarichi, numero di fermate:\nChe cosa serve o che cosa è successo:\n\nNome e telefono:\n\nCordiali saluti',
      listTitle: 'Che cosa facciamo',
      // [ancora, nome, testo]
      list: [
        ['montaggio', 'Montaggio di ascensori e montacarichi', 'Il montaggio dell’impianto nel vano, dalle guide alle porte di piano. Le staffe per fissarle le produciamo noi, a Cornaredo.'],
        ['manutenzione', 'Manutenzione periodica', 'Controllo di porte di piano, serrature, funi, catene e dispositivi di sicurezza, con pulizia e lubrificazione ordinarie, secondo le esigenze dell’impianto.'],
        ['assistenza-24-ore', 'Assistenza guasti 24 ore su 24', 'L’ascensore è fermo o una porta non si chiude? Chiama a qualsiasi ora del giorno e della notte.'],
      ],
      callTitle: 'Che cosa dire quando chiami',
      callSteps: ['L’indirizzo dell’impianto e, se ce n’è più di uno, quale ascensore.', 'Se c’è qualcuno in cabina.', 'Che cosa è successo e a quale piano è fermo l’ascensore.', 'Il numero di matricola, se lo trovi sulla targa in cabina.'],
      emergency: 'C’è qualcuno bloccato in cabina? Deve premere il pulsante di allarme e aspettare i soccorsi. Se c’è pericolo, chiama subito il 112. Non forzare le porte.',
      photosTitle: 'Dai cantieri',
      photosLead: 'Porte di piano in montaggio: foto reali.',
      source: 'Informazioni generali, non un parere legale. Fonte: DPR 162/1999, artt. 13 e 15.',
      sourceLink: 'Testo su Normattiva',
      faqTitle: 'Domande frequenti',
      faq: [
        { q: 'Ogni quanto si fa la manutenzione dell’ascensore?', a: 'Periodicamente, secondo le esigenze dell’impianto. Per i controlli principali la legge fissa un minimo: almeno ogni sei mesi per gli ascensori e almeno una volta l’anno per i montacarichi si verificano dispositivi di sicurezza, funi, catene, isolamento elettrico e messa a terra, e l’esito si annota nel libretto (DPR 162/1999, art. 15).' },
        { q: 'A chi spetta la manutenzione dell’ascensore in condominio?', a: 'Al proprietario dello stabile o al suo legale rappresentante: in condominio, di norma, se ne occupa l’amministratore. La manutenzione va affidata a una persona con certificato di abilitazione o a una ditta specializzata (DPR 162/1999, art. 15).' },
        { q: 'La manutenzione sostituisce la verifica ogni due anni?', a: 'No. La verifica periodica si fa ogni due anni e la esegue un soggetto diverso dal manutentore, per esempio l’ASL o un organismo notificato (DPR 162/1999, art. 13).' },
        { q: 'Ascensore bloccato: che cosa fare?', a: 'Chi è in cabina preme il pulsante di allarme e aspetta, senza forzare le porte. Chi è fuori chiama la ditta di manutenzione, indicata di solito in cabina; se c’è pericolo, chiama il 112. La manovra di emergenza spetta al manutentore o a personale istruito.' },
        { q: 'In quali zone lavorate?', a: 'Montaggio, manutenzione e assistenza si svolgono a Milano e provincia. Le staffe invece si spediscono in tutta Italia.' },
      ],
    },
  },
};
