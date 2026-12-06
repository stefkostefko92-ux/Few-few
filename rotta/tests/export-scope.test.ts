import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Пълнотата на износа по Data Act (SPEC инв. 27, 67): всеки модел с `companyId` или влиза в data.json, или е
 * изрично изключен с причина. Нов модел без решение чупи теста, преди да изпадне мълчаливо от износа.
 */

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
// Износът е разделен: заявките са в export-snapshot.ts, логото и архивът — в export-store.ts.
const source = ['export.ts', 'export-snapshot.ts', 'export-store.ts']
  .map((f) => readFileSync(new URL(`../src/services/${f}`, import.meta.url), 'utf8'))
  .join('\n');

/** Изключени нарочно: тайни за достъп, технически записи или данни, които износът вече носи иначе. */
const EXCLUDED: Record<string, string> = {
  ActivationCode: 'еднократен код за активиране на телефон (хеш на тайна)',
  OwnerInvite: 'поканата на собственика (хеш на тайна)',
  MemberInvite: 'неприета покана към чужд акаунт — данни на фирмата стават само след съгласието му',
  CustomerPortalLink: 'линкът на клиента е ключ за достъп (хеш на тайна)',
  ExportJob: 'записът на самия износ',
  SyncOp: 'ключовете за идемпотентност на синхронизацията',
  InvoiceCounter: 'броячът се извежда от фактурите в износа',
  CommessaCounter: 'броячът се извежда от commesse в износа',
  PalletVoucherCounter: 'броячът се извежда от ваучерите за палети в износа',
  SupportGrant: 'всеки достъп на поддръжката е в одита, който износът носи',
  Payment: 'абонаментът към доставчика, не данни от услугата; фактурите му клиентът вече има',
};

/** Влизат без тайното поле (т. 6.5 от условията): тайна за достъп в архива = превзет акаунт. */
const SECRET_FIELDS: Record<string, string> = {
  ApiKey: 'secretHash',
  WebhookEndpoint: 'secretEnc',
  SdiAccount: 'keyEnc',
};

/** Влизат чрез `include` на родителя. */
const NESTED: Record<string, string> = { InvoiceLine: 'lines' };

const companyModels = (): string[] => {
  const out: string[] = [];
  for (const block of schema.split(/\nmodel /).slice(1)) {
    const name = block.slice(0, block.indexOf(' '));
    const body = block.slice(0, block.indexOf('\n}'));
    if (/\n\s+companyId\s+String/.test(body)) out.push(name);
  }
  return out;
};

const accessor = (model: string) => model[0]!.toLowerCase() + model.slice(1);

test('27/67: всеки модел на фирмата е в износа или е изключен с причина', () => {
  const models = companyModels();
  assert.ok(models.length > 40, 'схемата е прочетена');
  const missing = models.filter((m) => {
    if (m in EXCLUDED) return false;
    if (m in NESTED) return !new RegExp(`include: \\{ ${NESTED[m]}:`).test(source);
    return !new RegExp(`db\\.${accessor(m)}\\.find(Many|Unique|First)`).test(source);
  });
  assert.deepEqual(missing, [], 'липсват в износа — добави ги или ги изключи с причина');
});

test('27/67: изключенията са истински модели на фирмата и не влизат в износа', () => {
  const models = new Set(companyModels());
  for (const m of Object.keys(EXCLUDED)) {
    assert.ok(models.has(m), `${m} вече не е модел на фирмата`);
    assert.doesNotMatch(
      source,
      new RegExp(`db\\.${accessor(m)}\\.findMany`),
      `${m} е изключен, а е в износа`,
    );
  }
});

test('67: моделите с тайни влизат без тайното поле', () => {
  for (const [m, field] of Object.entries(SECRET_FIELDS)) {
    const call = new RegExp(
      `db\\.${accessor(m)}\\.findMany\\(\\{[^)]*omit: \\{ ${field}: true \\}`,
    );
    assert.match(source, call, `${m} се изнася без ${field}`);
  }
});
