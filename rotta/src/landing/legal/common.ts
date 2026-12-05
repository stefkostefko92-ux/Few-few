import { SUPPLIER } from '../../contract/supplier.js';

/**
 * The contract version the EN/BG translations were made from (SPEC inv. 88). A new `CONTRACT_VERSION` without a new
 * translation fails `tests/site.test.ts`, so the translated pages never drift from the binding Italian text.
 */
export const TRANSLATED_VERSION = '2026-12.5';

export const SUPPLIER_ADDRESS = {
  it: SUPPLIER.address,
  en: 'ul. Samuil 3, 2670 Bobov Dol (Kyustendil province), Bulgaria',
  bg: 'ул. „Самуил“ 3, 2670 Бобов дол (област Кюстендил), България',
} as const;

export const supplierLineEn = (): string =>
  `${SUPPLIER.name} (${SUPPLIER.nameBg}), a single-member company with variable capital under Bulgarian law, ` +
  `registered office at ${SUPPLIER_ADDRESS.en}, entered in the Bulgarian Commercial Register under UIC/EIK ` +
  `${SUPPLIER.eik}, VAT number ${SUPPLIER.vat}, email ${SUPPLIER.email}, telephone ${SUPPLIER.phone}`;

export const supplierLineBg = (): string =>
  `${SUPPLIER.name} (${SUPPLIER.nameBg}), еднолично дружество с променлив капитал по българското право, ` +
  `със седалище и адрес на управление ${SUPPLIER_ADDRESS.bg}, вписано в Търговския регистър с ЕИК ` +
  `${SUPPLIER.eik}, ДДС номер ${SUPPLIER.vat}, имейл ${SUPPLIER.email}, телефон ${SUPPLIER.phone}`;
