// Оценка на сигурността — какво е нагласено ЗЛЕ на тази машина, подредено по
// това колко реално боли.
//
// Мисълта е като на Lynis, но нарочно тясна: вместо 200 проверки, които никой не
// изчита, тук стоят малкото, които при VPS с публичен IP наистина решават дали
// някой влиза. Всяка проверка носи КОНКРЕТНА команда за поправка — оценка без
// „ето как се оправя" е само чувство за вина.
//
// Оценката е ориентир, не сертификат: 100/100 не значи неуязвим сървър.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { run } from './exec.js';
import { plural } from './text.js';

const WEIGHTS = { critical: 25, high: 12, medium: 6, low: 2 };

// [път, най-широки допустими права]. Изнесено, за да е проверимо и за да се
// вижда с едно четене кое НЕ е в списъка.
export const PERM_TARGETS = [
  ['/etc/shadow', 0o640],
  ['/root/.ssh', 0o700],
  ['/root/.ssh/authorized_keys', 0o600],
  ['/etc/vps-dashboard/config.json', 0o600],
  // Прави се от самия saveConfig и съдържа СЪЩИТЕ тайни.
  ['/etc/vps-dashboard/config.json.bak', 0o600],
  // Паролата на десктопа — живее до compose файла в инсталационната папка.
  ['/opt/vps-dashboard/deploy/desktop/desktop' + '.env', 0o600],
  // Сесии, история, ключ за шифрования бекъп на панела.
  ['/var/lib/vps-dashboard', 0o700],
];

function grab(text, key) {
  return text.match(new RegExp(`^${key} (.+)$`, 'm'))?.[1] || null;
}

// SSH анализът е ИЗВАДЕН в чиста функция, за да е проверим без жив `sshd`.
// Входната врата е най-скъпото място за грешка — не бива да зависи от това
// дали някой е пуснал ръчно точния сценарий на точната машина.
export function sshFindings(out) {
  const findings = [];
  const add = (f) => findings.push(f);

    const rootLogin = grab(out, 'permitrootlogin');
    const passAuth = grab(out, 'passwordauthentication');
    const port = grab(out, 'port');
    if (passAuth === 'yes') {
      add({
        id: 'ssh-password',
        severity: 'critical',
        title: 'SSH приема пароли',
        why: 'Ботовете налучкват пароли денонощно. С ключове това просто не е възможно.',
        // „yes" е ВГРАДЕНОТО подразбиране на OpenSSH — коментиран ред в
        // sshd_config не го променя. На Ubuntu cloud образи често и
        // 50-cloud-init.conf го задава изрично. `Include` е най-отгоре и при sshd
        // печели ПЪРВАТА стойност, затова поправката е drop-in с име, което се
        // сортира преди 50-: задава стойността изрично И преди всеки друг.
        // Открито на живо — първо реших, че е cloud-init; grep показа само
        // коментирания ред. Съветът трябва да е верен и в двата случая.
        fix:
          'Сложи си ключ (ssh-copy-id). После: printf "PasswordAuthentication no\\nKbdInteractiveAuthentication no\\nMaxAuthTries 3\\n" ' +
          '> /etc/ssh/sshd_config.d/00-hardening.conf && sshd -t && systemctl reload ssh. ' +
          'Без изричен ред „yes" е вграденото подразбиране; името 00- гарантира, че печели преди всеки друг drop-in (напр. 50-cloud-init.conf).',
        // Изричното предупреждение е важно: изключено преди работещ ключ = заключен навън.
        note: 'Първо провери, че влизаш с ключ в ВТОРА сесия — иначе се заключваш отвън.',
      });
    }
    if (rootLogin === 'yes') {
      add({
        id: 'ssh-root',
        severity: 'high',
        title: 'SSH пуска root директно',
        why: 'Всеки бот знае името „root" — остава му само паролата/ключа. Отделен потребител + sudo оставя и следа кой какво е направил.',
        fix: '/etc/ssh/sshd_config: PermitRootLogin prohibit-password (или no)',
      });
    } else if (rootLogin === 'prohibit-password' || rootLogin === 'without-password') {
      // `without-password` е старият правопис на същото — `sshd -T` на Ubuntu
      // 24.04 го печата така. Открито от реален изход: панелът мълчеше за root,
      // защото не разпознаваше думата, а мълчание тук се чете като „наред".
      add({ id: 'ssh-root-key', severity: 'low', ok: true, title: 'root влиза само с ключ', why: 'Разумна настройка.', fix: '' });
    }
    // „PasswordAuthentication no" НЕ изключва паролите само по себе си.
    //
    // Това е най-скъпата заблуда в целия sshd конфиг: при `UsePAM yes` +
    // `KbdInteractiveAuthentication yes` паролата продължава да работи — просто
    // минава по друг път (клавиатурно-интерактивен, през PAM). Собственикът
    // чете „no" на реда за пароли и смята вратата за затворена, а ботовете
    // спокойно налучкват. Затова тежестта е КРИТИЧНА точно когато изглежда
    // безопасно: пароли „изключени" + отворен втори път.
    const kbd = grab(out, 'kbdinteractiveauthentication');
    const usePam = grab(out, 'usepam');
    if (kbd === 'yes' && usePam === 'yes') {
      add({
        id: 'ssh-kbdinteractive',
        severity: passAuth === 'no' ? 'critical' : 'high',
        title:
          passAuth === 'no'
            ? 'Паролите изглеждат изключени, но ВСЪЩНОСТ работят'
            : 'SSH приема пароли и по втори път (клавиатурно-интерактивен)',
        why:
          'При `UsePAM yes` клавиатурно-интерактивната автентикация пуска парола независимо от ' +
          '`PasswordAuthentication no`. Тоест редът, който четеш като „затворено", не затваря нищо — ' +
          'а точно това е случаят, в който никой не проверява повторно.',
        fix: '/etc/ssh/sshd_config: KbdInteractiveAuthentication no; после `sshd -T | grep -i kbd` за проверка; systemctl restart ssh',
        note: 'Провери в ВТОРА сесия, че ключът ти още работи, преди да затвориш първата.',
      });
    }
    if (grab(out, 'permitemptypasswords') === 'yes') {
      add({
        id: 'ssh-empty-pass',
        severity: 'critical',
        title: 'SSH допуска ПРАЗНИ пароли',
        why: 'Акаунт без парола става вход без никакво доказателство за самоличност.',
        fix: '/etc/ssh/sshd_config: PermitEmptyPasswords no; systemctl restart ssh',
      });
    }
    const maxTries = Number(grab(out, 'maxauthtries'));
    if (Number.isFinite(maxTries) && maxTries > 3) {
      add({
        id: 'ssh-maxauthtries',
        severity: 'low',
        title: `SSH позволява ${maxTries} опита на връзка`,
        why:
          'Всяка връзка дава толкова опита, преди да я затвори — тоест таванът умножава скоростта на ' +
          'налучкване. При вход само с ключ 3 са повече от достатъчно.',
        fix: '/etc/ssh/sshd_config: MaxAuthTries 3',
      });
    }
    if (!grab(out, 'allowusers') && !grab(out, 'allowgroups')) {
      add({
        id: 'ssh-allowusers',
        severity: 'low',
        title: 'SSH няма списък с разрешени потребители',
        why:
          'Без `AllowUsers`/`AllowGroups` всеки съществуващ акаунт е потенциален вход — включително ' +
          'служебен, създаден от пакет, за който никой не се сеща.',
        fix: '/etc/ssh/sshd_config: AllowUsers <твоят потребител>; провери в ВТОРА сесия преди рестарт.',
      });
    }
    if (port === '22') {
      add({
        id: 'ssh-port',
        severity: 'low',
        title: 'SSH е на порт 22',
        why: 'Не е дупка — само шум. Друг порт маха 99% от автоматичните опити от журнала.',
        fix: '/etc/ssh/sshd_config: Port <друг>; отвори го в ufw ПРЕДИ рестарта.',
      });
  }
  return findings;
}

// Оценката гледаше цялата машина и подминаваше САМИЯ панел.
//
// Това е сляпото петно на всеки одитор: проверява каквото управлява, не себе си.
// А панелът е услугата с най-много права на тази машина — негова слаба
// настройка тежи повече от всяка друга находка тук.
//
// Чиста функция, за да е проверима без жива инсталация.
const GUESSABLE_USERS = new Set(['admin', 'administrator', 'root', 'user', 'vps', 'panel', 'test']);

export function panelFindings(cfg = {}) {
  const findings = [];
  const add = (f) => findings.push(f);

  if (!cfg.totp?.enabled) {
    add({
      id: 'panel-no-2fa',
      severity: 'critical',
      title: 'Панелът е без втори фактор',
      why:
        'Панелът дава root над машината. С една парола цялата защита виси на това дали тя някога е ' +
        'изтичала другаде — а хората преизползват пароли.',
      fix: 'Секция „Сигурност“ → включи 2FA и ЗАПИШИ резервните кодове извън машината.',
    });
  } else {
    const left = (cfg.totp.recoveryHashes || []).length;
    if (left === 0) {
      add({
        id: 'panel-no-recovery',
        severity: 'high',
        title: 'Няма нито един резервен код за 2FA',
        why: 'Загубен или изтрит телефон значи заключен си извън собствения си сървър — остава само SSH.',
        fix: 'Секция „Сигурност“ → издай нови резервни кодове и ги запиши ИЗВЪН машината.',
      });
    } else if (left <= 2) {
      add({
        id: 'panel-low-recovery',
        severity: 'low',
        title: `Остават само ${left} резервни кода`,
        why: 'Всеки е еднократен. Свършат ли, връщането след загубен телефон минава само през SSH.',
        fix: 'Издай нов комплект, докато още имаш достъп.',
      });
    }
  }

  if (GUESSABLE_USERS.has(String(cfg.adminUser || '').toLowerCase())) {
    add({
      id: 'panel-default-user',
      severity: cfg.totp?.enabled ? 'low' : 'medium',
      title: `Потребителското име „${cfg.adminUser}“ е първото, което ботовете пробват`,
      why:
        'Не е дупка сама по себе си — името не е тайна. Но е безплатна половина от задачата: ' +
        'налучкването започва оттам, а с непознато име всеки опит губи и втори неизвестен. ' +
        (cfg.totp?.enabled ? 'С включено 2FA тежестта е малка.' : 'Без 2FA това е реален риск.'),
      fix: 'Смени `adminUser` в конфига и рестартирай панела. Влез в ВТОРИ браузър, преди да затвориш текущата сесия.',
    });
  }

  const ttl = Number(cfg.sessionTtlHours);
  if (Number.isFinite(ttl) && ttl > 24) {
    add({
      id: 'panel-long-session',
      severity: 'low',
      title: `Сесията живее до ${plural(ttl, 'час', 'часа')}`,
      why: 'Открадната бисквитка важи толкова. Дълъг таван превръща еднократен пропуск в дълготраен достъп.',
      fix: '`sessionTtlHours` до 12–24.',
    });
  }
  const idle = Number(cfg.idleMinutes);
  if (Number.isFinite(idle) && idle > 60) {
    add({
      id: 'panel-long-idle',
      severity: 'low',
      title: `Забравена сесия остава жива ${plural(idle, 'минута', 'минути')}`,
      why: 'Отворен таб на чужд или общ компютър е root shell през цялото това време.',
      fix: '`idleMinutes` до 30–60.',
    });
  }

  // Общият жетон между възлите дава пълен достъп „user: peer". Къс жетон се
  // налучква; тук няма как да проверим ентропията, но дължината е долна граница.
  const pt = String(cfg.peerToken || '');
  if (pt && pt.length < 32) {
    add({
      id: 'panel-weak-peertoken',
      severity: 'high',
      title: 'Жетонът към другия възел е къс',
      why: `${pt.length} знака. Този жетон дава достъп до панела — къс жетон се налучква, а лимитерът само забавя.`,
      fix: 'Издай нов от 48+ случайни знака и го смени и на ДВАТА възела.',
    });
  }

  // Пълният обхват е съзнателен избор (управление на двата VPS от един панел),
  // но трябва да стои пред очите: той свързва съдбата на двете машини.
  if (cfg.peerScope === 'full' && cfg.peerToken) {
    add({
      id: 'panel-peer-full',
      severity: 'medium',
      title: 'Съседът има пълен контрол над тази машина',
      why: 'Който държи другия панел (сесия + парола там), има терминал, деплой и файлове и тук. Компрометиран съсед = root и на този възел.',
      fix: 'Дръж 2FA и sudo включени и на ДВАТА възела; ако не управляваш оттам — „Достъп“ → „Достъп на съседа“ → „само четене“.',
    });
  }

  if ((cfg.peers || []).length && !cfg.auditShip?.enabled) {
    add({
      id: 'panel-no-auditship',
      severity: 'low',
      title: 'Одитът не се копира към другия възел',
      why:
        'Има съсед, но дневникът стои само тук. Вземе ли някой root, локалният одит е негов — ' +
        'копието отвън е единственото, което оцелява.',
      fix: 'Включи `auditShip.enabled` в конфига.',
    });
  }

  return findings;
}

// Копие ИЗВЪН машината. Дълго то идваше даром от втория VPS (изнасяне към съседа)
// — и при смяната на двата сървъра с един изчезна БЕЗ нито една аларма: нощният
// дъмп продължава да минава, възрастта е наред, всичко е зелено, а умре ли дискът
// (или вземе ли някой root), бекъпът си отива заедно с данните. Чиста функция:
// `restic` е отделен вход, за да се тества без файловата система.
export function offsiteFindings(cfg = {}, { restic = false, offsite = false } = {}) {
  const viaPeer = (cfg.peers || []).length > 0 && Boolean(cfg.backups?.offsite?.enabled);
  if (viaPeer || restic || offsite) return [];
  return [{
    id: 'backup-no-offsite',
    severity: 'high',
    title: 'Бекъпите живеят само на тази машина',
    why: 'Няма нито съсед, към който да се изнася копие, нито restic хранилище. Умре ли дискът — или вземе ли някой root — бекъпът си отива заедно с данните. 3-2-1 иска поне едно копие ИЗВЪН машината.',
    fix: 'Хранилище в ЕС (напр. Hetzner Storage Box) + restic: `RESTIC_REPOSITORY` и `RESTIC_PASSWORD` в /etc/vps-dashboard/restic.env (mode 600), после „Бекъпи“ → restic бекъп и проверка. Или втори сървър като съсед с включено изнасяне.',
  }];
}

export async function posture(cfg = {}) {
  const findings = [];
  const add = (f) => findings.push(f);

  // Самият панел ПЪРВИ: най-правата услуга на машината.
  for (const f of panelFindings(cfg)) add(f);
  for (const f of offsiteFindings(cfg, { restic: fs.existsSync('/etc/vps-dashboard/restic.env'), offsite: fs.existsSync('/etc/offsite-backup.env') })) add(f);

  const [sshd, ufw, unattended, listen, f2b, sudoers, passwd] = await Promise.all([
    run('sshd', ['-T'], { timeout: 10000 }),
    run('ufw', ['status'], { timeout: 8000 }),
    run('systemctl', ['is-enabled', 'unattended-upgrades'], { timeout: 8000 }),
    run('ss', ['-tlnpH'], { timeout: 8000 }),
    run('fail2ban-client', ['status'], { timeout: 8000 }),
    run('grep', ['-rh', 'NOPASSWD', '/etc/sudoers', '/etc/sudoers.d/'], { timeout: 8000 }),
    run('awk', ['-F:', '($2 == "" ) { print $1 }', '/etc/shadow'], { timeout: 8000 }),
  ]);

  // ── SSH: входната врата ────────────────────────────────────────────────────
  if (sshd.ok) {
    for (const f of sshFindings(sshd.stdout)) add(f);
  } else {
    add({ id: 'ssh-unknown', severity: 'medium', title: 'SSH конфигът не можа да се прочете', why: '`sshd -T` не върна нищо — не знаем как е нагласена входната врата.', fix: 'Пусни `sshd -T` на сървъра и виж грешката.' });
  }

  // ── Firewall ───────────────────────────────────────────────────────────────
  if (!ufw.ok) {
    add({ id: 'ufw-missing', severity: 'high', title: 'Няма ufw', why: 'Без защитна стена всяка услуга, която случайно се върже на 0.0.0.0, е публична.', fix: 'apt install ufw && ufw allow OpenSSH && ufw enable' });
  } else if (/Status:\s*inactive/i.test(ufw.stdout)) {
    add({ id: 'ufw-inactive', severity: 'high', title: 'Защитната стена е изключена', why: 'Същото — всеки отворен порт е достъпен отвън.', fix: 'ufw allow OpenSSH && ufw enable  (първо SSH, после enable!)' });
  } else {
    add({ id: 'ufw-ok', severity: 'low', ok: true, title: 'Защитната стена работи', why: '', fix: '' });
  }

  // ── Автоматични кръпки за сигурност ────────────────────────────────────────
  if (!unattended.ok || !/enabled/.test(unattended.stdout)) {
    add({
      id: 'unattended',
      severity: 'high',
      title: 'Няма автоматични ъпдейти за сигурност',
      why: 'Повечето пробиви минават през дупка, за която кръпка е излязла преди месеци. Ръчното „ще го направя утре" е измама.',
      fix: 'apt install unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades',
    });
  } else {
    add({ id: 'unattended-ok', severity: 'low', ok: true, title: 'Кръпките за сигурност се слагат автоматично', why: '', fix: '' });
  }

  // ── Услуги, вързани на всички интерфейси ───────────────────────────────────
  const exposed = [];
  if (listen.ok) {
    for (const line of listen.stdout.split('\n')) {
      const f = line.trim().split(/\s+/);
      if (f.length < 4) continue;
      const local = f[3];
      const proc = line.match(/users:\(\("([^"]+)"/)?.[1] || '?';
      // 0.0.0.0 / [::] значи „всеки интерфейс" — 127.0.0.1 е безопасно.
      if (/^(0\.0\.0\.0|\*|\[::\]):/.test(local)) exposed.push({ local, proc });
    }
  }
  const notExpected = exposed.filter((e) => !/^(ssh|sshd|nginx|caddy|systemd-resolve)$/.test(e.proc));
  if (notExpected.length) {
    add({
      id: 'exposed-ports',
      severity: 'high',
      title: `${plural(notExpected.length, 'услуга', 'услуги')} слушат на всички интерфейси`,
      // Данните (процес на адрес) са ОТДЕЛНО поле: слепени с изречението, те правят
      // шаблон, който се мени с всяка машина, и преводът не съвпада никога.
      why: 'Приложение, вързано на 0.0.0.0, е достъпно отвън дори да мислиш, че е зад Nginx.',
      where: notExpected.map((e) => `${e.proc} на ${e.local}`).join(', '),
      fix: 'Върни ги на 127.0.0.1 (в конфига на приложението/compose: „127.0.0.1:3000:3000") и ги пускай само през reverse proxy.',
    });
  }

  // ── fail2ban ───────────────────────────────────────────────────────────────
  if (!f2b.ok) {
    add({ id: 'fail2ban', severity: 'medium', title: 'Няма fail2ban', why: 'Не е задължителен при SSH само с ключове, но реже шума и блокира упорити скенери.', fix: 'apt install fail2ban && systemctl enable --now fail2ban' });
  } else {
    add({ id: 'fail2ban-ok', severity: 'low', ok: true, title: 'fail2ban работи', why: '', fix: '' });
  }

  // ── sudo без парола ────────────────────────────────────────────────────────
  if (sudoers.ok && sudoers.stdout.trim()) {
    const lines = sudoers.stdout.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
    if (lines.length) {
      add({
        id: 'nopasswd',
        severity: 'medium',
        title: 'Има sudo без парола (NOPASSWD)',
        why: `${plural(lines.length, 'правило', 'правила')}. Всеки процес на този потребител става root без нито едно доказване.`,
        fix: 'Прегледай /etc/sudoers.d/ и махни NOPASSWD, където не е нужно (typично остава само за конкретна команда).',
      });
    }
  }

  // ── Празни пароли ──────────────────────────────────────────────────────────
  if (passwd.ok && passwd.stdout.trim()) {
    add({
      id: 'empty-password',
      severity: 'critical',
      title: 'Има акаунт с ПРАЗНА парола',
      why: `Засегнати: ${passwd.stdout.trim().split('\n').join(', ')}. Това е вход без нищо.`,
      fix: 'passwd -l <потребител>  (или задай парола)',
    });
  }

  // ── Права на чувствителни файлове ──────────────────────────────────────────
  // Списъкът беше НЕПЪЛЕН по най-неприятния начин: пазеше `config.json`, а
  // подминаваше три файла със СЪЩИТЕ тайни. Резервното копие (`config.json.bak`,
  // което самият `saveConfig` прави) носи `passwordHash`, `sessionSecret` и
  // `peerToken` дума по дума; файлът с паролата на десктопа — нея; папката на
  // състоянието — сесиите и ключа за бекъпа. Да пазиш оригинала и да оставиш
  // копието му отворено е защита само на вид.
  for (const [file, maxMode] of PERM_TARGETS) {
    try {
      const st = fs.statSync(file);
      const mode = st.mode & 0o777;
      if (mode & ~maxMode & 0o777) {
        add({
          id: `perm-${path.basename(file)}`,
          severity: file === '/etc/shadow' ? 'critical' : 'high',
          title: `Твърде широки права: ${file}`,
          why: `Сега 0${mode.toString(8)}, очаквано най-много 0${maxMode.toString(8)}. Всеки на машината го чете.`,
          fix: `chmod 0${maxMode.toString(8)} ${file}`,
        });
      }
    } catch {
      /* липсващият файл не е находка */
    }
  }

  const problems = findings.filter((f) => !f.ok);
  const lost = problems.reduce((sum, f) => sum + (WEIGHTS[f.severity] || 0), 0);
  const score = Math.max(0, 100 - lost);
  return {
    score,
    grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F',
    checks: findings.length,
    problems: problems.sort((a, b) => WEIGHTS[b.severity] - WEIGHTS[a.severity]),
    good: findings.filter((f) => f.ok),
    note: 'Оценката е ориентир, не сертификат. Покрива входните точки, които при публичен VPS най-често решават изхода — не заменя пълен одит.',
  };
}

// ── Отпечатък на /etc: „какво се е променило, откакто беше наред" ────────────
//
// Не е откриване на прониквания (root може да пренапише и базата). Целта е
// друга и много по-честа: „вчера работеше, днес не" — кой файл е мръднал.
const BASELINE_FILE = 'etc-baseline.json';
// Отпечатъци, направени ПРЕДИ разширяването на списъка, нямат `watched` — за тях
// важи този. Иначе всеки файл под новите пътища изглежда „добавен" и самият ъпдейт
// вдига аларма за дрейф на здрав сървър.
const LEGACY_WATCHED = [
  '/etc/ssh/sshd_config',
  '/etc/sudoers',
  '/etc/passwd',
  '/etc/group',
  '/etc/hosts',
  '/etc/fstab',
  '/etc/crontab',
  '/etc/nginx/nginx.conf',
  '/etc/systemd/system',
  '/etc/sudoers.d',
  '/etc/nginx/sites-enabled',
  '/etc/cron.d',
];
// Добавени след проверка в лабораторията:
// - sshd_config.d — ТАМ панелът сам съветва да се сложи защитата на SSH, а Ubuntu
//   24.04 носи там 50-cloud-init.conf. Един файл в тази папка връща паролите, а
//   отпечатъкът го пропускаше;
// - ld.so.preload — класическото място за руткит (зарежда се във ВСЕКИ процес);
// - nginx/conf.d — включва се в http контекста като sites-enabled;
// - ключовете на root — нов ред там е постоянен вход, без парола и без лог за вход.
// - ключовете на всеки потребител и личните crontab-и — същият постоянен вход като
//   ключовете на root, само през друг акаунт (`*` е точно един сегмент от пътя).
const WATCHED = [
  ...LEGACY_WATCHED,
  '/etc/ssh/sshd_config.d',
  '/etc/ld.so.preload',
  '/etc/nginx/conf.d',
  '/root/.ssh/authorized_keys',
  '/home/*/.ssh/authorized_keys',
  '/var/spool/cron/crontabs',
];

// `*` в следен път = един сегмент (име на потребител). Разгъва се при всеки отпечатък,
// затова нов потребител с ключ излиза като „добавен", не като „нов за наблюдението".
export function expandWatched(pattern) {
  if (!pattern.includes('*')) return [pattern];
  const parts = pattern.split('/');
  let paths = [''];
  for (const part of parts.slice(1)) {
    const next = [];
    for (const base of paths) {
      if (part !== '*') {
        next.push(`${base}/${part}`);
        continue;
      }
      let names = [];
      try {
        names = fs.readdirSync(base || '/');
      } catch {
        /* нечетима папка — нищо за разгъване */
      }
      for (const n of names) next.push(`${base}/${n}`);
    }
    paths = next;
  }
  return paths;
}

export function rootCovers(root, p) {
  if (!root.includes('*')) return p === root || p.startsWith(root + '/');
  const re = new RegExp('^' + root.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+') + '(/.*)?$');
  return re.test(p);
}
const MAX_FILES = 2000;

function hashFile(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile() || st.size > 4 * 1024 * 1024) return null;
    return {
      sha256: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 32),
      mode: '0' + (st.mode & 0o777).toString(8),
      size: st.size,
    };
  } catch {
    return null;
  }
}

function walk(target, out, depth = 0) {
  if (out.size >= MAX_FILES || depth > 3) return;
  let st;
  try {
    st = fs.statSync(target);
  } catch {
    return;
  }
  if (st.isFile()) {
    const h = hashFile(target);
    if (h) out.set(target, h);
    return;
  }
  if (!st.isDirectory()) return;
  let entries = [];
  try {
    entries = fs.readdirSync(target);
  } catch {
    return;
  }
  for (const name of entries) {
    if (out.size >= MAX_FILES) return;
    walk(path.join(target, name), out, depth + 1);
  }
}

export function snapshotEtc() {
  const files = new Map();
  for (const t of WATCHED) for (const p of expandWatched(t)) walk(p, files);
  return { takenAt: new Date().toISOString(), watched: [...WATCHED], files: Object.fromEntries(files) };
}

export function saveBaseline(stateDir, snap) {
  const file = path.join(stateDir, BASELINE_FILE);
  fs.writeFileSync(file, JSON.stringify(snap), { mode: 0o600 });
  return { file, count: Object.keys(snap.files).length, takenAt: snap.takenAt };
}

export function loadBaseline(stateDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDir, BASELINE_FILE), 'utf8'));
  } catch {
    return null;
  }
}

export function diffEtc(stateDir) {
  const base = loadBaseline(stateDir);
  if (!base) return { hasBaseline: false, note: 'Още няма отпечатък. Направи го, когато сървърът е в изправно състояние — оттам нататък всяка промяна се вижда.' };
  const now = snapshotEtc();
  const added = [];
  const removed = [];
  const changed = [];
  // Файл под път, който отпечатъкът изобщо НЕ е следял, не е „добавен" — той е
  // нов за наблюдението. Казва се отделно и не вдига аларма; влиза при следващия
  // отпечатък.
  const roots = Array.isArray(base.watched) ? base.watched : LEGACY_WATCHED;
  const covered = (p) => roots.some((r) => rootCovers(r, p));
  const newlyTracked = [];
  for (const [p, h] of Object.entries(now.files)) {
    const b = base.files[p];
    if (!b && !covered(p)) newlyTracked.push(p);
    else if (!b) added.push({ path: p, mode: h.mode });
    else if (b.sha256 !== h.sha256) changed.push({ path: p, sizeBefore: b.size, sizeAfter: h.size });
    else if (b.mode !== h.mode) changed.push({ path: p, modeBefore: b.mode, modeAfter: h.mode, onlyMode: true });
  }
  for (const p of Object.keys(base.files)) if (!now.files[p]) removed.push({ path: p });
  return {
    hasBaseline: true,
    takenAt: base.takenAt,
    tracked: Object.keys(base.files).length,
    added,
    removed,
    changed,
    newlyTracked,
    clean: !added.length && !removed.length && !changed.length,
  };
}

// ── fail2ban: преглед и действия ─────────────────────────────────────────────
const JAIL_RX = /^[\w.-]{1,64}$/;
const IP_RX = /^[0-9a-f.:]{3,45}$/i;

export async function fail2banStatus() {
  const r = await run('fail2ban-client', ['status'], { timeout: 8000 });
  if (!r.ok) return { available: false, jails: [] };
  const names = (r.stdout.match(/Jail list:\s*(.*)/)?.[1] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const jails = [];
  for (const name of names.slice(0, 30)) {
    const j = await run('fail2ban-client', ['status', name], { timeout: 8000 });
    if (!j.ok) continue;
    const num = (k) => Number(j.stdout.match(new RegExp(`${k}:\\s*(\\d+)`))?.[1] ?? 0);
    const banned = (j.stdout.match(/Banned IP list:\s*(.*)/)?.[1] || '').split(/\s+/).filter(Boolean);
    jails.push({
      name,
      currentlyFailed: num('Currently failed'),
      totalFailed: num('Total failed'),
      currentlyBanned: num('Currently banned'),
      totalBanned: num('Total banned'),
      banned: banned.slice(0, 200),
    });
  }
  return { available: true, jails };
}

export async function fail2banAction(jail, ip, action, audit, user) {
  if (!JAIL_RX.test(String(jail || ''))) throw Object.assign(new Error('Невалидно име на jail'), { status: 400 });
  if (!IP_RX.test(String(ip || ''))) throw Object.assign(new Error('Невалиден IP адрес'), { status: 400 });
  if (action !== 'banip' && action !== 'unbanip') throw Object.assign(new Error('Невалидно действие'), { status: 400 });
  audit.log({ action: `fail2ban.${action}`, jail, ip, user });
  const r = await run('fail2ban-client', ['set', jail, action, ip], { timeout: 10000 });
  if (!r.ok) throw Object.assign(new Error(r.stderr || r.stdout || 'fail2ban-client се провали'), { status: 400 });
  return { ok: true, jail, ip, action, output: r.stdout.trim() };
}
