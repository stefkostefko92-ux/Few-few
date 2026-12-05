# DPIA (art. 35 GDPR) — Presenze degli autisti con Rotta — BOZZA

Titolare: [ragione sociale] · Versione [__] del [data] · DPO consultato: [sì/no] · Rappresentanti dei lavoratori sentiti: [sì/no — art. 35, par. 9]
Carbon Stealth VCC (Responsabile) fornisce la descrizione tecnica; valutazione e decisione spettano al Titolare.

## 1. Perché la DPIA
Dati di lavoratori dipendenti (interessati in posizione di squilibrio), raccolti in modo sistematico ogni giorno, conservati 5 anni e, con le assenze, anche dati dell'art. 9 GDPR. [Verificare l'elenco del Garante dei trattamenti soggetti a DPIA (provv. 11.10.2018, n. 467, doc. web n. 9058979, all. 1) e, se la DPIA sulla geolocalizzazione è già fatta, valutare un documento unico.]

## 2. Descrizione del trattamento
- **Finalità:** elaborazione delle paghe da parte del consulente del lavoro; registrazione dell'orario dei lavoratori mobili (D.Lgs. 234/2007); verifica indicativa dei limiti dell'orario.
- **Interessati:** solo gli autisti con rapporto «Dipendente»; gli autonomi e i somministrati non timbrano e il consulente non li vede.
- **Fonti:** [file della carta del conducente (tachigrafo)] [e/o] [timbrature nell'app: inizio turno, pausa, ripresa, fine turno]. Con il tachigrafo le categorie (guida, altro lavoro, disponibilità) vengono dal file; le timbrature danno l'inizio e la fine.
- **Dati:** matricola e tipo di rapporto; timbrature con ora del telefono e ora di ricezione, **senza posizione** (il server rifiuta un campo di posizione); ore per giorno e per voce; correzioni dell'ufficio con motivo; segnalazioni indicative; conferma o contestazione del mese con il testo dell'autista; ore presso altri datori per settimana; presa visione dell'informativa (versione e data).
- **Assenze:** se il Titolare le attiva: periodo e tipo (ferie, permessi, ex festività, malattia, infortunio sul lavoro, congedo, altro) con il codice della voce paga, anche quelle inserite dall'ufficio; per malattia e infortunio solo il numero di protocollo del certificato, mai la diagnosi. Il tipo può rivelare dati sulla salute dell'autista o di un familiare o l'appartenenza sindacale (art. 9 GDPR; base: art. 9, par. 2, lett. b). Tipo e protocollo sono cifrati con una chiave distinta; li vedono solo il titolare dell'account, gli amministratori, il consulente del lavoro e l'autista; gli altri ruoli vedono solo «Assente»; ogni lettura del tipo, anche nei file per le paghe, è registrata per autista. Conservazione: 5 anni dalla fine del mese dell'ultimo giorno di assenza.
- **Trasferte:** se il Titolare le attiva (serve l'indirizzo della sede, da cui si misura «fuori sede»): per ogni giorno dei soli dipendenti, ore fuori sede e all'estero, paesi, pernottamento, fascia (6–12, 12–18, 18–24 ore) e importo lordo proposto con la fonte (CCNL Logistica, art. 62, o le tariffe dell'azienda se superiori, c. 10); l'etichetta della norma fiscale secondo la data e la qualifica di trasfertista e il parametro G1 indicati dal Titolare su indicazione del consulente. Si ricavano solo da città, CAP, paese e ora di chiusura delle fermate chiuse e dagli orari del turno (timbrature e/o tachigrafo), **mai dalle posizioni GPS**, e solo per i giorni successivi all'attivazione (i precedenti solo con una rettifica dell'ufficio). I paesi servono solo a distinguere la diaria per l'Italia da quella per l'estero (CCNL art. 62, c. 3 e 5). È una proposta senza effetti automatici: nessun calcolo fiscale; i giorni da verificare (Italia ed estero nello stesso giorno, luogo non determinabile, rientro o pasto in sede, parametro G1) non hanno importo; decide il consulente. L'ufficio può rettificare un giorno (ore, pasto o alloggio forniti, esclusione) solo con una nuova registrazione e un motivo, visibile all'autista nel foglio del mese; l'annullamento resta registrato. Le trasferte non sono usate a fini disciplinari. Conservazione: 5 anni dalla fine del mese.
- **Chiusura del mese:** l'ufficio chiude il mese; il sistema salva un'istantanea con impronta SHA-256 che il database non consente di modificare. Una riapertura (solo il titolare dell'account, con motivo) produce una nuova versione; la precedente resta.
- **Chi vede:** ruoli dell'ufficio [___]; il ruolo «Consulente del lavoro» (con codice TOTP) vede, in sola lettura e solo per i dipendenti, nome, matricola, ore, correzioni con il motivo, conferma o contestazione del mese con il testo dell'autista, ore presso altri datori e, se attive, le trasferte; il Responsabile solo con autorizzazione temporanea del titolare dell'account.
- **Esportazione:** CSV, XLSX e PDF per il consulente, solo a mese chiuso per tutti i dipendenti; ogni lettura ed esportazione è registrata nell'audit.
- **Conservazione:** 5 anni dalla fine del mese, poi cancellazione automatica; i file originali della carta 395 giorni; della presa visione resta l'ultima versione con la data. Il registro di audit conserva solo gli estremi delle operazioni (chi, quando, su quale registrazione), senza motivi né valori, fino alla cessazione del contratto con Carbon Stealth.
- **Hosting:** UE (Germania). Nessun trasferimento extra SEE.

## 3. Liceità
- **Base giuridica GDPR:** [art. 6(1)(c): libro unico del lavoro (art. 39 DL 112/2008) e D.Lgs. 234/2007; art. 6(1)(b) per l'esecuzione del contratto — da verificare con il legale]. Il consenso del lavoratore, di regola, non è una base idonea.
- **Art. 4 L. 300/1970:** la timbratura senza posizione è uno strumento di registrazione delle presenze (comma 2), senza accordo sindacale; l'informativa del comma 3 è obbligatoria. Rotta non accetta timbrature prima della presa visione dell'informativa nella versione corrente. [da verificare con il legale]
- **Uso disciplinare (art. 4, c. 3):** [non previsto / previsto alle condizioni ___]. L'impostazione in Rotta deve corrispondere all'informativa: si attiva solo con l'indirizzo dell'informativa completa, la data di attivazione è registrata e mostrata all'autista e l'uso vale solo per i dati raccolti dopo.
- **Art. 1-bis D.Lgs. 152/1997** (come modificato dall'art. 26 DL 48/2023, L. 85/2023: solo sistemi integralmente automatizzati): le segnalazioni sui limiti sono indicative e non producono effetti automatici; il mese lo chiude una persona. [Valutare con il legale se l'informazione dell'art. 1-bis è dovuta.]
- **Trasferte e art. 4 L. 300/1970:** la proposta riusa dati già raccolti per eseguire i viaggi (città, CAP, paese e ora di chiusura delle fermate, inseriti con lo strumento di lavoro, comma 2) e gli orari del turno; nessun nuovo strumento e nessuna posizione. Finalità solo retributiva, non disciplinare; l'informativa del comma 3 la descrive prima della raccolta e i giorni precedenti alla presa visione sono segnalati al consulente. Art. 1-bis D.Lgs. 152/1997: la proposta è calcolata in modo automatico ma non decide nulla (importo, regime e paga li stabilisce il consulente); l'informativa ne descrive la logica. [da verificare con il legale]
- **Consulente del lavoro:** soggetto incaricato dal Titolare; il rapporto con lui (compreso l'accordo dell'art. 28 GDPR, se responsabile) spetta al Titolare. Estremi: [___].

## 4. Necessità e proporzionalità
| Principio | Come è attuato | Valutazione del Titolare |
| --- | --- | --- |
| Minimizzazione | nessuna posizione nella timbratura; solo i dipendenti; il consulente non vede viaggi, clienti, messaggi, posizioni | [___] |
| Esattezza (art. 5(1)(d)) | correzioni solo con nuova registrazione e motivo; l'autista le vede e può contestare il mese | [___] |
| Limitazione della finalità | ore presso altri datori usate solo per i limiti, non per la paga | [___] |
| Trasparenza | informativa con versione prima della prima timbratura e a ogni modifica; foglio del mese in PDF scaricabile dall'autista | [___] |
| Conservazione | 5 anni dalla fine del mese (la legge richiede almeno 2 anni: D.Lgs. 234/2007) | [motivazione del Titolare: es. libro unico del lavoro, prescrizione dei crediti di lavoro e, per le trasferte, controlli fiscali e contributivi sulle indennità — da verificare] |
| Alternative valutate | [es. solo tachigrafo, senza timbrature nell'app] | [___] |

## 5. Rischi e misure
| Rischio | Misura in Rotta | Misura del Titolare | Residuo |
| --- | --- | --- | --- |
| Controllo a distanza tramite la timbratura | nessuna posizione; separata dal tracciamento; nessun punteggio | istruzioni al personale [___] | [B/M/A] |
| Ore alterate dall'ufficio | registrazioni non modificabili; correzione con motivo visibile all'autista; istantanea con SHA-256 | verifica periodica delle correzioni [___] | [ ] |
| Decisioni automatiche sulle segnalazioni | segnalazioni «indicative», nessun effetto automatico; conferma umana alla chiusura | procedura di esame [___] | [ ] |
| Accesso eccessivo del consulente | ruolo limitato alle presenze dei dipendenti, TOTP obbligatorio, audit di ogni lettura | revoca a fine incarico | [ ] |
| Trasferte usate come localizzazione dell'autista | solo città, CAP e paese delle fermate già chiuse, mai le posizioni GPS; nessun orario per fermata nella vista delle trasferte; modulo spento per impostazione predefinita; lettura registrata per autista | istruzioni: le trasferte servono solo per le paghe [___] | [ ] |
| Importi o regime fiscale errati | importo lordo proposto con la fonte (CCNL art. 62 dal 1.1.2025 o tariffa aziendale) e l'etichetta della norma; giorni da verificare senza importo (Italia ed estero, luogo ignoto, rientro o pasto in sede, parametro G1), con una voce paga a parte; rettifica con motivo; nessun calcolo fiscale | verifica del consulente prima della busta paga [___] | [ ] |
| Ricostruzione degli spostamenti dall'ora di chiusura delle fermate | la vista delle trasferte mostra solo il giorno, le ore totali, i paesi e la fascia, mai le singole fermate o i loro orari; nessuna posizione; lettura registrata per autista | istruzioni: le trasferte servono solo per le paghe [___] | [ ] |
| Dati usati prima dell'informativa | si usano solo le fermate e gli orari dal giorno dell'attivazione; nuova presa visione richiesta all'attivazione; i giorni precedenti alla presa visione sono segnalati al consulente | consegna documentata dell'informativa [___] | [ ] |
| Uso disciplinare o valutazione tramite le trasferte | nessun uso disciplinare dichiarato nell'informativa e nell'accordo; nessun punteggio né confronto tra autisti; la proposta non produce effetti automatici | istruzioni al personale [___] | [ ] |
| Dati sulla salute o sindacali (assenze) | modulo spento per impostazione predefinita; tipo e protocollo cifrati con chiave distinta; visibili solo a titolare dell'account, amministratori, consulente e autista; gli altri ruoli vedono «Assente»; nessuna diagnosi, nota o documento; lettura del tipo registrata per autista | istruzioni a chi ha il ruolo; codici voce paga che non rivelano più del necessario [___] | [ ] |
| Informativa non aggiornata | versione calcolata dai dati (titolare, contatti, consulente, fonti delle ore, uso disciplinare e data, conservazione); nuova presa visione a ogni modifica; senza contatto del Titolare il modulo non accetta timbrature | consegna documentata | [ ] |
| Uso disciplinare introdotto dopo la raccolta | data di attivazione registrata e mostrata all'autista; nuova presa visione prima del turno successivo; richiede l'informativa completa | applicarlo solo ai dati successivi alla data | [ ] |
| Conservazione eccessiva | cancellazione automatica dopo 5 anni | — | [ ] |
| Attacco esterno | separazione dei clienti, TOTP, argon2id, hosting UE, backup cifrati | — | [ ] |

## 6. Conclusione
Rischio residuo: [___] · Consultazione preventiva (art. 36): [sì/no] · Prossimo riesame: [data, e comunque prima di attivare le assenze o le trasferte, se non comprese in questa versione] · Firma del Titolare: [___]

Bozza — non costituisce consulenza legale; da rivedere con un avvocato.
