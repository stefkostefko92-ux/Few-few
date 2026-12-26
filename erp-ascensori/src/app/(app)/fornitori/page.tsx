"use client";

import EntityPage, { type EntityConfig } from "@/components/EntityPage";

const config: EntityConfig = {
  titolo: "Fornitori",
  singolare: "fornitore",
  genere: "m",
  descrizione:
    "Da chi si compra il materiale: il fornitore abituale di ogni articolo raggruppa la proposta di riordino",
  api: "/api/fornitori",
  cerca: "Cerca per ragione sociale, P. IVA…",
  colonne: [
    {
      chiave: "ragioneSociale",
      label: "Ragione sociale",
      className: "font-medium",
    },
    { chiave: "partitaIva", label: "P. IVA", className: "font-mono" },
    { chiave: "telefono", label: "Telefono" },
    { chiave: "email", label: "Email" },
    {
      chiave: "attivo",
      label: "Attivo",
      render: (r) => (r.attivo ? "Sì" : "No"),
    },
  ],
  campi: [
    {
      name: "ragioneSociale",
      label: "Ragione sociale",
      tipo: "text",
      richiesto: true,
    },
    { name: "partitaIva", label: "Partita IVA", tipo: "text" },
    { name: "email", label: "Email per gli ordini", tipo: "email" },
    { name: "pec", label: "PEC", tipo: "email" },
    { name: "telefono", label: "Telefono", tipo: "text" },
    { name: "indirizzo", label: "Indirizzo", tipo: "text" },
    { name: "note", label: "Note", tipo: "textarea", colSpan2: true },
    {
      name: "attivo",
      label: "Fornitore attivo (si può ordinare)",
      tipo: "checkbox",
      predefinito: true,
    },
  ],
};

export default function FornitoriPage() {
  return <EntityPage config={config} />;
}
