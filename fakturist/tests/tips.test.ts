import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import { INTEGRATIONS } from '../src/admin/integration-defs.js';
import { ADMIN_RESOURCES } from '../src/admin/resources.js';
import { LOGO_POSITIONS, PDF_TEMPLATES } from '../src/documents/pdf-style.js';
import { FEATURES } from '../src/features.js';
import { hasKey, keysOf, LOCALES, translator } from '../src/i18n.js';
import { fieldKey, tipButton, tipKey } from '../src/http/tips.js';
import { ROOT } from '../src/paths.js';

/**
 * „До всяко нещо искам on hover ? с обяснение какво е и за какво служи“ (собственикът, 22.12.2026): всяко поле,
 * колона, секция, група полета и ред от описание в приложението, входа и мастър панела има „?“, а всяко „?“ —
 * обяснение на двата езика. Нов етикет без обяснение чупи теста.
 */
const VIEW_DIRS = ['app', 'admin', 'auth'];
const read = (path: string) => ({ path, source: readFileSync(join(ROOT, 'views', path), 'utf8') });
const inDir = (dir: string) =>
  readdirSync(join(ROOT, 'views', dir))
    .filter((name) => name.endsWith('.ejs'))
    .map((name) => read(`${dir}/${name}`));
const views = [
  ...VIEW_DIRS.flatMap(inDir),
  ...['partials/legal-accept.ejs', 'partials/news-popup.ejs', 'partials/app-head.ejs'].map(read),
];
const allViews = [...VIEW_DIRS, 'partials', 'site', 'errors'].flatMap(inDir);

/** Ключовете, дадени като низ: `tip('app.doc.price')`, `key: '…'` на заглавията, менютата и опашките. */
const literalKeys = new Map<string, string>();
for (const { path, source } of allViews) {
  for (const pattern of [
    /\btip\(\s*'([^']+)'\s*[,)]/g,
    /\bkey: '([a-z][\w-]*\.[^']+)'/g,
    // Полетата, които изгледът строи от списък [име, етикет, атрибути] (регистрация, контрагент).
    /\bfield\('\w+', '([^']+)'/g,
    ...(path === 'app/party-form.ejs' ? [/\['\w+', '((?:app|auth)\.[^']+)'/g] : []),
  ]) {
    for (const m of source.matchAll(pattern)) literalKeys.set(m[1]!, path);
  }
}

const FEATURE_CODES = FEATURES.map((f) => f.code);
const recordFields = ADMIN_RESOURCES.flatMap((resource) => {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === resource.model);
  assert.ok(model, resource.model);
  return model.fields
    .filter((f) => f.kind !== 'object' && !resource.hidden.includes(f.name))
    .map((f) => fieldKey(resource.slug, f.name));
});

/**
 * Ключовете с променлива част → всички стойности, които тя приема. Ново извикване с променлива в изгледите
 * чупи теста, докато не се впише тук: иначе липсващото обяснение би изчезнало тихо.
 */
const DYNAMIC: Record<string, readonly string[]> = {
  "'admin.groups.' + group": ['accounts', 'documents', 'billing', 'platform'],
  "'admin.panel.groups.' + g": ['access', 'issue', 'money', 'texts'],
  "'admin.panel.planBlocks.' + b.id": ['name', 'price', 'limits', 'shown'],
  "'admin.planFields.' + f.name": [
    'nameBg',
    'nameEn',
    'priceMonthly',
    'priceYearly',
    'perClientCompany',
    'includedClientCompanies',
    'maxUsers',
    'maxCompanies',
    'monthlyDocumentSoftLimit',
    'sortOrder',
  ],
  "'admin.planFields.' + name": ['highlighted', 'isPublic', 'isActive'],
  "'admin.integration.fields.' + item.code + '.' + f.name": Object.entries(INTEGRATIONS).flatMap(
    ([code, def]) => def.fields.map((f) => `${code}.${f.name}`),
  ),
  "'app.settings.profile.' + field": [
    'legalName',
    'vatNumber',
    'addressStreet',
    'addressCity',
    'postalCode',
    'iban',
    'bic',
    'bankName',
    'email',
    'phone',
  ],
  "'app.settings.templates.' + tpl + '.name'": PDF_TEMPLATES.map((tpl) => `${tpl}.name`),
  "'app.settings.positions.' + p": LOGO_POSITIONS,
  "'app.plan.meter.' + key": ['documents', 'users', 'clients'],
  "'app.plan.interval.' + interval": ['MONTH', 'YEAR'],
  "'features.' + f.code": FEATURE_CODES,
  "'features.' + featureOf[s.id]": FEATURE_CODES,
  "'features.groups.' + group": [...new Set(FEATURES.map((f) => f.group))],
  "'resources.' + i.slug": ADMIN_RESOURCES.map((r) => r.slug),
  "'site.plan.' + p.code": ['free', 'pro', 'business', 'firm', 'enterprise'],
  "'site.term.' + k": [
    ...new Set(
      allViews.flatMap(({ source }) =>
        [...source.matchAll(/terms: ([^)]*?) *\}(?:\[page\] \})?\) %>/g)].flatMap((m) =>
          [...m[1]!.matchAll(/'(\w+)'/g)].map((word) => word[1]!),
        ),
      ),
    ),
  ],
  "'site.home.rules.' + n + '.name'": [1, 2, 3, 4, 5].map((n) => `${n}.name`),
  "'site.home.security.' + n + '.name'": [1, 2, 3].map((n) => `${n}.name`),
  "'site.accountants.roles.' + r + '.name'": [
    'owner',
    'admin',
    'accountant',
    'issuer',
    'viewer',
  ].map((r) => `${r}.name`),
};
/** Ключът идва готов: от менютата, опашката, списъка с полета или регистъра — събран е по-горе. */
const READY_KEYS = ['i.key', 'row.key', 'h.key', 'key', 'label', 'n', 'name'];

const EXPLAINED = [
  ...literalKeys.keys(),
  ...recordFields,
  ...Object.entries(DYNAMIC).flatMap(([call, values]) => {
    const prefix = /^'([^']+)'/.exec(call)![1]!;
    return values.map((value) => prefix + value);
  }),
];

test('всяко „?“ има обяснение на български и английски', () => {
  const missing = new Set<string>();
  for (const key of EXPLAINED) {
    for (const locale of LOCALES) {
      if (!hasKey(locale, tipKey(key))) missing.add(`${locale} ${tipKey(key)}`);
    }
  }
  assert.deepEqual([...missing].sort(), [], `без обяснение: ${missing.size}`);
});

test('всяко „?“ с променлив ключ е вписано със стойностите си', () => {
  const unknown = allViews.flatMap(({ path, source }) =>
    [
      ...source.matchAll(
        /\btip\(\s*((?:'[^']*'|[\w.[\]]+)(?:\s*\+\s*(?:'[^']*'|[\w.[\]]+))*)\s*[,)]/g,
      ),
    ]
      .map((m) => m[1]!)
      .filter((call) => !/^'[^']*'$/.test(call))
      .filter((call) => !(call in DYNAMIC) && !READY_KEYS.includes(call))
      .map((call) => `${path}: ${call}`),
  );
  assert.deepEqual(unknown, []);
});

test('всеки етикет, колона, заглавие и група полета в изгледите има „?“ до себе си', () => {
  const without: string[] = [];
  const element =
    /<(label|th|h1|h2|h3|legend|dt)(?=[\s><])((?:<%[\s\S]*?%>|[^>])*)>([\s\S]*?)<\/\1>([\s\S]{0,60})/g;
  for (const { path, source } of views) {
    for (const m of source.matchAll(element)) {
      const [, tag, attributes, body, after] = m as unknown as [
        string,
        string,
        string,
        string,
        string,
      ];
      // Без видим текст (само за екранен четец) или без собствен ключ (име на фирма, номер на документ).
      if (/sr-only/.test(attributes) || (tag === 'th' && /sr-only/.test(body))) continue;
      if (!/<%[=-][^%]*\bt(?:Or)?\(/.test(body)) continue;
      // Новината си е обяснение: под заглавието ѝ стои целият текст.
      if (body.includes("'news.entries.'")) continue;
      const own = ['th', 'dt', 'legend'].includes(tag) ? body : after;
      if (!/<%-\s*tip\(/.test(own)) {
        const line = source.slice(0, m.index).split('\n').length;
        without.push(`${path}:${line} <${tag}> ${body.replace(/\s+/g, ' ').slice(0, 60)}`);
      }
    }
  }
  assert.deepEqual(without, []);
});

test('обясненията са кратки изречения, а не повторение на етикета; няма обяснение на нищо', () => {
  const problems: string[] = [];
  for (const locale of LOCALES) {
    const t = translator(locale);
    for (const key of keysOf(locale).filter((k) => k.startsWith('tips-'))) {
      const text = t(key);
      if (text.length < 25 || text.length > 320)
        problems.push(`${locale} ${key}: ${text.length} знака`);
      if (!/[.!?“”)]$/.test(text)) problems.push(`${locale} ${key}: без точка накрая`);
      if (locale === 'en' && /[а-я]{3}/i.test(text)) problems.push(`en ${key}: кирилица`);
    }
  }
  assert.deepEqual(problems, []);
});

test('бутонът: текстът е екраниран, името казва какво обяснява, без обяснение — празно', () => {
  assert.equal(tipButton('bg', 'няма.такъв.ключ'), '');
  const key = [...literalKeys.keys()].find((k) => hasKey('bg', tipKey(k)));
  if (!key) return;
  const html = tipButton('bg', key);
  assert.match(
    html,
    /^<button type="button" class="tip" data-tip="[^"<>]+" title="[^"<>]+" aria-label="Обяснение: /,
  );
});
