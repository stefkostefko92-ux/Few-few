/** La quota carburante in fattura (SPEC inv. 90; art. 83-bis c. 5-bis DL 112/2008) — italiano (le chiavi). */
export const fuelIt = {
  'fuel.period': 'T{q}/{y}',
  'fuel.class': 'Classe {cls}',
  'invoice.fuel.class': 'Classe MIT del veicolo',
  'invoice.fuel.classNone': 'Da scegliere',
  'invoice.fuel.OK': 'Di cui quota carburante {amount} ({pct}, classe {cls}, {period}).',
  'invoice.fuel.CONTRACT_UNKNOWN':
    'Quota carburante: in Rotta non è registrato un contratto di trasporto con questo cliente valido alla data del viaggio. Registralo in Clienti indicando se è in forma scritta.',
  'invoice.fuel.CLASS_UNKNOWN':
    'Quota carburante: scegli la classe del veicolo. Con un rimorchio, o senza massa del mezzo, Rotta non la deduce.',
  'invoice.fuel.MIT_MISSING':
    'Quota carburante: in Rotta manca il valore minimo MIT per la classe {cls}, {period} (non ancora pubblicato o non ancora inserito). Se emetti ora, la fattura esce senza la quota e non potrà essere modificata.',
  'invoice.fuel.recalc': 'La quota carburante si ricalcola quando salvi la bozza.',
  'invoice.fuel.issuedPending':
    'In alcune righe la quota carburante prevista dall’art. 83-bis, comma 5-bis, D.L. 112/2008 non è indicata. La fattura emessa non si modifica: valuta con il tuo consulente se e come integrarla.',
  'invoice.fuel.pendingLine': 'Quota carburante non indicata',
  'invoices.fuelPending': 'Carburante da completare',
  'invoices.onlyFuelPending': 'Solo carburante da completare',
  'invoices.noFuelPending': 'Nessuna fattura di quest’anno ha la quota carburante da completare.',
  'fleet.massKg': 'Massa complessiva a pieno carico (kg)',
  'fleet.massHint':
    'Dalla carta di circolazione. Decide la classe MIT della quota carburante in fattura. Per il trattore stradale la classe si sceglie in fattura.',
  'fleet.err.massKg': 'Un numero intero da 500 a 60.000.',
  'contracts.action': 'Contratto',
  'contracts.title': 'Contratti di trasporto con {name}',
  'contracts.lead':
    'Per le prestazioni di trasporto per conto di terzi effettuate dal 24/10/2026 con contratto in forma non scritta, l’art. 83-bis, comma 5-bis, D.L. 112/2008 (introdotto dal D.L. 193/2026, in corso di conversione) prevede che la fattura indichi distintamente la quota del corrispettivo risultante dai valori minimi pubblicati dal MIT. Il contratto privo anche di uno degli elementi dell’art. 6, comma 3, D.Lgs. 286/2005 si considera non stipulato in forma scritta (comma 6).',
  'contracts.empty':
    'Nessun contratto registrato: nelle fatture di questo cliente la quota carburante resta da completare.',
  'contracts.validFrom': 'Valido dal',
  'contracts.written': 'In forma scritta',
  'contracts.notWritten': 'Non scritto',
  'contracts.elements': 'Elementi presenti (art. 6 c. 3 D.Lgs. 286/2005)',
  'contracts.letter': 'Lettera {l}',
  'contracts.letters': 'Lettere: {list}',
  'contracts.noLetters': 'Nessuna lettera indicata',
  'contracts.missing':
    'Mancano le lettere {list}. Secondo l’art. 6, comma 6, D.Lgs. 286/2005 il contratto privo anche di uno degli elementi del comma 3 si considera non stipulato in forma scritta. Per i contratti anteriori al 24/10/2026 (lettera c-bis) valuta con il tuo consulente.',
  'contracts.markNotWritten': 'Segna come non scritto',
  'contracts.note': 'Nota (facoltativa)',
  'contracts.add': 'Registra il contratto',
  'contracts.delete': 'Elimina il contratto',
  'contracts.deleteConfirm':
    'Il contratto viene eliminato. Le bozze ricalcolano la quota carburante; le fatture emesse non cambiano.',
  'contracts.err.CONTRACT_EXISTS': 'Esiste già un contratto valido da questa data.',
  'contracts.hint':
    'Rotta registra la tua scelta e non giudica il contratto: in caso di dubbio chiedi al tuo consulente.',
  'master.tab.fuel': 'Carburante MIT',
  'mfuel.title':
    'Valori percentuali minimi e massimi di incidenza del carburante pubblicati dal MIT',
  'mfuel.lead':
    'Copia a mano i valori del MIT per trimestre e classe (art. 83-bis c. 5-bis DL 112/2008): Rotta non li scarica da solo. Le bozze li usano subito; le fatture emesse non cambiano.',
  'mfuel.year': 'Anno',
  'mfuel.quarter': 'Trimestre',
  'mfuel.class': 'Classe',
  'mfuel.min': 'Minima (%)',
  'mfuel.max': 'Massima (%)',
  'mfuel.source': 'Fonte (link https del MIT)',
  'mfuel.published': 'Pubblicata il',
  'mfuel.save': 'Salva il valore',
  'mfuel.saved': 'Valore salvato.',
  'mfuel.replaces': 'Per questo trimestre e classe c’è già un valore: lo sostituisci.',
  'mfuel.empty':
    'Nessun valore inserito: le fatture con contratto non scritto restano da completare.',
  'mfuel.delete': 'Elimina il valore',
  'mfuel.deleteConfirm':
    'Il valore viene eliminato. Le bozze tornano «da completare»; le fatture emesse non cambiano.',
  'mfuel.err.pct': 'Una percentuale da 0 a 100 con al massimo due decimali, per esempio 20,50.',
  'mfuel.err.order': 'La minima non può superare la massima.',
  'mfuel.err.url': 'Un link che inizia con https://',
  'mfuel.col.period': 'Periodo',
  'mfuel.col.range': 'Minima – massima',
  'mfuel.col.source': 'Fonte',
};
