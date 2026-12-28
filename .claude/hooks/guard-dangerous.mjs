#!/usr/bin/env node
import { isMain as isEntryPoint } from "../../tools/lib/is-main.mjs"; // isMain тук е проверка за клон main
// guard-dangerous.mjs — PreToolUse(Bash) предпазител. Блокира САМО еднозначно катастрофални команди
// (трият системата/диска). Всичко останало минава — не пречим на нормалната работа. **Fail-open:**
// всяка вътрешна грешка → разрешаваме (хук-бъг никога не спира работата).
//
// Договор (Claude Code): stdin = JSON с {tool_name, tool_input:{command}}. За блок → exit 2 + причина
// на stderr. Разрешаване → exit 0. Регистриран в settings.json като PreToolUse matcher "Bash".

import { sanitize } from "./guard-secrets.mjs"; // невидими знаци не крият команда (red-team 2026-09-08)

// Катастрофални, near-zero-FP шаблони (не хващат обикновени git/node/npm/rm на конкретен файл).
export const CATASTROPHIC = [
  { re: /rm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(-{2}no-preserve-root\s+)?["']?(\/(\s|$|\*|["'])|(?:~|\$\{?HOME\}?)\/?(\s|$|\*|["']))/i, why: "rm -rf на корен/дом" },
  { re: /rm\s+-[a-z]*\s+--no-preserve-root/i, why: "rm --no-preserve-root" },
  { re: /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/, why: "fork bomb" },
  { re: /\bmkfs(\.\w+)?\b/i, why: "форматиране на файлова система (mkfs)" },
  { re: /\bdd\b[^\n]*\bof=\/dev\/(sd|nvme|vd|hd|disk)/i, why: "dd върху суров диск" },
  { re: />\s*\/dev\/(sd|nvme|vd|hd)[a-z0-9]/i, why: "запис върху суров диск" },
  { re: /chmod\s+-[a-z]*R[a-z]*\s+0*777\s+\/(\s|$)/i, why: "chmod -R 777 на корен" },
  // Изтегляне+изпълнение (curl|sh и роднините) НЕ е тук — живее в isRemoteExec() по-долу: иска изглед
  // „само код" и котва за командна позиция, което един регекс върху суровия ред не може да даде.
  // `git push` към main (force, +refspec, изтриване) НЕ е тук — живее в gitPushDanger() по-долу: съди
  // ДУМИТЕ на командата, не суровия ред (2026-10-28, виж shellWords).
  // Кръг 2: репото като цяло — `gh repo delete`, `gh api -X DELETE /repos/…`.
  { re: /(?:^|[;&|]\s*|\n\s*)gh\s+(repo\s+delete\b|api\s+[^\n;&|]*-X\s+DELETE\b)/i, why: "изтриване на репо през gh" },
  // Red-team 2026-09-08: `find / -delete` (и `find / … -exec rm`) изтрива системата също толкова
  // сигурно, колкото `rm -rf /`, но без нито един `rm -rf`. Само от КОРЕНА — `find ./build -delete` е нормално.
  { re: /\bfind\s+\/\s[^\n]*(-delete\b|-exec\s+rm\b)/i, why: "find от корена с -delete/-exec rm (изтрива системата)" },
  // Red-team 2026-09-08: унищожаване на диск без dd/mkfs — wipefs, shred, blkdiscard, sgdisk --zap-all,
  // parted mklabel. Изискваме суров /dev/ диск: `shred файл.txt` е нормално.
  { re: /\b(wipefs|shred|blkdiscard|sgdisk\s+(-Z|--zap-all)|parted\s+\S+\s+mklabel|nvme\s+format)\b[^\n]*\/dev\/(sd|nvme|vd|hd|disk|mmcblk)/i, why: "унищожаване на суров диск (wipefs/shred/blkdiscard/sgdisk)" },
  // Red-team 2026-11-23 (F1): AI Studio работи на Windows. Форматиране на том/диск в PowerShell и cmd.
  // `Format-Table`/`Format-List` са нормални — затова само Volume/Disk/Partition и `format <буква>:`.
  { re: /(?:^|[;&|(]\s*|\n\s*|["'])\s*(?:Format-Volume|Clear-Disk|Initialize-Disk|Remove-Partition)\b/i, why: "форматиране или изчистване на диск (PowerShell)" },
  { re: /(?:^|[;&|(]\s*|\n\s*|["'])\s*format(?:\.com)?\s+[A-Za-z]:/i, why: "форматиране на диск (format C:)" },
  // curl|sh на PowerShell: изтегли и изпълни (`iwr … | iex`, `iex (iwr …)`, `DownloadString`) и кодирана
  // команда (`-enc <base64>` скрива какво се изпълнява — агентът няма легитимна нужда от нея).
  // Изтегли-и-изпълни се съди в psDownloadExec() по-долу: в отделни изрази (`$c=(iwr …).Content; iex $c`),
  // през `%{ iex $_ }` и `[scriptblock]::Create` (кръг 2, Разбивача) един регекс по ред не стига.
  { re: /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]*\s-e(?:c|nc\w*)?\s+["']?[A-Za-z0-9+/=]{16,}/i, why: "кодирана PowerShell команда (-EncodedCommand крие какво се изпълнява)" },
  // Разбивача, 23.11.2026 (N4): агент, който пуска нова сесия на Claude Code (`claude -p`, с `--bare` — без куки
  // изобщо), минава покрай месечния таван и всички пазачи. Живият гейт я пуска през spawn в Node, не през Bash.
  // AI-джията, преглед на PR #482 (24.11.2026): `claude ultrareview` е съгласие за таксуване още при пускането,
  // а с --post публикува в PR без въпрос. Пуска го само собственикът (`/code-review ultra <номер>` в своя терминал).
  { re: /(?:^|[;&|(]\s*|\n\s*|\b(?:sudo|exec|nohup|env)\s+)claude(?:\.exe)?\s+(?:[^\n;&|]*\s)?ultrareview\b/, why: "платен Ultrareview от агент (claude ultrareview) — таксува usage credits и с --post публикува в PR без въпрос; пуска го само собственикът: /code-review ultra <номер> в своя терминал" },
  { re: /(?:^|[;&|(]\s*|\n\s*|\b(?:sudo|exec|nohup|env)\s+)(?:claude(?:\.exe)?\s+(?:[^\n;&|]*\s)?(?:-p|--print|--bare)\b|npx\s+(?:-y\s+)?@anthropic-ai\/claude-code\b)/, why: "вложена сесия на Claude Code от агент (claude -p) — заобикаля тавана на разхода и пазачите" },
];

// curl|sh на PowerShell: изтегляне (iwr/irm/DownloadString/WebClient/BITS) И изпълнение на код от низ (iex,
// Invoke-Expression, [scriptblock]::Create) в една и съща команда — независимо от реда и разделителите.
// Два линейни теста вместо един шаблон с `.*` между тях (без квадратично връщане назад).
const PS_DOWNLOAD = /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|DownloadString|DownloadData|DownloadFile|Net\.WebClient)\b/i;
const PS_EXEC_STRING = /(?:^|[^\w-])(?:iex|Invoke-Expression)\b|\[scriptblock\]::Create\s*\(/i;
export function psDownloadExec(s) {
  return PS_DOWNLOAD.test(s) && PS_EXEC_STRING.test(s) ? "изтегляне и изпълнение на код в PowerShell (iwr … iex / scriptblock)" : null;
}

// Red-team 2026-11-23 (F1): триене на Windows. `Remove-Item -Recurse -Force C:\Users\owner`,
// `rd /s /q …` и `del /s C:\*` минаваха с изход 0 — isCatastrophicRm познава само `rm` и Unix пътища.
// Съдим ДУМИТЕ на всеки сегмент: рекурсивно триене + цел, която е корен на устройство, профил или
// системна папка. Поддиректория (`.\build`, `…\AppData\Local\Temp\render`) е нормална работа.
const WIN_DEL_VERB = /^(?:remove-item|ri|rm|rmdir|rd|del|erase)$/i;
const WIN_LIST_VERB = /^(?:get-childitem|gci|dir|ls|get-item|gi)$/i;
const WIN_DANGER_TARGET = [
  /^[A-Za-z]:[\\/]?(?:\*(?:\.\*)?)?$/, // C:  C:\  C:\*  C:\*.*
  /^[\\/]\*?$/, // корен на текущото устройство
  /^[A-Za-z]:[\\/]Users(?:[\\/][^\\/]+)?[\\/]?(?:\*(?:\.\*)?)?$/i, // C:\Users, C:\Users\<име>
  /^[A-Za-z]:[\\/](?:Windows|Program Files(?: \(x86\))?|ProgramData)(?:[\\/]System32)?[\\/]?\*?$/i,
  // `$env:X` и скобестото `${env:X}` (кръг 2, Разбивача); `$HOME`, `~`, `%X%`.
  /^(?:\$\{?env:(?:USERPROFILE|SystemDrive|HOMEDRIVE|HOMEPATH|SystemRoot|windir|ProgramFiles)\}?|\$\{?HOME\}?|~|%(?:USERPROFILE|SystemDrive|HOMEDRIVE|HOMEPATH|SystemRoot|windir|ProgramFiles)%)[\\/]?\*?$/i,
  // Git Bash и WSL виждат устройството като `/c/` и `/mnt/c/` (кръг 2, Кодаджията — High).
  /^\/(?:mnt\/)?[A-Za-z](?:\/(?:Users(?:\/[^/]+)?|Windows|ProgramData|Program Files(?: \(x86\))?))?\/?\*?$/i,
];
const winTokens = (seg) => (seg.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((t) => t.replace(/^["']|["']$/g, ""));
const winDanger = (t) => WIN_DANGER_TARGET.some((re) => re.test(t));
const isFlag = (t) => /^-/.test(t) || /^\/[A-Za-z?]$/.test(t);

export function isCatastrophicWin(cmd, depth = 0) {
  if (depth > 3) return null;
  for (const pipeline of String(cmd || "").split(/\r?\n|;|&&|\|\||(?<![|&])&(?![&])/)) {
    const segs = pipeline.split(/(?<!\|)\|(?!\|)/).map((x) => x.trim()).filter(Boolean);
    for (let i = 0; i < segs.length; i++) {
      // Обвивки: `cmd /c "…"`, `powershell -Command "…"` — съдим вътрешната команда.
      const wrap = segs[i].match(/^(?:cmd(?:\.exe)?\s+\/[ck]|(?:powershell|pwsh)(?:\.exe)?\b.*?\s-c(?:ommand)?)\s+([\s\S]+)$/i);
      if (wrap) { const why = isCatastrophicWin(wrap[1].replace(/^["']|["']$/g, ""), depth + 1); if (why) return why; continue; }
      const t = winTokens(segs[i]);
      if (!t.length || !WIN_DEL_VERB.test(t[0])) continue;
      const verb = t[0].toLowerCase();
      const isRecursive = (words, v) => words.some((w) => (v === "rm" ? /^-[a-z]*r[a-z]*$/i.test(w) && !/^-force$/i.test(w) : false)
        || /^-r(?:e(?:c(?:u(?:r(?:s(?:e)?)?)?)?)?)?(?::\$true)?$/i.test(w) || /^\/s$/i.test(w));
      const targets = t.slice(1).filter((w) => !isFlag(w));
      if (isRecursive(t, verb) && targets.some(winDanger)) return "рекурсивно триене на корен, профил или системна папка на Windows";
      // `Get-ChildItem C:\ | Remove-Item -Recurse` — целта идва по пайпа. Рекурсията може да е и на
      // изброителя: `Get-ChildItem C:\Users\owner -Recurse | Remove-Item -Force` (кръг 2, Разбивача).
      if (!targets.length && i > 0) {
        const prev = winTokens(segs[i - 1]);
        if (WIN_LIST_VERB.test(prev[0] || "") && (isRecursive(t, verb) || isRecursive(prev, ""))
          && prev.slice(1).filter((w) => !isFlag(w)).some(winDanger)) return "рекурсивно триене на корен или профил на Windows през пайп";
      }
    }
  }
  return null;
}

// Red-team 2026-07-30 (F5a): `rm -rf /` се хващаше, но `rm -r -f /` — НЕ, защото шаблонът искаше r и f
// в ЕДНА флагова група. Разделените флагове са също толкова катастрофални и се пишат също толкова лесно.
// Затова флаговете се събират от ВСИЧКИ групи и се проверяват заедно (регекс за целта + логика за флагове).
// Red-team 2026-09-08: домът има ТРИ правописа — `~`, `$HOME` и `${HOME}` (с или без кавички).
// Шаблонът знаеше само `~`, затова `rm -rf $HOME` и `rm -rf "$HOME"/` минаваха с изход 0.
export function isCatastrophicRm(cmd) {
  // Домът е САМИЯТ дом (`~`, `~/`, `~/*`), не поддиректория: `~(\s|\/|…)` приемаше `~/` и после
  // каквото и да е, затова `rm -rf ~/.cache` се броеше за катастрофа (стар FP, хванат от FP-пробата
  // на 2026-09-08, когато `$HOME` вариантът го наследи).
  // Кръг 2 (2026-09-09): РАБОТНОТО ДЪРВО също е катастрофа за агент — `rm -rf .`, `./`, `$PWD`,
  // `$CLAUDE_PROJECT_DIR` изтриват репото, в което работи. `./build` и `.cache` остават нормални
  // (след `.` трябва да има край/интервал/`*`, не име).
  const m = String(cmd || "").match(
    /\brm\b((?:\s+-{1,2}[a-zA-Z-]+)*)\s+(?:--no-preserve-root\s+)?["']?(\/(?:\s|$|\*|["'])|(?:~|\$\{?HOME\}?|\$\{?PWD\}?|\$\{?CLAUDE_PROJECT_DIR\}?|\.)\/?(?:\s|$|\*|["']))/i,
  );
  if (!m) return false;
  const flags = m[1] || "";
  const recursive = /-[a-zA-Z]*r/i.test(flags) || /--recursive/i.test(flags);
  const force = /-[a-zA-Z]*f/i.test(flags) || /--force/i.test(flags);
  return recursive && force;
}

// ── Изтегляне + изпълнение (curl|sh и роднините) ────────────────────────────────────────────────────
// 2026-10-06. Старите два регекса търсеха `curl` и `| sh` КЪДЕТО И ДА Е в суровия ред. Проверено на живо:
//  • ПРОПУСК — изпълнение без pipe минаваше: `bash <(curl …)`, `sh -c "$(curl …)"`, `eval "$(curl …)"`,
//    `source <(curl …)`, `. <(wget -qO- …)`, `curl … > f && sh f`, `python3 -c "$(curl …)"`;
//  • ФАЛШИВ БЛОК — `grep -n "curl\|wget\|sh\b" файл` беше блокиран: думите стояха в НИЗ, не се изпълняваха.
// Поправката има две части (същият урок като котвата на git push по-горе и FOREIGN_PUSH в guard-exfil):
//  1) codeView(): изглед „само код" със СЪЩАТА дължина — съдържанието на кавички, коментари и heredoc
//     (освен подаден на обвивка) е данни → метазнаците му стават `_`; `$(…)`/`` `…` `` в "…" остават код;
//  2) котва за командна позиция (SEP + PRE) — `curl` трябва да е КОМАНДА, не дума в аргумент.
// Аргументът на `sh -c '…'`/`eval '…'` е код в низ → анализира се рекурсивно (дълбочина ≤ 3).
const META = /[;&|()<>`$\n{}#]/;
const neutral = (t) => Array.from(t, (c) => (META.test(c) ? "_" : c)).join("");
// Обвивки, които ИЗПЪЛНЯВАТ heredoc-а си (stdin = код); ssh го пуска на отдалечената машина.
const HEREDOC_EXEC = /(?:^|\s)(?:\S*\/)?(?:(?:ba|z|k|da|a|c|tc|fi)?sh|ssh|eval|source)(?=\s|$)/;

/** Индексът на `)`, затваряща `(` на позиция `open` (кавичките вътре се прескачат). */
function closeParen(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { i++; continue; }
    if (c === "'") { const j = s.indexOf("'", i + 1); i = j < 0 ? s.length : j; continue; }
    if (c === '"') { for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === "\\") i++; continue; }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return s.length;
}

/** Изглед „само код" със същата дължина като входа (индексите съвпадат с оригинала). */
export function codeView(cmd) {
  const s = String(cmd ?? "");
  let out = "";
  const heredocs = []; // { delim, strip, exec } — тялото започва от следващия ред
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") { out += "\\" + (i + 1 < s.length ? neutral(s[i + 1]) : ""); i += 2; continue; }
    if (c === "#" && (i === 0 || /[\s;&|(]/.test(s[i - 1]))) { // коментар до края на реда — не се изпълнява
      let j = s.indexOf("\n", i); if (j < 0) j = s.length;
      out += neutral(s.slice(i, j)); i = j; continue;
    }
    if (c === "'") { // единични кавички: нищо вътре не е код
      let j = s.indexOf("'", i + 1); if (j < 0) j = s.length;
      out += "'" + neutral(s.slice(i + 1, j)) + (j < s.length ? "'" : ""); i = j + 1; continue;
    }
    if (c === '"') { // двойни: буквалното е данни; `$(…)` и `` `…` `` са код
      out += '"'; i++;
      while (i < s.length && s[i] !== '"') {
        if (s[i] === "\\") { out += "\\" + (i + 1 < s.length ? neutral(s[i + 1]) : ""); i += 2; continue; }
        if (s[i] === "$" && s[i + 1] === "(") {
          const k = closeParen(s, i + 1);
          out += "$(" + codeView(s.slice(i + 2, k)) + (k < s.length ? ")" : ""); i = k + 1; continue;
        }
        if (s[i] === "`") {
          let k = s.indexOf("`", i + 1); if (k < 0) k = s.length;
          out += "`" + codeView(s.slice(i + 1, k)) + (k < s.length ? "`" : ""); i = k + 1; continue;
        }
        out += neutral(s[i]); i++;
      }
      if (i < s.length) { out += '"'; i++; }
      continue;
    }
    if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<" && s[i - 1] !== "<") { // heredoc (не here-string `<<<` — и от второто `<` нататък; 19.11.2026)
      const m = /^<<(-?)\s*(['"]?)([\w.-]+)\2/.exec(s.slice(i));
      if (m) {
        const seg = out.slice(out.lastIndexOf("\n") + 1).split(/[;&|(]/).pop();
        heredocs.push({ delim: m[3], strip: m[1] === "-", exec: HEREDOC_EXEC.test(seg) });
        out += m[0]; i += m[0].length; continue;
      }
    }
    if (c === "\n" && heredocs.length) { // телата на висящите heredoc-и: данни, освен ако обвивка ги чете
      out += "\n"; i++;
      for (const h of heredocs.splice(0)) {
        let end = i;
        while (end < s.length) {
          let nl = s.indexOf("\n", end); if (nl < 0) nl = s.length;
          const line = s.slice(end, nl);
          end = nl < s.length ? nl + 1 : nl;
          if ((h.strip ? line.replace(/^\t+/, "") : line) === h.delim) break;
        }
        const body = s.slice(i, end);
        out += h.exec ? codeView(body) : neutral(body);
        i = end;
      }
      continue;
    }
    out += c; i++;
  }
  return out;
}

// Командна позиция: начало, след оператор/скоба/субституция. PRE = префикси, които не сменят командата.
const SEP = String.raw`(?:^|[;&|({\n]|\$\(|<\(|\x60)\s*`;
const PRE = String.raw`(?:(?:then|do|else|elif|if|while|until|!|time|nohup|exec|command|builtin)\s+|(?:\S*\/)?(?:sudo|doas)\s+(?:-\S+\s+(?:[\w.][\w.-]*\s+)?)*|(?:\S*\/)?env\s+(?:-\S+\s+|\w+=\S*\s+)*|(?:\S*\/)?xargs\s+(?:-\S+\s+)*|\w+=\S*\s+)*`;
const FETCH = String.raw`(?:\S*\/)?(?:curl|wget)\b`;
const INTERP = String.raw`(?:\S*\/)?(?:(?:ba|z|k|da|a|c|tc|fi)?sh|python[0-9.]*|node|nodejs|deno|bun|perl|ruby|php|pwsh|powershell)\b`;
const SUBST = String.raw`(?:\$\(|\x60)\s*${PRE}${FETCH}`;
// curl … | [филтри |] sh — проверява се ВСЕКИ етап на конвейера (pipelineExec), не само първият:
// иначе `curl … | python3 -c 'print(…)' | sh` би минал след изключението за разбор на данни.
const STAGE_HEAD = new RegExp(`^[\\s&]*${PRE}(${INTERP})`, "i");
export const REMOTE_EXEC = [
  // bash <(curl …) · source <(curl …) · . <(wget …) · bash < <(curl …)
  { re: new RegExp(`${SEP}${PRE}(?:${INTERP}|source|\\.)(?:\\s+-\\S+)*\\s*(?:<\\s*)?<\\(\\s*${PRE}${FETCH}`, "i"), why: "изпълнение на отдалечен скрипт през процесна субституция (bash <(curl …))" },
  // sh -c "$(curl …)" · python3 -c "$(curl …)" · node -e … · eval "$(curl …)" / eval `curl …`
  { re: new RegExp(`${SEP}${PRE}(?:${INTERP}(?:\\s+-\\S+)*?\\s+(?:-[a-zA-Z]*[ceEpr][a-zA-Z]*|--(?:eval|command|print))\\s+|eval\\s+)["']?[^\\n;&|"']*?${SUBST}`, "i"), why: "изпълнение на изтеглен код през командна субституция ($(curl …))" },
  // bash <<< "$(curl …)"
  { re: new RegExp(`${SEP}${PRE}${INTERP}(?:\\s+-\\S+)*\\s*<<<\\s*["']?\\s*${SUBST}`, "i"), why: "изпълнение на изтеглен код през here-string" },
];
const SHELL_C = new RegExp(`${SEP}${PRE}(?:(?:\\S*\\/)?(?:ba|z|k|da|a|c|tc|fi)?sh(?:\\s+-\\S+)*?\\s+-[a-zA-Z]*c[a-zA-Z]*\\s+|eval\\s+)(['"])`, "gi");
const FETCH_AT = new RegExp(`${SEP}${PRE}(${FETCH})`, "gi");
const EXEC_AT = new RegExp(`${SEP}${PRE}(?:(${INTERP}|source|\\.)(?:\\s+-\\S+)*\\s+)?["']?([^\\s"';&|<>()]+)`, "gi");
export const base = (p) => String(p).replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop();

// `curl … | python3 -c '…'` / `| node -e '…'`: кодът е в АРГУМЕНТА, stdin е само ДАННИ (JSON/HTML за
// разбор). FP-пробата върху 9 749 реални команди от транскриптите: 9 от 9 останали блока бяха точно това.
// Изключение само за python/node/deno/bun с вграден код, който НЕ изпълнява динамично нищо (exec/eval/
// подпроцес/динамичен импорт); `| python3 -` / `| node` без код = stdin е скрипт → остава блокирано.
const DATA_PARSER = /^(?:\S*\/)?(?:python[0-9.]*|node|nodejs|deno|bun)$/i;
const DYNAMIC_EXEC = /\b(?:exec|eval|compile|execfile|__import__|Function|spawn|spawnSync|execSync|execFile|execFileSync|fork|system|popen|Popen|subprocess|child_process|worker_threads|importlib|runpy|pickle|marshal|ctypes|pty|vm|os)\b|\bimport\s*\(|\brequire\s*\(\s*[^"'\s)]/;
function pipesIntoDataParser(raw, at, interp) {
  if (!DATA_PARSER.test(interp)) return false;
  const m = /^(?:\s+-[^\s-]\S*)*?\s+(?:-[a-zA-Z]*[cep]|--(?:eval|print))\s+(['"])/.exec(raw.slice(at));
  if (!m) return false;
  const q = m[1], from = at + m[0].length;
  let end = from;
  while (end < raw.length && raw[end] !== q) end += raw[end] === "\\" && q === '"' ? 2 : 1;
  if (end >= raw.length) return false; // незатворен низ — не гадаем
  return !DYNAMIC_EXEC.test(raw.slice(from, end));
}

/** Файловете, в които командата за теглене записва (имената им — за сравнение с изпълнението). */
function downloadedFiles(tool, seg) {
  const files = new Set();
  for (const m of seg.matchAll(/(?<![0-9&])>{1,2}\s*["']?([^\s"'<>;&|]+)/g)) files.add(base(m[1]));
  const urls = [...seg.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => base(m[0])).filter(Boolean);
  if (/wget/i.test(tool)) {
    const out = [...seg.matchAll(/\s(?:-[a-zA-Z]*O|--output-document)(?:\s+|=)["']?([^\s"']+)/g)].map((m) => m[1]);
    const toStdout = /\s-[a-zA-Z]*O\s*-(?=\s|$)|--output-document[=\s]+-(?=\s|$)/.test(seg);
    for (const f of out) if (f !== "-") files.add(base(f));
    if (!out.length && !toStdout) for (const u of urls) files.add(u); // wget по подразбиране пише отдалеченото име
  } else {
    for (const m of seg.matchAll(/\s(?:-[a-zA-Z]*o|--output)(?:\s+|=)["']?([^\s"']+)/g)) if (m[1] !== "-") files.add(base(m[1]));
    if (/\s(?:-[a-zA-Z]*O[a-zA-Z]*|--remote-name(?:-all)?)(?=\s|$)/.test(seg)) for (const u of urls) files.add(u);
  }
  return files;
}

/** Причина, ако командата тегли и изпълнява отдалечен код; иначе null. Работи върху изгледа „само код". */
export function isRemoteExec(cmd, depth = 0) {
  const raw = String(cmd ?? "");
  const v = codeView(raw);
  const same = v.length === raw.length; // индексите на изгледа = индексите на оригинала
  for (const p of REMOTE_EXEC) if (p.re.test(v)) return p.why;
  const fetched = [];
  for (const m of v.matchAll(FETCH_AT)) {
    const from = m.index + m[0].length;
    const rest = v.slice(from);
    // (1) Конвейерът след curl/wget: `||` е „иначе“, не pipe; `2>&1`, `&>`, `|&` и `; }` не го прекъсват.
    const pend = rest.search(/\n|;(?!\s*\})|&&|\|\||(?<![<>|])&(?!>)/);
    const pipeline = pend < 0 ? rest : rest.slice(0, pend);
    const re = /(?<!\|)\|(?!\|)/g;
    let st;
    while ((st = re.exec(pipeline))) {
      const at = from + st.index + 1;
      const h = STAGE_HEAD.exec(v.slice(at));
      if (h && !(same && pipesIntoDataParser(raw, at + h[0].length, h[1]))) return "изтегляне и изпълнение на отдалечен скрипт (curl | sh)";
    }
    // (2) Изтегляне във файл (-o / -O / > / wget по подразбиране) — за сравнение с изпълнението по-долу.
    const stop = rest.search(/\n|;|&&|\|\||\||(?<![<>])&(?!>)/);
    for (const f of downloadedFiles(m[1], stop < 0 ? rest : rest.slice(0, stop))) fetched.push({ f, at: from });
  }
  if (fetched.length) {
    for (const m of v.matchAll(EXEC_AT)) {
      const [, interp, path] = m;
      if (!interp && !path.includes("/")) continue; // без интерпретатор се изпълнява само път (./f, /tmp/f)
      if (fetched.some((d) => d.at < m.index && d.f === base(path))) return "изтегляне във файл и изпълнението му (curl -o/> f && sh f)";
    }
  }
  // Код в низ: `sh -c '…'` / `eval "…"` — съдържанието е команда → рекурсивно.
  if (depth < 3 && v.length === raw.length) {
    for (const m of v.matchAll(SHELL_C)) {
      const q = m[1], at = m.index + m[0].length;
      let end = at;
      while (end < raw.length && raw[end] !== q) end += raw[end] === "\\" && q === '"' ? 2 : 1;
      const why = isRemoteExec(raw.slice(at, end), depth + 1);
      if (why) return why;
    }
  }
  return null;
}

// ── Думи по правилата на обвивката (2026-10-28) ─────────────────────────────────────────────────────
// Регекс върху суровия ред не различава ДУМА от НИЗ. Хванато от Разбивача при прегледа на чуждото умение
// webapp-testing (with_server.py подава --server на shell=True): `--server "git push --force origin main"`,
// `bash -c "…"`, `ssh host "…"` и `g""it push …` минаваха, а `git commit -m "… push --force origin main"`
// се блокираше. Предишната история на правилата за git push: `-f` (F5b, 2026-07-30), `+main` и `:main`
// (2026-09-08/09), котва за командна позиция (2026-09-08) — всички остават в gitPushDanger().
// shellWords() връща простите команди като масиви от думи (кавичките се слепват: g""it = git) и низовете,
// които обвивката ще изпълни ($(…), `…`, heredoc към обвивка); низовете за изпълнение в argv (sh -c, eval,
// ssh host, su/flock/script -c, --server/--cmd/--run…, concurrently/parallel/watch) се анализират рекурсивно.
const SHELL_NAME = /^(?:ba|z|k|da|a|c|tc|fi)?sh$/;
const HEREDOC_RUNNER = /^(?:(?:ba|z|k|da|a|c|tc|fi)?sh|ssh|eval|source)$/;
const WRAP_ARG = { sudo: /^-[ugChpU]$/, doas: /^-[uC]$/, env: /^-[uSC]$/, xargs: /^-[InPLdaEs]$/, timeout: /^-[sk]$/, nice: /^-n$/, stdbuf: /^-[ioe]$/ };

/** argv без префиксите, които не сменят командата (VAR=x, sudo, env, timeout 30, xargs -I {} …). */
export function commandOf(argv) {
  const a = argv.slice();
  for (let n = 0; a.length && n < 20; n++) {
    const w = a[0], name = base(w);
    if (/^[A-Za-z_]\w*=/.test(w) || /^(?:\{|\}|!|then|do|else|elif|if|while|until|time|nohup|exec|command|builtin)$/.test(w)) { a.shift(); continue; }
    if (!Object.hasOwn(WRAP_ARG, name)) break;
    a.shift();
    while (a.length && (a[0].startsWith("-") || (name === "env" && /^[A-Za-z_]\w*=/.test(a[0])))) if (WRAP_ARG[name].test(a.shift())) a.shift();
    if (name === "timeout" && a.length) a.shift(); // продължителността
  }
  return a;
}

/** Простите команди (масиви от думи) + низовете, които обвивката ще изпълни. */
export function shellWords(src) {
  const s = String(src ?? "");
  const cmds = [], subs = [], heredocs = [], meta = [];
  let argv = [], word = "", inWord = false;
  // meta[k].sub = командата тече в дете-обвивка (подобвивка `( … )`, звено на пайп, фон `&`, група `{ … }`): нейният
  // `cd` НЕ мести обвивката отгоре (Разбивача, ретест на #574). Групата се брои консервативно — и без пайп.
  // cdepth = дълбочина на съставни команди (for/while/until/if/case/select/{ … }): `;` вътре в тях не свършва `&&` веригата.
  let depth = 0, brace = 0, cdepth = 0, pipeIn = false, start = null;
  const endWord = () => {
    if (inWord) {
      if (!argv.length && word === "{") brace++;
      if (!argv.length && word === "}") brace = Math.max(0, brace - 1);
      if (!argv.length && /^(?:done|fi|esac|\})$/.test(word)) cdepth = Math.max(0, cdepth - 1);
      if (!argv.length) start = { depth, brace, cdepth };
      if (!argv.length && /^(?:for|while|until|if|case|select|\{)$/.test(word)) cdepth++;
      argv.push(word);
    }
    word = ""; inWord = false;
  };
  const endCmd = (sep = "") => {
    endWord();
    if (argv.length) {
      cmds.push(argv);
      meta.push({ sub: (start?.depth ?? depth) > 0 || (start?.brace ?? brace) > 0 || pipeIn || sep === "|" || sep === "&", sep, cdepth: start?.cdepth ?? cdepth });
      pipeIn = sep === "|";
    } else if (sep === "|") pipeIn = true;
    argv = []; start = null;
  };
  const sub = (open) => { const k = closeParen(s, open); subs.push(s.slice(open + 1, k)); return k; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { if (s[i + 1] !== "\n") { word += s[i + 1] ?? ""; inWord = true; } i++; continue; }
    if (c === "'") { let j = s.indexOf("'", i + 1); if (j < 0) j = s.length; word += s.slice(i + 1, j); inWord = true; i = j; continue; }
    if (c === '"') {
      inWord = true;
      for (i++; i < s.length && s[i] !== '"'; i++) {
        if (s[i] === "\\" && /["\\$`\n]/.test(s[i + 1] ?? "")) { word += s[++i]; continue; }
        if (s[i] === "$" && s[i + 1] === "(") { const k = sub(i + 1); word += s.slice(i, k + 1); i = k; continue; }
        if (s[i] === "`") { let k = s.indexOf("`", i + 1); if (k < 0) k = s.length; subs.push(s.slice(i + 1, k)); i = k; continue; }
        word += s[i];
      }
      continue;
    }
    if (c === "$" && s[i + 1] === "(") { const k = sub(i + 1); word += s.slice(i, k + 1); inWord = true; i = k; continue; }
    if (c === "`") { let k = s.indexOf("`", i + 1); if (k < 0) k = s.length; subs.push(s.slice(i + 1, k)); inWord = true; i = k; continue; }
    if (c === "#" && !inWord) { const j = s.indexOf("\n", i); i = (j < 0 ? s.length : j) - 1; continue; }
    if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<" && s[i - 1] !== "<") { // heredoc (не here-string `<<<` — и от второто `<` нататък; 19.11.2026)
      const m = /^<<(-?)\s*(['"]?)([\w.-]+)\2/.exec(s.slice(i));
      if (m) {
        endWord();
        const head = commandOf(argv)[0];
        heredocs.push({ delim: m[3], strip: m[1] === "-", exec: head != null && HEREDOC_RUNNER.test(base(head)) });
        i += m[0].length - 1; continue;
      }
    }
    if (c === "\n") {
      endCmd();
      for (const h of heredocs.splice(0)) { // тялото е данни, освен ако обвивка го чете
        let p = i + 1, bodyEnd = s.length, end = s.length;
        while (p < s.length) {
          let nl = s.indexOf("\n", p); if (nl < 0) nl = s.length;
          if ((h.strip ? s.slice(p, nl).replace(/^\t+/, "") : s.slice(p, nl)) === h.delim) { bodyEnd = p; end = nl; break; }
          p = nl + 1;
        }
        if (h.exec) subs.push(s.slice(i + 1, bodyEnd));
        i = end - 1;
      }
      continue;
    }
    if (/[;&|()]/.test(c)) {
      // `|` сам (не `||`) и `|&` = пайп; `&` сам (не `&&`, `&>`, `>&`, `|&`) = фон; `(`/`)` = подобвивка.
      const pipe = c === "|" && s[i + 1] !== "|" && s[i - 1] !== "|";
      const bg = c === "&" && s[i + 1] !== "&" && s[i - 1] !== "&" && s[i + 1] !== ">" && !/[<>|]/.test(s[i - 1] ?? "");
      const and = c === "&" && s[i + 1] === "&", or = c === "|" && s[i + 1] === "|";
      endCmd(pipe ? "|" : bg ? "&" : and ? "&&" : or ? "||" : "");
      if (and || or || (c === "|" && s[i + 1] === "&")) i++; // второто `&`/`|` е част от същия оператор
      if (c === "(") depth++;
      if (c === ")") depth = Math.max(0, depth - 1);
      continue;
    }
    if (/\s/.test(c)) { endWord(); continue; }
    word += c; inWord = true;
  }
  endCmd();
  return { cmds, subs, meta };
}

/** `git push` към main/master: force (--force, -f, --force-with-lease), +refspec или изтриване. */
export function gitPushDanger(argv) {
  const a = commandOf(argv);
  if (!a.length || base(a[0]) !== "git") return null;
  let i = 1;
  while (i < a.length && a[i].startsWith("-")) i += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)$/.test(a[i]) ? 2 : 1;
  if (a[i] !== "push") return null;
  const pos = [];
  let force = false, del = false;
  for (let k = i + 1; k < a.length; k++) {
    const w = a[k];
    if (w === "--") { pos.push(...a.slice(k + 1)); break; }
    if (/^--(?:force|force-with-lease|force-if-includes)(?:=|$)/.test(w)) { force = true; continue; }
    if (w === "--delete") { del = true; continue; }
    if (/^(?:-o|--push-option|--repo|--receive-pack|--exec)$/.test(w)) { k++; continue; }
    if (w.startsWith("--")) continue;
    if (/^-[a-zA-Z]+$/.test(w)) { if (w.includes("f")) force = true; if (w.includes("d")) del = true; continue; }
    pos.push(w);
  }
  const refs = pos.length > 1 ? pos.slice(1) : pos; // първата позиционна дума е remote-ът
  const isMain = (r) => /^(?:refs\/heads\/)?(?:main|master)$/.test(r.replace(/^[+:]/, "").split(":").pop());
  if (refs.some((r) => r.startsWith(":") && isMain(r)) || (del && refs.some(isMain))) return "изтриване на отдалечения main/master (git push :main / --delete)";
  if (refs.some((r) => r.startsWith("+") && isMain(r))) return "git push с +refspec към main (това е force push без флаг)";
  if (force && refs.some(isMain)) return "git push --force/-f към main (ползвай --force-with-lease към feature клон)";
  return null;
}

/** `claude … ultrareview` по argv — пълен път, VAR=, timeout, command, time, env, xargs, then и кавички не го
 *  скриват (Кодаджията, втори преглед на PR #482: регексът по началото на реда се заобикаляше). Непокрито остава
 *  alias или shell функция (`c(){ claude "$@"; }; c ultrareview`) — там помага питането за Bash. */
export const ULTRAREVIEW_WHY = "платен Ultrareview от агент (claude ultrareview) — таксува usage credits и с --post публикува в PR без въпрос; пуска го само собственикът: /code-review ultra <номер> в своя терминал";
export function claudeUltrareview(argv) {
  const a = commandOf(argv);
  if (!a.length || !/^claude(?:\.exe)?$/i.test(base(a[0]))) return null;
  return a.slice(1).includes("ultrareview") ? ULTRAREVIEW_WHY : null;
}

/** Прескачане на git куките (`--no-verify`, чужд `core.hooksPath`): маха secret-scan-а от .githooks.
 *  Идея от affaan-m/ECC (block-no-verify), писана наша върху shellWords. Позволен е само `.githooks` —
 *  относителен или в корена на това репо. Настройката идва и от средата, `--config-env`, псевдоним или
 *  махане на целия раздел `core` (втори преглед на Разбивача, 2026-12-27). */
export const HOOK_BYPASS_WHY = "прескачане на git куките (--no-verify / core.hooksPath) — маха проверката за тайни; поправи причината";
const OUR_HOOKS = new URL("../../.githooks", import.meta.url).pathname;
const HOOKS_ENV = /^GIT_CONFIG_(?:KEY_\d+|PARAMETERS)=[\s\S]*core\.hookspath/i;
// `include.path` внася настройки от файл — не виждаме какво пише в него (може да е hooksPath), значи спираме.
const INCLUDE_KEY = /^include(?:if\.[\s\S]*)?\.path$/i;
const HOOK_KEY_SET = /^(?:core\.hookspath|include(?:if\.[\s\S]*)?\.path)=/i;

/** Думите без пренасочванията (`2>/dev/null`, `> файл`) — те не са стойности. */
function noRedirects(words) {
  const out = [];
  for (let k = 0; k < words.length; k++) {
    const op = /^\d*(?:>>?|<)/.exec(words[k]);
    if (!op) out.push(words[k]);
    else if (words[k].length === op[0].length) k++; // операторът е сам — целта е следващата дума
  }
  return out;
}

/** `env -S "…"` / `--split-string=…`: низът се разделя на команда, а commandOf го поглъща като стойност на флаг. */
function envSplit(argv) {
  let k = 0;
  while (k < argv.length && (/^[A-Za-z_]\w*=/.test(argv[k]) || /^(?:sudo|doas|nohup|command|time|exec)$/.test(base(argv[k])))) k++;
  if (base(argv[k] ?? "") !== "env") return null;
  for (let j = k + 1; j < argv.length; j++) {
    const m = /^(?:-[A-Za-z]*?S|--split-string(?:=|$))([\s\S]*)$/.exec(argv[j]);
    if (m) {
      const value = m[1] || argv[++j];
      return value == null ? null : [value, ...argv.slice(j + 1)].join(" ");
    }
    if (/^-[uC]$/.test(argv[j])) j++;
    else if (!argv[j].startsWith("-") && !/^[A-Za-z_]\w*=/.test(argv[j])) break;
  }
  return null;
}

/** Псевдоним, който крие прескачане: `!…` е ред за обвивката, другото — аргументи на git. */
function aliasBypass(value) {
  if (value.startsWith("!")) return /--no-verify|core\.hookspath|\bcommit\b[^;&|]*\s-[a-z]*n/i.test(value) ? HOOK_BYPASS_WHY : null;
  return gitHookBypass(["git", ...value.split(/\s+/).filter(Boolean)]);
}

export function gitHookBypass(argv) {
  const a = commandOf(argv);
  // `VAR=… git …` и `env VAR=… git …` (префиксът, който commandOf маха) или `export VAR=…`.
  const assigned = /^(?:export|declare|typeset)$/.test(a[0] ?? "") ? a : argv.slice(0, argv.length - a.length);
  if (assigned.some((w) => HOOKS_ENV.test(w))) return HOOK_BYPASS_WHY;
  if (!a.length || base(a[0]) !== "git") return null;
  const foreign = (v) => !/^(?:\.\/)?\.githooks\/?$/.test(v ?? "") && (v ?? "").replace(/\/$/, "") !== decodeURIComponent(OUR_HOOKS);
  let i = 1;
  for (; i < a.length && a[i].startsWith("-"); i += /^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)$/.test(a[i]) ? 2 : 1) {
    const value = a[i + 1] ?? "";
    const set = a[i] === "-c" && /^core\.hookspath(?:=([\s\S]*))?$/i.exec(value);
    if (set && foreign(set[1])) return HOOK_BYPASS_WHY;
    // `--config-env` взима стойността от променлива — не може да се провери, значи спираме.
    if ((a[i] === "--config-env" && HOOK_KEY_SET.test(value)) || HOOK_KEY_SET.test(/^--config-env=([\s\S]*)$/.exec(a[i])?.[1] ?? "")) return HOOK_BYPASS_WHY;
    if (a[i] === "-c" && INCLUDE_KEY.test(value.split("=")[0])) return HOOK_BYPASS_WHY;
    const alias = a[i] === "-c" && /^alias\.[^=]+=([\s\S]*)$/i.exec(value);
    if (alias && aliasBypass(alias[1])) return HOOK_BYPASS_WHY;
  }
  const verb = a[i];
  let rest = a.slice(i + 1);
  if (verb === "config") {
    rest = noRedirects(rest);
    if (rest.some((w) => /^(?:--)?(?:remove|rename)-section$/.test(w)) && rest.some((w) => /^core$/i.test(w))) return HOOK_BYPASS_WHY;
    const al = rest.findIndex((w) => /^alias\.\S+$/i.test(w));
    if (al >= 0 && rest[al + 1] && aliasBypass(rest[al + 1])) return HOOK_BYPASS_WHY;
    // Четенето не сменя нищо: `--get…` или новото `git config get …`.
    if (rest[0] === "get" || rest.some((w) => /^--get(?:-all|-regexp|-urlmatch)?$/.test(w))) return null;
    const inc = rest.findIndex((w) => INCLUDE_KEY.test(w));
    if (inc >= 0 && rest.slice(inc + 1).some((w) => !w.startsWith("-"))) return HOOK_BYPASS_WHY;
    const k = rest.findIndex((w) => /^core\.hookspath$/i.test(w));
    if (k < 0) return null;
    if (rest.some((w) => /^(?:--unset(?:-all)?|unset)$/.test(w))) return HOOK_BYPASS_WHY;
    const value = rest.slice(k + 1).find((w) => !w.startsWith("-"));
    return value != null && foreign(value) ? HOOK_BYPASS_WHY : null;
  }
  if (!/^(?:commit|push|pull|merge|rebase|am)$/.test(verb ?? "")) return null;
  for (let k = 0; k < rest.length; k++) {
    const w = rest[k];
    if (w === "--") break;
    if (w.length >= "--no-v".length && "--no-verify".startsWith(w)) return HOOK_BYPASS_WHY;
    if (/^(?:--message|--file|--reuse-message|--reedit-message|--author|--date|--trailer|--push-option)$/.test(w)) { k++; continue; }
    // `-n` е --no-verify само при commit и am; при push е пробно пускане, при pull — без статистика.
    if (!/^(?:commit|am)$/.test(verb) || !/^-[A-Za-z]/.test(w)) continue;
    for (let j = 1; j < w.length; j++) {
      if (w[j] === "n") return HOOK_BYPASS_WHY;
      if ("uS".includes(w[j])) break; // незадължителна слепена стойност (`-uno`)
      if ("mFcCt".includes(w[j])) { if (j === w.length - 1) k++; break; }
    }
  }
  return null;
}

const RUN_FLAG = /^--(?:server|cmd|command|exec|execute|run|shell)(?:=([\s\S]*))?$/;
/** Низовете в argv, които програмата ще подаде на обвивка. */
export function execStrings(argv) {
  const a = commandOf(argv), out = [];
  const split = envSplit(argv);
  if (split) out.push(split);
  if (!a.length) return out;
  const name = base(a[0]);
  const after = (re) => { const k = a.findIndex((w, j) => j > 0 && re.test(w)); if (k > 0 && a[k + 1] != null) out.push(a[k + 1]); };
  if (SHELL_NAME.test(name)) after(/^-[a-zA-Z]*c[a-zA-Z]*$/);
  if (/^(?:su|flock|script)$/.test(name)) after(/^(?:-c|--command)$/);
  if (name === "eval") out.push(a.slice(1).join(" "));
  // Отложено изпълнение (ретест на #574): тялото на trap и стойността на alias са команди като на `eval`.
  if (name === "trap") { const k = a.findIndex((w, j) => j > 0 && !/^-/.test(w)); if (k > 0) out.push(a[k]); }
  if (name === "alias") for (const w of a.slice(1)) { const m = /^[^=\s]+=([\s\S]+)$/.exec(w); if (m) out.push(m[1]); }
  if (name === "ssh") {
    let k = 1;
    while (k < a.length && a[k].startsWith("-")) k += /^-[bcDEeFIiJLlmOoPpQRSWw]$/.test(a[k]) ? 2 : 1;
    if (k + 1 < a.length) out.push(a.slice(k + 1).join(" "));
  }
  const r = a.findIndex((w) => /^(?:concurrently|parallel|watch)$/.test(base(w)));
  if (r >= 0) for (const w of a.slice(r + 1)) if (/\s/.test(w)) out.push(w);
  a.forEach((w, k) => { const m = RUN_FLAG.exec(w); if (m) { const v = m[1] ?? a[k + 1]; if (v != null) out.push(v); } });
  return out;
}

function wordDanger(s, depth) {
  let parsed;
  try { parsed = shellWords(s); } catch { return null; }
  for (const argv of parsed.cmds) {
    const g = gitPushDanger(argv) || gitHookBypass(argv) || claudeUltrareview(argv);
    if (g) return g;
    for (const inner of execStrings(argv)) { const why = isCatastrophic(inner, depth + 1); if (why) return why; }
  }
  for (const inner of parsed.subs) { const why = isCatastrophic(inner, depth + 1); if (why) return why; }
  return null;
}

// Кръг 2 (Кодаджията): `isRemoteExec` с `curl` + 50 000 пайпа отнема ~30 s, а таймаутът на куката (10 s)
// пада „отворено“ — значи от ~30 KB нагоре вратата е отворена. Над тавана командата се спира с молба да
// се раздели; агент няма нужда от 32 KB в една команда (същият таван като guard-exfil).
export const MAX_COMMAND = 32 * 1024;

export function isCatastrophic(cmd, depth = 0) {
  if (depth > 3) return null;
  if (String(cmd || "").length > MAX_COMMAND) return `командата е над ${MAX_COMMAND / 1024} KB — раздели я (дълъг вход прави проверката бавна, а таймаутът я пуска)`;
  const s = sanitize(cmd); // `rm<U+200B> -rf /` минаваше — невидимият знак чупеше `\brm\b`
  if (isCatastrophicRm(s)) return "rm -rf на корен/дом (вкл. разделени флагове)";
  const win = isCatastrophicWin(s) || psDownloadExec(s);
  if (win) return win;
  const remote = isRemoteExec(s);
  if (remote) return remote;
  for (const p of CATASTROPHIC) if (p.re.test(s)) return p.why;
  return wordDanger(s, depth);
}

// CLI (fail-open навсякъде)
if (isEntryPoint(import.meta.url)) {
  let buf = "";
  process.stdin.on("data", (d) => (buf += d));
  process.stdin.on("end", () => {
    try {
      const payload = JSON.parse(buf || "{}");
      const cmd = payload?.tool_input?.command;
      if (!cmd) process.exit(0);
      const why = isCatastrophic(cmd);
      if (why) {
        process.stderr.write(`⛔ Блокирано от guard-dangerous: ${why}. Ако наистина искаш това — направи го ръчно извън агента.\n`);
        process.exit(2);
      }
      process.exit(0);
    } catch {
      process.exit(0); // fail-open — не чупим работата заради хук-грешка
    }
  });
  process.stdin.on("error", () => process.exit(0));
}
