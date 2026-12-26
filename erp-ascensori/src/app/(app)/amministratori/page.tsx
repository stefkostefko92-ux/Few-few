"use client";

// Контрагентска и фискална страна: полетата влизат в XML фактурата.

import EntityPage, { type EntityConfig } from "@/components/EntityPage";
import { TIPO_AMMINISTRATORE, etichetta } from "@/lib/enum-labels";

const config: EntityConfig = {
  titolo: "Amministratori",
  singolare: "amministratore",
  genere: "m",
  descrizione:
    "Controparte contrattuale e fiscale: dati incompleti bloccano la fattura elettronica",
  api: "/api/amministratori",
  moduloAi: "amministratori",
  cerca: "Cerca per nome, ragione sociale, email…",
  colonne: [
    {
      chiave: "nome",
      label: "Nominativo",
      className: "font-medium",
      render: (r) => String(r.ragioneSociale ?? `${r.nome} ${r.cognome ?? ""}`),
    },
    {
      chiave: "tipo",
      label: "Tipo",
      render: (r) => etichetta(TIPO_AMMINISTRATORE, String(r.tipo)),
    },
    { chiave: "partitaIva", label: "P. IVA", className: "font-mono" },
    { chiave: "pec", label: "PEC" },
    { chiave: "telefono", label: "Telefono" },
    { chiave: "citta", label: "Città" },
  ],
  campi: [
    {
      name: "tipo",
      label: "Tipo",
      tipo: "select",
      predefinito: "PERSONA_FISICA",
      opzioni: [
        { value: "PERSONA_FISICA", label: "Persona fisica" },
        { value: "SOCIETA", label: "Società" },
      ],
    },
    { name: "nome", label: "Nome", tipo: "text", richiesto: true },
    { name: "cognome", label: "Cognome", tipo: "text" },
    { name: "ragioneSociale", label: "Ragione sociale", tipo: "text" },
    { name: "partitaIva", label: "Partita IVA", tipo: "text" },
    { name: "codiceFiscale", label: "Codice fiscale", tipo: "text" },
    { name: "pec", label: "PEC", tipo: "email" },
    { name: "email", label: "Email", tipo: "email" },
    { name: "telefono", label: "Telefono", tipo: "text" },
    { name: "indirizzo", label: "Indirizzo (sede legale)", tipo: "text" },
    { name: "citta", label: "Città", tipo: "text" },
    { name: "cap", label: "CAP", tipo: "text" },
    { name: "provincia", label: "Provincia (sigla)", tipo: "text" },
    {
      name: "codiceSdi",
      label: "Codice destinatario",
      tipo: "text",
      aiuto:
        "7 caratteri, per la fattura elettronica allo studio. Se manca, si usa 0000000: la fattura resta nel cassetto fiscale.",
    },
    {
      name: "abiAppoggio",
      label: "ABI banca d'appoggio",
      tipo: "text",
      aiuto: "5 cifre: la banca su cui presentare le Ri.Ba. Il conto non serve.",
    },
    { name: "cabAppoggio", label: "CAB banca d'appoggio", tipo: "text" },
    {
      name: "attivo",
      label: "Attivo",
      tipo: "checkbox",
      predefinito: true,
      aiuto:
        "Una scheda collegata a condomìni o documenti non si elimina: si disattiva, lo storico resta.",
    },
    { name: "note", label: "Note", tipo: "textarea", colSpan2: true },
  ],
};

export default function Pagina() {
  return <EntityPage config={config} />;
}
