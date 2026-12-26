import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractDocument, type Block } from '../src/contract/document.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';

/**
 * Приложение A и сервизът (SPEC инв. 94, 67): целта, връзката „проверка → намеса“, срокът, третите лица и
 * забраната по чл. 10 GDPR — на трите езика, с една и съща версия на договора.
 */

type Lang = 'it' | 'en' | 'bg';
const LANGS: Lang[] = ['it', 'en', 'bg'];

const dpa = (l: Lang): Block[] =>
  l === 'it'
    ? contractDocument({ kind: 'dpa', party: null, date: new Date() })
    : CONTRACT_TRANSLATIONS[l].dpa;
const text = (blocks: Block[]) =>
  blocks.map((b) => ('text' in b ? `${b.lead ?? ''} ${b.text}` : b.lines.join(' '))).join('\n');
const leads = (blocks: Block[]) => blocks.flatMap((b) => ('lead' in b && b.lead ? [b.lead] : []));

const WORDS: Record<
  Lang,
  {
    purpose: string;
    link: string;
    workshops: string;
    thirdParties: string;
    retention: string;
    disciplinary: string;
    art10: string;
  }
> = {
  it: {
    purpose: 'registro degli interventi di manutenzione su motrici e rimorchi',
    link: 'collegamento all’intervento di manutenzione creato dall’ufficio',
    workshops: 'Officine del Titolare:',
    thirdParties: 'Terzi (solo se il Titolare li carica):',
    retention: 'Interventi e foto sono conservati finché il Titolare non li cancella',
    disciplinary: 'art. 4, comma 3, L. 300/1970',
    art10: 'nelle descrizioni e nelle foto della manutenzione',
  },
  en: {
    purpose: 'register of maintenance jobs on tractors and trailers',
    link: 'link to the maintenance job created by the office',
    workshops: 'Controller’s workshops:',
    thirdParties: 'Third parties (only if the Controller uploads them):',
    retention: 'Jobs and photos are kept until the Controller deletes them',
    disciplinary: 'art. 4(3) of Law 300/1970',
    art10: 'in the descriptions and photos of maintenance jobs',
  },
  bg: {
    purpose: 'регистър на сервизните намеси по влекачи и ремаркета',
    link: 'връзката им със сервизната намеса, създадена от офиса',
    workshops: 'Сервизи на Администратора:',
    thirdParties: 'Трети лица (само ако Администраторът ги качи):',
    retention: 'Намесите и снимките се пазят, докато Администраторът не ги изтрие',
    disciplinary: 'чл. 4, ал. 3 от Закон 300/1970',
    art10: 'в описанията и снимките на сервизните намеси',
  },
};

for (const l of LANGS) {
  test(`94/67 (${l}): Приложение A покрива сервиза — цел, връзка със сигнала, срок, трети лица, чл. 10`, () => {
    const d = dpa(l);
    const all = text(d);
    const w = WORDS[l];
    assert.ok(all.includes(w.purpose), `${l}: целта в чл. 2`);
    assert.ok(all.includes(w.link), `${l}: връзката „проверка → намеса“ в чл. 3`);
    assert.ok(leads(d).includes(w.workshops), `${l}: сервизите като категория`);
    assert.ok(leads(d).includes(w.thirdParties), `${l}: третите лица в снимките`);
    assert.ok(all.includes(w.retention), `${l}: срокът на записите и снимките`);
    assert.ok(all.includes(w.disciplinary), `${l}: употребата спрямо шофьора иска информация`);
    assert.ok(all.includes(w.art10), `${l}: чл. 10 GDPR обхваща описанията и снимките`);
  });
}
