// Коя версия върви на живо и изостава ли от `main`.
//
// Кой комит е качен казва САМИЯТ архив (GitHub го вписва в него), а
// fetch-deploy.sh го записва до ref-а и часа. Дали има по-нова се пита GitHub: има
// ли в `main` комит, който пипа папката на продукта и не е вътре в качения.
// Общият брой комити не върши работа — в монорепо повечето са за друг продукт.
//
// Лимитът на GitHub без ключ е 60 заявки на час, затова резултатът се помни шест
// часа. Отговор, който не е дошъл, е „не знам", не „последна версия".
import fs from 'node:fs';
import path from 'node:path';
import { request } from 'node:https';

const REPO = 'stefkostefko92-ux/Few-few';
const REF_DIR = '/opt/few-few/shared/deploy-refs';
const TTL_MS = 6 * 3600000;
const SHA = /^[0-9a-f]{40}$/;
// Ключът на продукта → папката му в репото, където двете се различават.
const DIRS = {
  supremediscordbot: 'SupremeDiscordBot', nexus: 'Nexus', gaming: 'Gaming', fivem: 'FiveM',
  ospedali: 'ospedalitrasparenti', 'chatchat-staging': 'chatchat', minyor: 'Minyor', cspos: 'CSPos', ivan: 'Ivan',
};

export function readDeployed(dir = REF_DIR) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const key of names) {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(key)) continue;
    let line = '';
    try {
      line = fs.readFileSync(path.join(dir, key), 'utf8').split('\n')[0];
    } catch {
      continue;
    }
    const [ref, at, sha] = line.trim().split(/\s+/);
    if (!ref || !at) continue;
    out.push({ key, dir: DIRS[key] || key, ref: ref.slice(0, 200), at, sha: SHA.test(sha || '') ? sha : null });
  }
  return out;
}

function githubGet(p) {
  return new Promise((resolve, reject) => {
    const req = request(
      `https://api.github.com/repos/${REPO}${p}`,
      { headers: { 'user-agent': 'vps-dashboard', accept: 'application/vnd.github+json' }, timeout: 10000 },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          raw += c;
          if (raw.length > 4e6) req.destroy(new Error('твърде голям отговор'));
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw) });
          } catch {
            reject(new Error(`нечетим отговор (HTTP ${res.statusCode})`));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('GitHub не отговори навреме')));
    req.on('error', reject);
    req.end();
  });
}

export class Versions {
  constructor(stateDir, { dir = REF_DIR, get = githubGet } = {}) {
    this.file = path.join(stateDir, 'versions.json');
    this.dir = dir;
    this.get = get;
    this.state = { at: 0, latest: {}, contained: {}, error: null };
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
      /* без памет — пак работи */
    }
  }

  async ask(p) {
    const r = await this.get(p);
    if (r.status !== 200) throw new Error(r.status === 403 || r.status === 429 ? 'лимитът на GitHub е изчерпан, опитай след час' : `GitHub отговори с ${r.status}`);
    return r.body;
  }

  refreshIfOld(now = Date.now()) {
    return now - this.state.at < TTL_MS ? Promise.resolve() : this.refresh(now);
  }

  // Две отваряния наведнъж са една обиколка.
  refresh(now = Date.now()) {
    this.running ||= this.fetchAll(now).finally(() => (this.running = null));
    return this.running;
  }

  async fetchAll(now) {
    const latest = {};
    let error = null;
    for (const d of readDeployed(this.dir)) {
      try {
        if (!latest[d.dir]) {
          const [c] = await this.ask(`/commits?sha=main&per_page=1&path=${encodeURIComponent(d.dir)}`);
          // Заглавието е чужд текст: само първият ред, с таван.
          if (c && SHA.test(c.sha)) latest[d.dir] = { sha: c.sha, date: c.commit?.committer?.date || null, title: String(c.commit?.message || '').split('\n')[0].slice(0, 120) };
        }
        await this.compare(d.sha, latest[d.dir]?.sha);
      } catch (err) {
        error = String(err.message).slice(0, 200);
        break; // паднала мрежа или лимит → останалите ще паднат по същата причина
      }
    }
    // Провалът не изтрива наученото: старото „има по-нова" още е вярно.
    this.state = { at: now, latest: { ...this.state.latest, ...latest }, contained: this.state.contained, error };
    this.save();
  }

  async compare(deployed, latest) {
    if (!deployed || !latest || deployed === latest) return;
    const key = `${deployed}..${latest}`;
    if (key in this.state.contained) return; // двойка комити не си сменя отговора
    // Втората страница е без списъка с файлове: иначе отговорът е мегабайти.
    const r = await this.ask(`/compare/${deployed}...${latest}?per_page=1&page=2`);
    this.state.contained[key] = r.status === 'identical' || r.status === 'behind';
    const keys = Object.keys(this.state.contained);
    if (keys.length > 300) delete this.state.contained[keys[0]];
  }

  view() {
    const rows = readDeployed(this.dir).map((d) => {
      const latest = this.state.latest[d.dir] || null;
      let state = 'unknown';
      if (d.sha && latest) {
        const c = d.sha === latest.sha ? true : this.state.contained[`${d.sha}..${latest.sha}`];
        if (c !== undefined) state = c ? 'current' : 'behind';
      }
      return { ...d, latest, state };
    });
    const rank = { behind: 0, unknown: 1, current: 2 };
    rows.sort((a, b) => rank[a.state] - rank[b.state] || a.key.localeCompare(b.key));
    return { at: this.state.at || null, error: this.state.error, rows };
  }
}
