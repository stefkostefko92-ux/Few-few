'use strict';
// Срокът на nginx дневниците на panev е обещание в informativa: „i log del server web sono cancellati
// automaticamente dopo 15 giorni“ (site/data/i18n/{it,en,bg}/legal.mjs, раздел „Dati di navigazione“
// и „Conservazione“). Обещан срок без изпълнител е нарушение на чл. 5, ал. 1, б. „д“ GDPR. До
// 12.2026 изпълнител беше пакетният /etc/logrotate.d/nginx на Ubuntu (rotate 14 + notifempty): чужд
// файл, а при тих error.log ротация няма и старите IP-та остават без край (правният преглед, M3).
//
// Спецификация (приемни критерии):
//  1. vhost-ът пише в /var/log/nginx/panev/{access,error}.log: подпапка, която глобът на пакета
//     (/var/log/nginx/*.log) не хваща, затова няма „duplicate log entry“.
//  2. panev/deploy/logrotate.conf върти точно тези два файла: daily, ifempty (иначе maxage не важи
//     за тих error.log), rotate и maxage с ден резерв под обещанието (таймерът на logrotate закъснява).
//  3. firstaction трие всеки ден старите файлове от плоските пътища (/var/log/nginx/panev.*.log*),
//     щом минат срока: остатъците от преди преместването. Нищо друго в /var/log/nginx.
//  4. Числото в трите езика на informativa е едно и също и конфигът го спазва.
// Как стига до сървъра (autodeploy) — tools/vps/autodeploy-panev-logs.test.mjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const vhost = read('deploy/nginx/panev.conf');
const conf = read('deploy/logrotate.conf');
// Без коментарите: числата и пътищата се четат от директивите, не от обяснението до тях.
const directives = conf.replace(/#.*$/gm, '');

// Обещанието, прочетено от italiano (източникът), и същото число в EN и BG.
const PROMISE = {
  it: /log del server web sono cancellati automaticamente dopo (\d+) giorni/,
  en: /web server logs are deleted automatically after (\d+) days/,
  bg: /логовете на уеб сървъра се изтриват автоматично след (\d+) дни/,
};
const days = Object.fromEntries(Object.entries(PROMISE).map(([lang, re]) => {
  const m = read(`site/data/i18n/${lang}/legal.mjs`).match(re);
  assert.ok(m, `informativa (${lang}) обещава срок за дневниците на сървъра`);
  return [lang, Number(m[1])];
}));

const num = (name) => {
  const m = directives.match(new RegExp(`^\\s*${name}\\s+(\\d+)\\s*$`, 'm'));
  assert.ok(m, `logrotate.conf има „${name} N“`);
  return Number(m[1]);
};

test('informativa: един и същ срок за дневниците на трите езика', () => {
  assert.equal(days.en, days.it, 'EN = IT');
  assert.equal(days.bg, days.it, 'BG = IT');
});

test('vhost: дневниците са в подпапка, извън глоба на пакетния logrotate', () => {
  const logs = [...vhost.matchAll(/^\s*(access_log|error_log)\s+(\S+?)(?:\s+\S+)?;/gm)]
    .filter((m) => m[2] !== 'off')
    .map((m) => [m[1], m[2]]);
  assert.deepEqual(logs, [
    ['access_log', '/var/log/nginx/panev/access.log'],
    ['error_log', '/var/log/nginx/panev/error.log'],
  ]);
  // Пакетният глоб е /var/log/nginx/*.log — не влиза в поддиректории.
  for (const [, p] of logs) assert.notEqual(path.posix.dirname(p), '/var/log/nginx');
});

test('logrotate.conf върти точно пътищата от vhost-а', () => {
  const head = directives.slice(0, directives.indexOf('{'));
  const paths = head.split(/\s+/).filter(Boolean);
  assert.deepEqual(paths, ['/var/log/nginx/panev/access.log', '/var/log/nginx/panev/error.log']);
});

test('logrotate.conf: всеки ден, и при празен дневник — иначе maxage не стига до тихия error.log', () => {
  assert.match(directives, /^\s*daily\s*$/m);
  assert.match(directives, /^\s*ifempty\s*$/m);
  assert.doesNotMatch(directives, /^\s*notifempty\s*$/m);
  assert.doesNotMatch(directives, /^\s*(weekly|monthly|yearly|size|minsize|maxsize)\b/m);
  assert.match(directives, /^\s*create 0640 www-data adm\s*$/m);
});

test('logrotate.conf: най-старият запис е под обещания срок, с ден резерв', () => {
  // rotate N → текущият файл + N завъртени = N + 1 дни; резервът е за закъснението на таймера.
  assert.ok(num('rotate') + 1 <= days.it - 1, `rotate ${num('rotate')} + 1 ≤ ${days.it} − 1`);
  assert.ok(num('maxage') <= days.it - 1, `maxage ${num('maxage')} ≤ ${days.it} − 1`);
});

test('logrotate.conf: firstaction трие само старите плоски файлове на panev, щом минат срока', () => {
  const m = directives.match(/^\s*firstaction\s*$([\s\S]*?)^\s*endscript\s*$/m);
  assert.ok(m, 'има firstaction … endscript');
  const finds = m[1].trim().split('\n').map((l) => l.trim()).filter(Boolean);
  assert.equal(finds.length, 1, 'една команда');
  const cmd = finds[0];
  assert.match(cmd, /^find \/var\/log\/nginx -maxdepth 1 -type f /, 'само в /var/log/nginx, без поддиректории, само файлове');
  assert.match(cmd, /\\\( -name 'panev\.access\.log\*' -o -name 'panev\.error\.log\*' \\\)/, 'само дневниците на panev');
  const age = cmd.match(/-mtime \+(\d+) -delete \|\| echo '[^']+' >&2$/);
  // Ненулев firstaction спира ротацията на целия блок (logrotate 3.21) — чистенето не бива да спре срока.
  assert.ok(age, 'трие по възраст и при провал само пише в журнала (изходът е 0)');
  // -mtime +K = поне K + 1 пълни дни от последния запис.
  assert.ok(Number(age[1]) + 1 <= days.it - 1, `-mtime +${age[1]}: под ${days.it} дни, с ден резерв`);
});

test('logrotate.conf: postrotate не пада, когато nginx не върви или pid-ът е остарял', () => {
  const m = directives.match(/^\s*postrotate\s*$([\s\S]*?)^\s*endscript\s*$/m);
  assert.ok(m, 'има postrotate … endscript');
  // `[ -f pid ] && kill …` връща 1 без pid файл, а kill към мъртъв процес — също: logrotate.service е failed.
  assert.match(m[1], /^\s*\[ ! -f \/var\/run\/nginx\.pid \] \|\| kill -USR1 "\$\(cat \/var\/run\/nginx\.pid\)" \|\| echo '[^']+' >&2\s*$/);
  assert.match(directives, /^\s*sharedscripts\s*$/m, 'един сигнал за двата файла');
});

// Нов сървър: bootstrap слага новия vhost и пуска `nginx -t` преди първия деплой. Без подпапката
// `nginx -t` пада, а симлинкът в sites-enabled остава и чупи всеки reload на машината (ревю на
// VPS-аджията, 12.2026). Папката е root:adm 0755: на www-data е шаблонът на CVE-2016-1247.
const MKDIR = 'install -d -o root -g adm -m 0755 /var/log/nginx/panev';
test('bootstrap прави подпапката за дневниците преди първия `nginx -t`', () => {
  const sh = read('scripts/bootstrap-vps.sh');
  const mk = sh.indexOf(MKDIR);
  assert.ok(mk > 0, `bootstrap-vps.sh има „${MKDIR}“`);
  // Командата, не коментарът или текстът на предупреждение около нея.
  const run = sh.search(/^\s*(?:if\s+)?nginx -t\b/m);
  assert.ok(run > 0, 'bootstrap пуска nginx -t');
  assert.ok(mk < run, 'преди първия nginx -t');
  assert.doesNotMatch(sh, /install -d -o www-data[^\n]*\/var\/log\/nginx/);
});

test('DEPLOY.md §4: ръчното инсталиране прави подпапката преди `nginx -t`', () => {
  const md = read('DEPLOY.md');
  const s4 = md.slice(md.indexOf('## 4. nginx и TLS'), md.indexOf('## 4а.'));
  const mk = s4.indexOf(MKDIR);
  assert.ok(mk > 0, `§4 има „${MKDIR}“`);
  assert.ok(mk < s4.search(/^sudo nginx -t\b/m), 'преди nginx -t');
});
