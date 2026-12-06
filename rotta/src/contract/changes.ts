/**
 * Какво се променя във всяка версия на договора (условия т. 8.2; SPEC инв. 110) — резюмето в писмото до
 * титулярите. Пише се на ръка при всяка нова версия и се преглежда от Правния Разбирач; тест пази, че действащата
 * `CONTRACT_VERSION` има запис. Обвързващ е италианският текст на договора, резюмето само насочва към членовете.
 */

export type NoticeLang = 'it' | 'en' | 'bg';
export const NOTICE_LANGS: readonly NoticeLang[] = ['it', 'en', 'bg'];

export type ContractChanges = Readonly<Record<NoticeLang, readonly string[]>>;

export const CONTRACT_CHANGES: Readonly<Record<string, ContractChanges>> = {
  '2026-12.6': {
    it: [
      'Funzioni facoltative (art. 8.3 delle condizioni; art. 12 dell’Allegato A): sono spente per impostazione predefinita e le attiva solo il titolare dell’account, con password e codice di verifica, accettando la versione in vigore. Finché non le attivi, i dati trattati non cambiano.',
      'Nuove funzioni facoltative, ciascuna descritta nell’Allegato A (finalità, dati, misure e conservazione): «Buoni pallet», «Carte carburante e pedaggi», «Arrivi stimati», «Telematica del veicolo» con Webfleet o Geotab (art. 7.6), «API e webhook», «Fatture elettroniche SdI» con il Provider SdI scelto dal Cliente (art. 7.4) e «Commesse da documenti» (art. 7.5).',
      'Nuovo sub-responsabile, solo con la funzione «Commesse da documenti»: Google Cloud EMEA Limited (Irlanda) — Vertex AI nella multi-regione UE (artt. 6 e 7 dell’Allegato A; art. 6.7 delle condizioni). L’art. 7 dell’Allegato A sui trasferimenti fuori dal SEE è riscritto di conseguenza.',
      'Utenti dell’ufficio: il servizio registra anche chi emette o registra un buono pallet e l’autore e l’ora delle verifiche ADR del viaggio (art. 3 dell’Allegato A).',
      'Esportazione dei dati (art. 6.5 delle condizioni): comprende anche la fonte delle posizioni (telefono o camion) e gli orari di arrivo stimati.',
      'Definizioni e prove (artt. 1.5 e 9.2 delle condizioni): chi è il «titolare dell’account»; il Fornitore conserva le accettazioni del Contratto e gli avvisi di modifica come questo.',
    ],
    en: [
      'Optional features (art. 8.3 of the terms; art. 12 of Annex A): they are off by default and only the account holder can turn them on, with password and verification code, by accepting the version in force. Until you turn them on, the data processed do not change.',
      'New optional features, each described in Annex A (purpose, data, measures and retention): “Buoni pallet”, “Carte carburante e pedaggi”, “Arrivi stimati”, “Telematica del veicolo” with Webfleet or Geotab (art. 7.6), “API e webhook”, “Fatture elettroniche SdI” with the SdI Provider chosen by the Customer (art. 7.4) and “Commesse da documenti” (art. 7.5).',
      'New sub-processor, only with the “Commesse da documenti” feature: Google Cloud EMEA Limited (Ireland) — Vertex AI in the EU multi-region (arts. 6 and 7 of Annex A; art. 6.7 of the terms). Art. 7 of Annex A on transfers outside the EEA is rewritten accordingly.',
      'Office users: the service also records who issues or records a pallet voucher and the author and time of the trip’s ADR checks (art. 3 of Annex A).',
      'Data export (art. 6.5 of the terms): it also includes the source of the positions (phone or truck) and the estimated arrival times.',
      'Definitions and evidence (arts. 1.5 and 9.2 of the terms): who the “account holder” is; the Supplier keeps the acceptances of the Contract and change notices such as this one.',
    ],
    bg: [
      'Функциите по избор (т. 8.3 от условията; чл. 12 от Приложение A): изключени са по подразбиране и ги включва само титулярят на акаунта, с парола и код за потвърждение, като приема действащата версия. Докато не ги включите, обработваните данни не се променят.',
      'Нови функции по избор, всяка описана в Приложение A (цел, данни, мерки и срок на съхранение): „Buoni pallet“, „Carte carburante e pedaggi“, „Arrivi stimati“, „Telematica del veicolo“ с Webfleet или Geotab (т. 7.6), „API e webhook“, „Fatture elettroniche SdI“ с доставчика за SdI, избран от Клиента (т. 7.4), и „Commesse da documenti“ (т. 7.5).',
      'Нов подизпълнител, само с функцията „Commesse da documenti“: Google Cloud EMEA Limited (Ирландия) — Vertex AI в многорегиона на ЕС (чл. 6 и 7 от Приложение A; т. 6.7 от условията). Чл. 7 от Приложение A за предаването извън ЕИП е пренаписан съответно.',
      'Потребителите в офиса: услугата записва и кой издава или вписва ваучер за палети, както и автора и часа на ADR проверките на курса (чл. 3 от Приложение A).',
      'Износът на данните (т. 6.5 от условията): включва и източника на позициите (телефон или камион) и очакваните часове на пристигане.',
      'Определения и доказателства (т. 1.5 и 9.2 от условията): кой е „титулярят на акаунта“; Доставчикът пази приеманията на Договора и известията за промяна като това.',
    ],
  },
};
