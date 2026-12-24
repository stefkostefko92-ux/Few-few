import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERROR_LOG_DAYS } from '../src/contract/retention.js';

/**
 * Обявеният срок на дневника на грешките (Приложение A, поверителността) има изпълнител: собствен logrotate файл
 * за собствена подпапка (SPEC инв. 88). Пакетният `/etc/logrotate.d/nginx` е чуждо решение и пропуска празните
 * дни (`notifempty`) — тогава старите архиви не се изместват и срокът няма край.
 */

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const vhost = read('deploy/nginx/rotta.carbonstealth.eu.conf');
const rotate = read('deploy/logrotate.conf');
const deploy = read('deploy/deploy.sh');
const LOG = '/var/log/nginx/rotta/error.log';
const directives = (src: string) =>
  src
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);

test('88: vhost-ът пише само критичните грешки в подпапката на Rotta, дневник на заявките няма', () => {
  const errorLogs = directives(vhost).filter((l) => l.startsWith('error_log'));
  const servers = directives(vhost).filter((l) => /^server\s*\{/.test(l)).length;
  assert.ok(servers > 0);
  assert.equal(errorLogs.length, servers, 'всеки server блок има свой error_log');
  for (const l of errorLogs) assert.equal(l, `error_log ${LOG} crit;`);
  const accessLogs = directives(vhost).filter((l) => l.startsWith('access_log'));
  assert.ok(accessLogs.length >= servers);
  for (const l of accessLogs) assert.equal(l, 'access_log off;');
});

test('88: ротацията изпълнява обещаните дни — всеки ден, и в празните дни', () => {
  const d = directives(rotate);
  // Подпапката не влиза в глоба на пакета (/var/log/nginx/*.log) — иначе „duplicate log entry“.
  assert.ok(d.includes(`${LOG} {`), 'пътят е този от vhost-а');
  assert.ok(
    !d.some((l) => /^\/var\/log\/nginx\/[^/]+\.log/.test(l)),
    'нищо право в /var/log/nginx/',
  );
  assert.ok(d.includes('daily'));
  assert.ok(
    d.includes('ifempty') && !d.includes('notifempty'),
    'празен ден също измества архивите',
  );
  const n = (key: string) => Number(d.find((l) => l.startsWith(`${key} `))?.split(/\s+/)[1]);
  // Ред от днес стои до 1 ден в error.log и още `rotate` дни в архивите; таймерът на logrotate закъснява до 1 час.
  assert.ok(n('rotate') + 1 < ERROR_LOG_DAYS, `rotate ${n('rotate')} + 1 ден < ${ERROR_LOG_DAYS}`);
  assert.ok(n('maxage') <= n('rotate'), 'maxage не удължава срока');
});

test('88: deploy.sh прави подпапката преди nginx -t и слага ротацията като /etc/logrotate.d/rotta', () => {
  const dir = deploy.indexOf('install -d -o www-data -g adm -m 0755 "$NGINX_LOG_DIR"');
  const check = deploy.indexOf('if nginx -t');
  assert.ok(dir > 0 && check > dir, 'подпапката е преди nginx -t');
  assert.match(deploy, /NGINX_LOG_DIR="\$\{ROTTA_NGINX_LOG_DIR:-\/var\/log\/nginx\/rotta\}"/);
  assert.match(deploy, /install -m 0644 "\$APP_DIR\/deploy\/logrotate\.conf" "\$LOGROTATE_FILE"/);
  assert.match(deploy, /LOGROTATE_FILE="\$\{ROTTA_LOGROTATE_FILE:-\/etc\/logrotate\.d\/rotta\}"/);
});
