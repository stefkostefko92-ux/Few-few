// Бекъп на САМИЯ панел — конфигът и паметта му.
//
// Дупката, която това затваря, е ирония: панелът снима базите на всеки продукт,
// архивира томовете — а собственият му конфиг
// (/etc/vps-dashboard/config.json: паролата, sessionSecret, Telegram
// токените — тайни, които НЕ съществуват никъде другаде) и собствената му памет
// (/var/lib/vps-dashboard: одитът, базовите линии, историята на метриките,
// трафикът) не влизаха в нито един бекъп. Мъртъв диск връщаше продуктите и
// убиваше самоличността на пазача им.
//
// Три решения:
//
//  1. **Архивът е ШИФРИРАН (seal.js).** Той носи тайните на панела и влиза в
//     копието извън сървъра.
//  2. **Ключът се пази в конфига И у човека.** Шифроването го чете от конфига;
//     но конфигът е ВЪТРЕ в архива — при мъртъв диск ключът загива с него.
//     Затова при генериране ключът се ПОКАЗВА ВЕДНЪЖ (като резервните кодове на
//     2FA) с изричното „запиши го извън тази машина". Без записан ключ
//     копието е нечетимо — и панелът го казва, вместо да се преструва.
//  3. **`offsite/` и `restore/` се ИЗКЛЮЧВАТ.** `offsite/` са копия от времето
//     на втория сървър, `restore/` — разопаковани прегледи. Пази се панелът, не дъмповете — те имат собствен път.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DUMP_DIR } from './databases.js';
import { CONFIG_PATH } from './config.js';
import { OPEN } from './seal.js';

// „panel-" префиксът го държи извън възстановяването на томове
// (RESTORABLE_RX иска vol-/dir-) и извън възрастта на дъмповете (не е .sql.gz).
export const PANEL_RX = /^panel-[\w.-]+-\d{8}-\d{6}\.tar\.gz\.enc$/;

export function ensurePanelKey(cfg, saveConfig) {
  if (cfg.backups?.panelKey) return { key: cfg.backups.panelKey, fresh: false };
  // 32 байта base64url — достатъчно за aes-256 парола, а се преписва на ръка.
  const key = crypto.randomBytes(32).toString('base64url');
  saveConfig(cfg, { backups: { ...cfg.backups, panelKey: key } });
  return { key, fresh: true };
}

// Редовете за нощния бекъп — влизат в СЪЩИЯ скрипт като снимката на базите,
// значи същият график, същата аларма при провал.
export function panelBackupLines(cfg) {
  const stateDir = cfg.paths?.stateDir || '/var/lib/vps-dashboard';
  const etcDir = path.dirname(CONFIG_PATH);
  const node = String(cfg.nodeId || 'local').replace(/[^\w.-]/g, '_');
  return [
    'echo "▸ Панелът (конфиг + state, шифрирано)…"',
    `if [ -n "\${CSD_PANEL_KEY:-}" ] && [ -d ${JSON.stringify(etcDir)} ]; then`,
    // tar чете от корена с --exclude по ПЪЛEN път: offsite/ (копия от втория
    // сървър) и restore/ (разопаковани прегледи) не влизат.
    `  if tar_to "$D/panel-${node}-$TS.tar.gz.enc" tar czf - --warning=no-file-changed --exclude=${JSON.stringify(`${stateDir}/offsite`)} --exclude=${JSON.stringify(`${stateDir}/restore`)} ` +
      `-C / ${JSON.stringify(etcDir.replace(/^\//, ''))} ${JSON.stringify(stateDir.replace(/^\//, ''))}; then`,
    '    echo "  ✔ панелът е сниман (шифрирано)"',
    // Пазим последните 5 и чистим САМО след успех: пет провалени нощи иначе изтриваха
    // петте добри архива.
    `    ls -1t "$D"/panel-${node}-*.tar.gz.enc 2>/dev/null | tail -n +6 | xargs -r rm -f`,
    '  else echo "  ✘ снимката на панела се провали"; rc=1; fi',
    'else echo "  (пропуснато — няма ключ или конфиг папка)"; fi',
  ];
}

// Възстановяването е СЪЗНАТЕЛНО ръчно: то презаписва конфига и тайните на живия
// панел — точно операцията, при която искаш човек с терминал, не бутон. Панелът
// показва командата, не я изпълнява.
export function restoreInstructions(name) {
  const base = path.basename(String(name || 'panel-<възел>-<дата>.tar.gz.enc'));
  return [
    `# 1) Въведи ключа (от записа извън машината или от конфига, ако е жив). Не го пиши в командата: остава в историята.`,
    `read -rsp 'Ключ: ' CSD_PANEL_KEY; export CSD_PANEL_KEY`,
    `${OPEN} -in ${DUMP_DIR}/${base} | tar tzf -   # първо ПРЕГЛЕД`,
    `# 2) Спри панела, разопаковай в КОРЕНА (възстановява /etc/vps-dashboard и /var/lib/vps-dashboard), пусни:`,
    `systemctl stop vps-dashboard`,
    `${OPEN} -in ${DUMP_DIR}/${base} | tar xzf - -C /`,
    `systemctl start vps-dashboard`,
    `# 3) Снимка на база се отваря със същия ключ (.sql.gz.enc, .sqlite.gz.enc, .tar.gz.enc):`,
    `${OPEN} -in <файл>.sql.gz.enc | gzip -dc > <файл>.sql`,
  ].join('\n');
}

export function listPanelBackups() {
  try {
    return fs
      .readdirSync(DUMP_DIR)
      .filter((n) => PANEL_RX.test(n))
      .map((name) => {
        const st = fs.statSync(path.join(DUMP_DIR, name));
        return { name, sizeBytes: st.size, mtime: st.mtime.toISOString() };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime));
  } catch {
    return [];
  }
}
