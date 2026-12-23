import { z } from 'zod';
import { prisma } from '../db.js';
import { MINUTE } from '../time.js';
import { BRAND } from '../brand.js';
import { ID, ID_PATTERN } from '../ids.js';

/**
 * Глобалните настройки, които мастър акаунтът сменя без деплой. ЕДИНСТВЕНИЯТ списък: панелът рисува
 * формата от тук, кодът чете стойностите с `setting()`. Нова настройка = нов ред (стойност по
 * подразбиране + zod + описание на двата езика).
 */
export const SETTINGS = {
  'registration.enabled': {
    schema: z.boolean(),
    default: true,
    label: { bg: 'Регистрацията е отворена', en: 'Registration is open' },
    help: {
      bg: 'Действа само ако и REGISTRATION_OPEN=true на сървъра (правните текстове са публикувани).',
      en: 'Takes effect only if REGISTRATION_OPEN=true on the server (legal texts are published).',
    },
  },
  'issue.deadlineDays': {
    schema: z.number().int().min(1).max(30),
    default: 5,
    label: { bg: 'Срок за издаване (дни)', en: 'Issue deadline (days)' },
    help: {
      bg: 'Чл. 113, ал. 4 ЗДДС: 5 дни; от 01.07.2028 — 10 (ДВ, бр. 110 от 2026 г.).',
      en: 'Art. 113(4) of the VAT Act: 5 days; from 1 July 2028 — 10 (State Gazette No. 110 of 2026).',
    },
  },
  'issue.requireBankAccount': {
    schema: z.boolean(),
    default: false,
    label: { bg: 'Сметката е задължителен реквизит', en: 'Bank account is a required field' },
    help: {
      bg: 'Т. 16 на чл. 114, ал. 1 ЗДДС (ДВ, бр. 110 от 2026 г.) — в сила от 01.07.2028; включете тогава.',
      en: 'Art. 114(1)(16) of the VAT Act (State Gazette No. 110 of 2026) — in force from 1 July 2028; turn on then.',
    },
  },
  'issue.profile': {
    schema: z.enum(['en16931', 'peppol']),
    default: 'en16931' as 'en16931' | 'peppol',
    label: { bg: 'Профил на XML', en: 'XML profile' },
    help: {
      bg: 'en16931 — общият стандарт; peppol — с изискванията на Peppol BIS Billing 3.0.',
      en: 'en16931 — the core standard; peppol — with Peppol BIS Billing 3.0 requirements.',
    },
  },
  'documents.signature': {
    schema: z.string().max(200),
    default: BRAND.signature as string,
    label: {
      bg: 'Подпис на Фактурист във всеки документ',
      en: 'Fakturist signature on every document',
    },
    help: {
      bg: 'Последният ред на бележката в XML-а и долният ред на PDF-а. Празно — без подпис.',
      en: 'The last line of the XML note and the footer of the PDF. Empty — no signature.',
    },
  },
  'invites.firmDailyLimit': {
    schema: z.number().int().min(1).max(200),
    default: 20,
    label: {
      bg: 'Покани към собственици от една кантора на ден',
      en: 'Owner invitations per accounting firm per day',
    },
    help: {
      bg: 'Таван срещу злоупотреба с пощата: кантора праща най-много толкова покани за 24 часа.',
      en: 'A cap against mail abuse: one firm sends at most this many invitations in 24 hours.',
    },
  },
  'billing.supplierOrgId': {
    schema: z.union([z.literal(''), z.string().regex(ID)]),
    default: '',
    label: {
      bg: 'Фирмата, която издава фактурите за плановете',
      en: 'The company that issues plan invoices',
    },
    help: {
      bg: 'Id на организацията на Карбон Стелт във Фактурист (от „Технически данни“ в картата ѝ). Празно — поръчките на планове са спрени.',
      en: 'Id of the Carbon Stealth organisation in Fakturist (from “Technical data” on its card). Empty — plan orders are off.',
    },
  },
  'peppol.pilotOrgIds': {
    schema: z.union([
      z.literal(''),
      z.string().regex(new RegExp(`^${ID_PATTERN}(,${ID_PATTERN}){0,9}$`)),
    ]),
    default: '',
    label: {
      bg: 'Фирми за пробата на Peppol (преди пускането)',
      en: 'Companies for the Peppol trial (before launch)',
    },
    help: {
      bg: 'Id-та през запетая (до 10). Докато Peppol не е пуснат, само тези фирми го ползват и само в тестовата среда (acceptance) на точката за достъп — с тестови данни, не с реални клиенти.',
      en: 'Comma-separated ids (up to 10). Until Peppol is launched, only these companies use it and only in the access point’s test environment (acceptance) — with test data, not real customers.',
    },
  },
  'features.reviewOrgIds': {
    schema: z.union([
      z.literal(''),
      z.string().regex(new RegExp(`^${ID_PATTERN}(,${ID_PATTERN}){0,9}$`)),
    ]),
    default: '',
    label: {
      bg: 'Фирми за проверката на функциите преди пускане',
      en: 'Companies that check features before launch',
    },
    help: {
      bg: 'Id-та през запетая (до 10). Функциите „проверява се“ (данните за SAF-T, дневниците по ДДС) ползват само тези фирми — за да прекарат реални файлове през инструментите на НАП. Останалите клиенти ги виждат като „проверява се“.',
      en: 'Comma-separated ids (up to 10). Only these companies use the features marked “being checked” (SAF-T data, VAT ledgers) — to run real files through the NRA’s tools. Other customers see them as “being checked”.',
    },
  },
  'site.notice': {
    schema: z.string().max(300),
    default: '',
    label: { bg: 'Съобщение в приложението', en: 'In-app notice' },
    help: { bg: 'Празно — без съобщение.', en: 'Empty — no notice.' },
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;

let cache: { at: number; values: Map<string, unknown> } | null = null;

export function invalidateSettings(): void {
  cache = null;
}

async function load(): Promise<Map<string, unknown>> {
  if (cache && Date.now() - cache.at < MINUTE) return cache.values;
  const rows = await prisma.setting.findMany();
  const values = new Map<string, unknown>(rows.map((row) => [row.key, row.value]));
  cache = { at: Date.now(), values };
  return values;
}

/** Стойността от базата, ако минава схемата; иначе подразбиращата се (повредена стойност не чупи нищо). */
export async function setting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const values = await load();
  const definition = SETTINGS[key];
  const parsed = definition.schema.safeParse(values.get(key));
  return (parsed.success ? parsed.data : definition.default) as SettingValue<K>;
}
