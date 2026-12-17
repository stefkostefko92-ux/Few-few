/**
 * Полетата на регистрите за пренасянето от друг софтуер (SPEC инв. 82): заглавието в шаблона и имената, с които
 * разпространени износи ги наричат (нормализирани с normHeader).
 */

export const REGISTRY_KINDS = ['drivers', 'vehicles', 'trailers', 'customers'] as const;
export type RegistryKind = (typeof REGISTRY_KINDS)[number];

export interface FieldDef {
  key: string;
  /** Заглавието в шаблона. */
  header: string;
  /** Нормализирани заглавия (виж normHeader), които значат това поле. */
  aliases: readonly string[];
  required?: true;
  prep?: (v: string) => string;
}

export const noSpaces = (v: string) => v.replace(/\s+/g, '');
const ITALY = new Set(['it', 'ita', 'italia', 'italy']);

const description: FieldDef = {
  key: 'description',
  header: 'descrizione',
  aliases: [
    'descrizione',
    'description',
    'desc',
    'marca',
    'modello',
    'model',
    'marcamodello',
    'tipo',
    'type',
  ],
};
const PLATE = ['targa', 'plate', 'numberplate', 'licenseplate', 'registration'];

/** „18.000“, „7500 kg“ → цифрите; друго остава, за да го хване схемата. */
const massPrep = (v: string): string => {
  const s = v.replace(/\s*kg$/i, '').replace(/\s+/g, '');
  return /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
};
const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
/** „Euro 6“, „EURO VI“, „euro6d-temp“, „5“ → `EURO6`, `EURO5`; друго остава, за да го хване схемата. */
const euroPrep = (v: string): string => {
  const s = v
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^EURO/, '');
  const m = /^(VI|IV|V|I{1,3}|[0-6])(?:[A-E](?:TEMP)?)?$/.exec(s);
  if (!m?.[1]) return v;
  return `EURO${ROMAN[m[1]] ?? m[1]}`;
};

export const FIELD_DEFS: { [K in RegistryKind]: readonly FieldDef[] } = {
  drivers: [
    {
      key: 'firstName',
      header: 'nome',
      aliases: ['nome', 'firstname', 'first', 'givenname'],
      required: true,
    },
    {
      key: 'lastName',
      header: 'cognome',
      aliases: ['cognome', 'lastname', 'surname', 'familyname'],
      required: true,
    },
    {
      key: 'phone',
      header: 'telefono',
      aliases: ['telefono', 'tel', 'cellulare', 'cell', 'mobile', 'phone', 'telephone', 'recapito'],
    },
    {
      key: 'locale',
      header: 'lingua',
      aliases: ['lingua', 'language', 'locale', 'lang'],
      prep: (v) => v.toLowerCase(),
    },
  ],
  vehicles: [
    {
      key: 'plate',
      header: 'targa',
      aliases: [
        ...PLATE,
        'targamezzo',
        'targamotrice',
        'targatrattore',
        'targaveicolo',
        'vehicleplate',
      ],
      required: true,
    },
    description,
    {
      key: 'massKg',
      header: 'massa_kg',
      aliases: [
        'massakg',
        'massa',
        'massacomplessiva',
        'massacomplessivakg',
        'ptt',
        'mtt',
        'pesocomplessivo',
        'masskg',
        'grossweight',
        'gvw',
      ],
      prep: massPrep,
    },
    {
      key: 'euroClass',
      header: 'classe_euro',
      aliases: [
        'classeeuro',
        'euro',
        'categoriaeuro',
        'classeambientale',
        'euroclass',
        'emissionclass',
      ],
      prep: euroPrep,
    },
  ],
  trailers: [
    {
      key: 'plate',
      header: 'targa',
      aliases: [...PLATE, 'targarimorchio', 'targasemirimorchio', 'trailerplate'],
      required: true,
    },
    description,
  ],
  customers: [
    {
      key: 'name',
      header: 'ragione_sociale',
      aliases: [
        'ragionesociale',
        'denominazione',
        'nome',
        'name',
        'cliente',
        'customer',
        'azienda',
        'company',
        'companyname',
        'intestazione',
      ],
      required: true,
    },
    {
      key: 'vatNumber',
      header: 'partita_iva',
      aliases: ['partitaiva', 'piva', 'pi', 'iva', 'vat', 'vatnumber', 'vatno', 'vatid'],
      prep: (v) => v.replace(/[\s.]/g, '').toUpperCase(),
    },
    {
      key: 'taxCode',
      header: 'codice_fiscale',
      aliases: ['codicefiscale', 'cf', 'codfiscale', 'codfisc', 'taxcode', 'fiscalcode'],
      prep: noSpaces,
    },
    {
      key: 'sdiCode',
      header: 'codice_sdi',
      aliases: [
        'codicesdi',
        'sdi',
        'codicedestinatario',
        'coddestinatario',
        'coddest',
        'codiceunivoco',
        'recipientcode',
      ],
      prep: noSpaces,
    },
    { key: 'pec', header: 'pec', aliases: ['pec', 'emailpec', 'indirizzopec', 'pecaddress'] },
    {
      key: 'email',
      header: 'email',
      aliases: ['email', 'mail', 'emailaddress', 'postaelettronica'],
    },
    {
      key: 'phone',
      header: 'telefono',
      aliases: ['telefono', 'tel', 'phone', 'telephone', 'cellulare'],
    },
    { key: 'address', header: 'indirizzo', aliases: ['indirizzo', 'via', 'address', 'street'] },
    {
      key: 'postalCode',
      header: 'cap',
      aliases: ['cap', 'postalcode', 'zip', 'zipcode', 'codicepostale', 'postcode'],
    },
    { key: 'city', header: 'citta', aliases: ['citta', 'comune', 'localita', 'city', 'town'] },
    { key: 'province', header: 'provincia', aliases: ['provincia', 'prov', 'pr', 'province'] },
    {
      key: 'country',
      header: 'nazione',
      aliases: ['nazione', 'paese', 'stato', 'country', 'nation'],
      prep: (v) => (ITALY.has(v.toLowerCase()) ? 'IT' : v),
    },
  ],
};

/** Ключовете на полетата по вид — редът е редът в шаблона. */
export const REGISTRY_FIELDS: { [K in RegistryKind]: readonly string[] } = {
  drivers: FIELD_DEFS.drivers.map((f) => f.key),
  vehicles: FIELD_DEFS.vehicles.map((f) => f.key),
  trailers: FIELD_DEFS.trailers.map((f) => f.key),
  customers: FIELD_DEFS.customers.map((f) => f.key),
};

/** Полето, на което се показва дубликатът. */
export const KEY_FIELD: { [K in RegistryKind]: string } = {
  drivers: 'lastName',
  vehicles: 'plate',
  trailers: 'plate',
  customers: 'name',
};

export const registryTemplate = (kind: RegistryKind): string =>
  `${FIELD_DEFS[kind].map((f) => f.header).join(';')}\n`;
