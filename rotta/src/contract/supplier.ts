/**
 * Доставчикът в договора на Rotta (SPEC инв. 67) — същите данни като във Фактурист и Korpora
 * (`fakturist/src/company.ts`): Carbon Stealth VCC, ЕИК 208725180, Бобов дол. Само фирмени данни.
 */
export const SUPPLIER = {
  name: 'Carbon Stealth VCC',
  nameBg: 'Карбон Стелт ЕДПК',
  form: 'società unipersonale a capitale variabile di diritto bulgaro',
  address: 'ul. Samuil 3, 2670 Bobov Dol (provincia di Kyustendil), Bulgaria',
  eik: '208725180',
  vat: 'BG208725180',
  email: 'info@carbonstealth.eu',
  privacyEmail: 'privacy@carbonstealth.eu',
  phone: '+359 877 414 874',
  url: 'https://carbonstealth.eu',
} as const;

export const supplierLine = (): string =>
  `${SUPPLIER.name} (${SUPPLIER.nameBg}), ${SUPPLIER.form}, sede legale in ${SUPPLIER.address}, iscritta al ` +
  `Registro di commercio bulgaro con UIC/EIK ${SUPPLIER.eik}, partita IVA ${SUPPLIER.vat}, email ` +
  `${SUPPLIER.email}, telefono ${SUPPLIER.phone}`;
