/** Avviso di modifica del contratto dal pannello master (SPEC inv. 110, art. 8.2 delle condizioni) — italiano. */
export const noticeIt = {
  'notice.title': 'Avviso di modifica del contratto',
  'notice.lead':
    'La nuova versione delle condizioni e dell’accordo art. 28 arriva per email al titolare di ogni azienda almeno 30 giorni prima di essere efficace (art. 8.2). Con l’avviso, pagamenti e inviti chiedono la nuova versione.',
  'notice.version': 'Versione nel codice: {version}',
  'notice.changes': 'Cosa cambia (testo dell’email):',
  'notice.noChanges':
    'Manca il riepilogo delle modifiche per questa versione: l’avviso non si può inviare.',
  'notice.effectiveOn': 'Efficace dal',
  'notice.effectiveHint': 'Almeno 30 giorni da oggi (ora italiana), al massimo 180.',
  'notice.send': 'Invia l’avviso',
  'notice.sent': 'Avviso inviato: le email partono in pochi minuti.',
  'notice.list': 'Avvisi inviati',
  'notice.item': 'Versione {version}, efficace dal {date}',
  'notice.counts': 'Inviate: {sent} · in attesa: {pending} · non inviate: {failed}',
  'notice.failed': 'Non inviate',
  'notice.err.NO_OWNER': 'nessun titolare attivo',
  'notice.err.SEND_FAILED': 'invio non riuscito',
  'notice.resend': 'Invia di nuovo',
  'notice.later': 'Inviate in ritardo: per loro la nuova versione vale da una data successiva',
  'notice.laterItem': '{company} — {email}: dal {date}',
  'notice.resent': 'Nuovo tentativo in corso: le email già inviate non partono di nuovo.',
  'notice.done': 'Per la versione {version} l’avviso è già stato inviato.',
  'notice.e.NOTICE_TOO_SOON': 'La data deve essere almeno 30 giorni da oggi.',
  'notice.e.NOTICE_TOO_LATE': 'La data non può superare 180 giorni da oggi.',
  'notice.e.NOTICE_EXISTS': 'Per questa versione l’avviso è già stato inviato.',
  'notice.e.SMTP_MISSING': 'Configura prima l’email (Integrazioni → SMTP).',
  'notice.e.CHANGES_MISSING': 'Manca il riepilogo delle modifiche per questa versione.',
  'notice.e.NOTICE_REQUIRED':
    'Per passare a un’altra versione serve prima l’avviso di modifica (art. 8.2).',
};
