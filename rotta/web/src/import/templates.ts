/**
 * Пренасянето от друг софтуер (SPEC инв. 82): шаблоните и полетата по вид — същите като в сървъра
 * (src/domain/registry-import.ts; тестът tests/registry-import.test.ts ги сравнява).
 */
export const REGISTRY_TEMPLATES = {
  drivers: 'nome;cognome;telefono;lingua\n',
  vehicles: 'targa;descrizione;massa_kg;classe_euro\n',
  trailers: 'targa;descrizione\n',
  customers:
    'ragione_sociale;partita_iva;codice_fiscale;codice_sdi;pec;email;telefono;indirizzo;cap;citta;provincia;nazione\n',
} as const;

export const REGISTRY_FIELDS = {
  drivers: ['firstName', 'lastName', 'phone', 'locale'],
  vehicles: ['plate', 'description', 'massKg', 'euroClass'],
  trailers: ['plate', 'description'],
  customers: [
    'name',
    'vatNumber',
    'taxCode',
    'sdiCode',
    'pec',
    'email',
    'phone',
    'address',
    'postalCode',
    'city',
    'province',
    'country',
  ],
} as const;

export type RegistryKind = keyof typeof REGISTRY_FIELDS;
export type RegistryField = (typeof REGISTRY_FIELDS)[RegistryKind][number];
