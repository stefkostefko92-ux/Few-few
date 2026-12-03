import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portalView } from '../src/domain/portal-view.js';
import { renderPortalError, renderPortalHtml } from '../src/http/portal-html.js';
import { PORTAL_LANGS, PORTAL_TEXT, portalLang } from '../src/http/portal-text.js';
import { POD_TEXT } from '../src/services/pod-text.js';

/** Порталът на възложителя в трите езика (SPEC инв. 73): речник, избор на езика, превключвател, грешки. */

const leaves = (o: unknown, path = ''): [string, unknown][] =>
  typeof o === 'object' && o !== null
    ? Object.entries(o).flatMap(([k, v]) => leaves(v, `${path}${k}.`))
    : [[path, o]];

test('73: всеки текст на портала и на POD-а е в трите езика — еднакви ключове, нищо празно', () => {
  for (const dict of [PORTAL_TEXT, POD_TEXT]) {
    const keys = leaves(dict.it)
      .map(([k]) => k)
      .sort();
    for (const lang of PORTAL_LANGS) {
      const entries = leaves(dict[lang]);
      assert.deepEqual(entries.map(([k]) => k).sort(), keys, lang);
      for (const [k, v] of entries) assert.ok(typeof v === 'string' && v.trim(), `${lang}: ${k}`);
    }
  }
});

test('73: езикът — ?lang= пред Accept-Language, после it; непознатият се пренебрегва', () => {
  assert.equal(portalLang({ lang: 'bg' }, 'en-GB,en;q=0.9'), 'bg');
  assert.equal(portalLang({}, 'en-GB,en;q=0.9'), 'en');
  assert.equal(portalLang({ lang: 'fr' }, 'bg-BG'), 'bg');
  assert.equal(portalLang({ lang: ['en', 'bg'] }, undefined), 'it');
  assert.equal(portalLang({}, 'de-DE,fr'), 'it');
});

test('73: превключвателят — трите езика, текущият е отбелязан; линкът към POD носи езика', () => {
  const token = 'T'.repeat(43);
  const view = portalView(
    'c1',
    [
      {
        id: 't1',
        date: new Date('2026-12-02T00:00:00Z'),
        reference: null,
        status: 'COMPLETED',
        customerId: 'c1',
        stops: [
          {
            id: 's1',
            seq: 1,
            kind: 'DELIVERY',
            name: 'Magazzino',
            city: 'Modena',
            status: 'DONE',
            requiredAt: null,
            windowFrom: null,
            windowTo: null,
            completedAt: new Date('2026-12-02T09:00:00Z'),
            delayEtaAt: null,
            customerId: null,
          },
        ],
      },
    ],
    new Date('2026-12-02T10:00:00Z'),
  );
  const html = renderPortalHtml(view, {
    lang: 'en',
    nonce: 'n',
    token,
    company: 'Alfa',
    customer: 'Beta',
    color: null,
  });
  assert.match(html, /<a aria-current="true" lang="en">EN<\/a>/);
  assert.match(html, new RegExp(`href="/c/${token}\\?lang=it" hreflang="it" lang="it">IT</a>`));
  assert.match(html, new RegExp(`href="/c/${token}\\?lang=bg" hreflang="bg" lang="bg">BG</a>`));
  assert.match(html, new RegExp(`href="/c/${token}/pod/s1\\?lang=en"`));
  assert.match(html, /aria-label="Language"/);
});

test('73: невалиден линк и твърде много заявки — страница на езика на клиента, без скрипт', () => {
  const bg = renderPortalError('bg', 'notFound', 'n');
  assert.match(bg, /<html lang="bg">/);
  assert.match(bg, /Невалиден линк/);
  assert.match(renderPortalError('en', 'tooMany', 'n'), /Too many requests/);
  assert.match(renderPortalError('it', 'notFound', 'n'), /Link non valido/);
  assert.doesNotMatch(bg, /<script/);
});
