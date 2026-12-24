# DPIA (art. 35 GDPR) — Carte carburante e pedaggi con Rotta — BOZZA

Titolare: [ragione sociale] · Versione [__] del [data] · DPO consultato: [sì/no] · Rappresentanti dei lavoratori sentiti: [sì/no — art. 35, par. 9]
Carbon Stealth VCC (Responsabile) fornisce la descrizione tecnica; valutazione e decisione spettano al Titolare.

## 1. Perché la DPIA
I rifornimenti e i transiti sono per mezzo, ma con l'ora, il luogo e l'assegnazione dei mezzi si risale a chi guidava: sono dati personali degli autisti, raccolti in modo sistematico e conservati fino a 5 anni. Il trattamento avviene nel rapporto di lavoro con sistemi tecnologici da cui può derivare un controllo a distanza. [Verificare l'elenco del Garante dei trattamenti soggetti a DPIA (provv. 11.10.2018, n. 467, doc. web n. 9058979, all. 1, punto 5) e, se le DPIA sulla geolocalizzazione o sulle presenze sono già fatte, valutare un documento unico.]

## 2. Descrizione del trattamento
- **Fonte:** il file CSV dell'emittente della carta carburante o del servizio di pedaggio, caricato dall'ufficio. Nessun collegamento automatico con l'emittente.
- **Dati dei rifornimenti:** data e ora, targa, prodotto, litri, imponibile e IVA, paese, impianto, numero del documento, ultime 4 cifre della carta.
- **Dati dei pedaggi:** data e ora, targa, entrata, uscita, classe, imponibile e IVA.
- **Non si importano:** nome dell'autista, PIN o codice dell'autista, chilometri digitati al rifornimento, numero completo della carta.
- **Dati ricavati:** costi e litri per mezzo e periodo, litri per 100 km con i chilometri dei viaggi, stima indicativa del rimborso dell'accisa sul gasolio per mezzo e trimestre.
- **Chi accede:** solo i ruoli dal responsabile in su; nessuna vista per autista; il consulente del lavoro non vede questi dati.
- **Conservazione:** fino alla fine del quinto anno successivo a quello della transazione, poi cancellazione automatica; l'annullamento di un'importazione la cancella prima, anche con la funzione disattivata.
- **Server:** nell'Unione europea, presso il Responsabile; nessun subresponsabile nuovo.

## 3. Liceità
- Base giuridica: [legittimo interesse al controllo dei costi per mezzo, art. 6, par. 1, lett. f GDPR — bilanciamento da documentare]. Il rimborso dell'accisa è facoltativo: la stima non è un obbligo di legge.
- Art. 4 L. 300/1970: [la carta carburante è uno strumento di lavoro (comma 2)? Il software che collega ora, luogo e assegnazione richiede l'accordo o l'autorizzazione del comma 1? — da valutare con un avvocato giuslavorista]. In ogni caso, per usare i dati nel rapporto di lavoro serve l'adeguata informazione del comma 3.
- Informativa agli autisti: artt. 13–14 GDPR, testo di partenza al punto 7.

## 4. Necessità e proporzionalità
- Lo scopo (costi per mezzo e stima dell'accisa) non richiede di sapere chi guidava: Rotta non ha un campo per l'autista e non mostra i dati per autista.
- Le ultime 4 cifre servono a riscontrare gli estratti dell'emittente; [se la carta è personale, valutare di non importare la colonna].
- Conservazione: i documenti fiscali sono le fatture elettroniche dei fornitori, conservate dal Titolare; in Rotta [valutare un termine più breve dei 5 anni se la stima dell'accisa non si usa].

## 5. Rischi e misure
| Rischio | Misure in Rotta | Misure del Titolare | Fatto |
|---|---|---|---|
| Uso per valutare o sanzionare gli autisti | nessuna vista per autista, nessun punteggio né confronto; i litri per 100 km sono per mezzo | istruzioni al personale; informativa che dichiara l'uso [___] | [ ] |
| Autista riconoscibile dalla carta personale | solo le ultime 4 cifre; il numero completo non è salvato né scritto nei log | [carte per mezzo, non per persona] | [ ] |
| Dati sull'autista nel file dell'emittente | le colonne con nome, PIN e chilometri digitati non si importano | caricare solo i file dell'emittente | [ ] |
| Accesso non necessario | solo dal responsabile in su; funzione spenta per impostazione predefinita, attivata dal titolare dell'account con password e codice TOTP | ruoli assegnati al minimo [___] | [ ] |
| Conservazione eccessiva | cancellazione automatica; annullamento dell'importazione anche a funzione spenta | [termine più breve, se deciso] | [ ] |
| Stima scambiata per una dichiarazione | avviso sulla stima, sul CSV e nell'accordo; termine solo indicativo | verifica del consulente | [ ] |
| Attacco esterno | separazione dei clienti, TOTP, argon2id, hosting UE, backup cifrati | — | [ ] |

## 6. Conclusione
Rischio residuo: [___] · Consultazione preventiva (art. 36): [sì/no] · Prossimo riesame: [data] · Firma del Titolare: [___]

## 7. Testo di partenza per l'informativa agli autisti
Carte carburante e pedaggi. [Titolare] importa in Rotta, dai file dell'emittente delle carte carburante e del servizio di pedaggio, i rifornimenti e i transiti dei mezzi aziendali (data e ora, targa, impianto o caselli di entrata e uscita, prodotto, litri, importi, ultime 4 cifre della carta). Non contengono il nome dell'autista, ma con i turni e l'assegnazione dei mezzi possono essere ricondotti a chi guidava. Finalità: controllo dei costi per mezzo e stima del rimborso dell'accisa sul gasolio. Base giuridica: [legittimo interesse al controllo dei costi, art. 6, par. 1, lett. f GDPR]. Uso nei confronti degli autisti: [non sono usati per valutare la prestazione né a fini disciplinari | sono usati per … con queste modalità e controlli: …]. Conservazione: fino alla fine del quinto anno successivo a quello della transazione. Responsabile del trattamento: Carbon Stealth VCC (Rotta), server nell'Unione europea. Diritti e contatti: [come nell'informativa generale].

Bozza — non costituisce consulenza legale; da rivedere con un avvocato.
