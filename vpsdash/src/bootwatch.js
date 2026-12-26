// Безопасният рестарт: какво да се провери ПРЕДИ и какво не се е вдигнало СЛЕД.
//
// Рестартът на сървъра минаваше на доверие: след него човек обикаляше сайтовете
// един по един. Панелът си пази снимка на вървящото през десет минути. След
// рестарт (новото `boot_id` го казва, планиран или не) сравнява и изброява
// липсващото поименно.
//
// „Вървящо" е контейнер от Compose стек и услуга с автостарт. Временният контейнер
// и ръчно пуснатата услуга не се очаква да се върнат сами.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './exec.js';
import { listServices } from './services.js';

const STATE = 'bootwatch.json';
const SETTLE_SEC = 5 * 60; // толкова се вдигат ~20 стека; преди това не се съди
const DAY = 86400000;

// `docker compose run` носи името на стека, но е еднократен: рестартът не го връща.
export const parsePs = (stdout) =>
  stdout.split('\n').filter(Boolean).map((l) => {
    const [name, project, oneoff] = l.split('\t');
    return { name, project: oneoff === 'True' ? '' : project || '' };
  });

async function readMachine() {
  try {
    const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    const uptimeSec = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
    const [ps, svc] = await Promise.all([
      run('docker', ['ps', '--format', '{{.Names}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.oneoff"}}'], { timeout: 15000 }),
      listServices(),
    ]);
    // Липсващ docker (ENOENT) е „няма контейнери"; мълчащ — „не знам".
    const noDocker = !ps.ok && /ENOENT|not found/i.test(`${ps.error || ''}${ps.stderr || ''}`);
    return {
      boot,
      uptimeSec,
      containers: ps.ok ? parsePs(ps.stdout) : noDocker ? [] : null,
      units: svc.available ? svc.services.filter((s) => s.active === 'active' && s.sub === 'running').map((s) => ({ unit: s.unit, enabled: s.enabled })) : null,
    };
  } catch {
    return null;
  }
}

const running = (m) => [
  ...m.containers.filter((c) => c.project).map((c) => c.name),
  ...m.units.filter((u) => u.enabled === 'enabled').map((u) => u.unit),
];

export class BootWatch {
  constructor(stateDir, { read = readMachine } = {}) {
    this.file = path.join(stateDir, STATE);
    this.read = read;
    this.settling = false;
    this.unknown = false;
    this.dockerSilent = false;
    this.state = { boot: null, expected: [], after: null };
    try {
      this.state = { ...this.state, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      /* първо пускане */
    }
  }

  save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.state), { mode: 0o600 });
    } catch {
      /* следващата проверка ще опита пак */
    }
  }

  async tick(now = Date.now()) {
    const m = await this.read();
    this.unknown = !m || !m.containers || !m.units;
    // Машината е тръгнала отдавна, а Docker мълчи: сравнение няма, но това Е новината.
    this.dockerSilent = Boolean(m && !m.containers && this.state.boot && m.boot !== this.state.boot && m.uptimeSec >= SETTLE_SEC);
    if (this.unknown) return;
    const up = running(m);
    if (this.state.boot && m.boot !== this.state.boot) {
      // Нов живот на машината. Снимката отпреди стои, докато не стане какво да се
      // сравни: прясно вдигнат сървър има само половината контейнери.
      this.settling = m.uptimeSec < SETTLE_SEC;
      if (this.settling) return;
      this.state.after = { bootAt: now - m.uptimeSec * 1000, expected: this.state.expected, missing: [], total: this.state.expected.length };
      this.state.boot = m.boot;
    }
    this.settling = false;
    if (this.state.after) {
      const have = new Set(up);
      this.state.after.missing = this.state.after.expected.filter((x) => !have.has(x));
      this.state.after.checkedAt = now;
      // Ден по-късно невдигнатото вече е нечие решение, не последица от рестарта.
      if (now - this.state.after.bootAt > DAY) this.state.after.missing = [];
    }
    this.state.boot = m.boot;
    // Липсващото остава очаквано: втори рестарт иначе гаси алармата за него.
    this.state.expected = [...new Set([...up, ...(this.state.after?.missing || [])])];
    this.save();
  }

  status() {
    const a = this.state.after;
    return {
      watching: this.state.expected.length,
      settling: this.settling,
      unknown: this.unknown,
      bootAt: a?.bootAt || null,
      total: a?.total ?? null,
      missing: a?.missing || [],
    };
  }

  checks() {
    if (this.dockerSilent) {
      return [{
        key: 'reboot:docker',
        severity: 'critical',
        title: 'Docker не отговаря след рестарта',
        body: 'Машината е тръгнала, но нито един контейнер не може да се провери. Виж услугата docker в „Услуги“.',
        sustain: false,
        repeatEvery: 6 * 3600000,
      }];
    }
    const missing = this.state.after?.missing || [];
    if (!missing.length) return [];
    return [{
      key: 'reboot:missing',
      severity: 'critical',
      title: 'Не всичко се вдигна след рестарта',
      body: 'Тези контейнери и услуги вървяха преди рестарта, а сега ги няма. Пусни ги от „Машина“ → „Захранване“ или от секцията им.',
      detail: missing.slice(0, 30).join('\n'),
      sustain: false,
      repeatEvery: 6 * 3600000,
    }];
  }
}

// Преди рестарт: само това, което би направило рестарта загуба. `bad` иска човекът
// да спре; `warn` е за сведение.
export function rebootChecks({ jobs = [], backup = {}, missing = [], failed = [], offsite = {}, now = Date.now() }) {
  const out = [];
  const add = (id, level, text) => out.push({ id, level, text });

  const busy = jobs.filter((j) => !j.endedAt);
  if (busy.length) add('jobs', 'bad', `Върви задача: ${busy.map((j) => j.title).join(', ').slice(0, 200)}. Рестартът ще я прекъсне по средата.`);
  else add('jobs', 'ok', 'Няма вървящи задачи.');

  const age = backup.lastOkAt ? now - Date.parse(backup.lastOkAt) : Infinity;
  if (backup.lastResult && !backup.lastResult.ok) add('backup', 'bad', 'Последният нощен бекъп се провали. Първо го пусни наново от „Бекъпи“.');
  else if (age > 2 * DAY) add('backup', 'bad', 'Няма успешен бекъп от последните два дни. Първо го пусни от „Бекъпи“.');
  else if (missing.length) add('backup', 'bad', 'Има бази без пресен бекъп. Виж „Бекъпи по продукт“.');
  else add('backup', 'ok', 'Бекъпът е пресен и покрива всички намерени бази.');

  if (offsite.configured && !offsite.stale && !offsite.failed) add('offsite', 'ok', 'Копието извън сървъра е пресно.');
  else add('offsite', 'warn', offsite.unknown ? 'Не мога да проверя копието извън сървъра.' : offsite.configured ? 'Копието извън сървъра е старо или се е провалило.' : 'Няма копие извън сървъра.');

  if (failed === null) add('failed', 'warn', 'systemd не отговори: не знам има ли вече паднали услуги.');
  else if (failed.length) add('failed', 'warn', `Вече паднали услуги: ${failed.join(', ').slice(0, 300)}. Рестартът едва ли ще ги оправи.`);
  else add('failed', 'ok', 'Няма паднали услуги.');
  return out;
}
