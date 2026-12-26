// Шифърът на всеки бекъп, който панелът прави — на ЕДНО място.
//
// Снимката на база е цялата база: адреси, поръчки, а за medqr — медицински данни.
// Дълго лежеше в чист вид 30 дни. Ключът е същият, с който се шифрова и копието на
// самия панел (`backups.panelKey`), защото така пробата и възстановяването остават
// автоматични. Той върви САМО през средата на задачата (`needsKey` в спецификацията,
// `jobs.js`): shell редът влиза в одита и в изгледа на задачата.
//
// aes-256-cbc не пази от подмяна, затова всяка снимка се отваря ВЕДНАГА след запис
// (gzip носи контролна сума): грешен ключ или счупен файл се вижда същата нощ.
import { plural } from './text.js';

const ALG = '-aes-256-cbc -pbkdf2 -iter 200000';
export const SEAL = `openssl enc ${ALG} -salt -pass env:CSD_PANEL_KEY`;
export const OPEN = `openssl enc -d ${ALG} -pass env:CSD_PANEL_KEY`;
export const NEED_KEY = '[ -n "${CSD_PANEL_KEY:-}" ] || { echo "✘ Няма ключ за шифъра. Без него не пиша бази в чист вид."; exit 1; }';

export const isSealed = (name) => /\.enc$/.test(String(name));

// Чете снимка към stdout, шифрована или от старите. `file` вече е проверен път.
export const openCmd = (file) => (isSealed(file) ? `${OPEN} -in "${file}"` : `cat "${file}"`);

export const KEEP_DAYS = 14;
export const KEEP_LAST_DAYS = 45;

// Функциите, с които започва всеки скрипт, който прави снимка. Файлът се появява с
// истинското си име чак когато е цял: пише се в „.part" и се отваря за проба.
export function sealLib(dir) {
  return [
    'umask 077',
    NEED_KEY,
    `D="${dir}"`,
    'install -d -m 700 "$D"',
    // контейнер · потребител · база · изход
    'dump_pg() {',
    `  if docker exec "$1" pg_dump -U "$2" --clean --if-exists -d "$3" </dev/null | gzip | ${SEAL} -out "$4.part" \\`,
    `    && ${OPEN} -in "$4.part" | gzip -dc | tail -n 5 | grep -c "PostgreSQL database dump complete" >/dev/null \\`,
    '    && mv "$4.part" "$4"; then return 0; fi',
    '  rm -f "$4.part"; return 1',
    '}',
    // файл · изход. `.backup` е последователна снимка (не cp — заради WAL).
    'dump_sqlite() {',
    '  local tmp="${2%.gz.enc}"',
    `  if sqlite3 "$1" ".backup '$tmp'" && gzip -c "$tmp" | ${SEAL} -out "$2.part" \\`,
    `    && ${OPEN} -in "$2.part" | gzip -t && mv "$2.part" "$2"; then rm -f "$tmp"; return 0; fi`,
    '  rm -f "$tmp" "$2.part"; return 1',
    '}',
    // stdin (tar.gz) · изход
    'seal_tar() {',
    `  if ${SEAL} -out "$1.part" && ${OPEN} -in "$1.part" | gzip -t && mv "$1.part" "$1"; then return 0; fi`,
    '  rm -f "$1.part"; return 1',
    '}',
    // изход · команда… Отрязан tar пак е валиден gzip, затова провалът на самата команда
    // маха файла: иначе половин архив става „последното копие". Изход 1 на GNU tar е
    // „файл се смени, докато го чета" — жива папка, не провал.
    'tar_to() {',
    '  local out="$1" ok=0; shift; [ "$1" = tar ] && ok=1',
    '  if { "$@"; [ $? -le $ok ]; } | seal_tar "$out"; then return 0; fi',
    '  rm -f "$out"; return 1',
    '}',
    // стек · база → име на файла. „chatchat" я има и в chatchat, и в chatchat-staging:
    // само с името си едната минаваше за копие на другата.
    'pg_name() { local n; case "$2" in "$1"*) n=$2 ;; *) n="$1.$2" ;; esac; printf %s "$n" | tr -c "A-Za-z0-9._-" "_"; }',
  ];
}

// Убита по средата снимка оставя разопакована база в чист вид. Нито срокът, нито
// шифроването на старите я познават по име, затова се чисти отделно.
export const SWEEP_LEFTOVERS = `find "$D" -maxdepth 1 -type f \\( -name '*.sqlite' -o -name '*.part' \\) -mmin +180 -delete`;

// Срокът: над 14 дни се трие, но последното копие на база остава до 45 — иначе
// спрял бекъп сам би си изтрил последното, което има. Пипат се само имена по
// нашия образец; защитните снимки („преди възстановяване") нямат последно копие.
export function pruneLines() {
  return [
    `echo "▸ Чистя старите снимки (срок: ${plural(KEEP_DAYS, 'ден', 'дни')})…"`,
    'declare -A newest=()',
    'NOW=$(date +%s)',
    'while IFS= read -r f; do',
    '  case "$f" in panel-*) continue ;; esac',
    "  base=$(printf %s \"$f\" | sed -nE 's/-?[0-9]{8}-[0-9]{6}\\.(sqlite|sql|tar)\\.gz(\\.enc)?$//p')",
    '  [ -n "$base" ] || continue',
    `  lim=${KEEP_DAYS}`,
    '  case "$f" in',
    '    pre-restore-*|*предВъзстановяване*) ;;',
    `    *) [ -n "\${newest[$base]:-}" ] || { newest[$base]=1; lim=${KEEP_LAST_DAYS}; } ;;`,
    '  esac',
    '  if [ $(( (NOW - $(stat -c %Y "$D/$f")) / 86400 )) -ge "$lim" ]; then rm -f -- "$D/$f"; echo "  − $f"; fi',
    'done < <(ls -1t "$D")',
  ];
}

// Старите снимки в чист вид се шифроват на място. Нешифрованият файл си отива
// чак след като шифрованият се е отворил и е същият байт по байт. Датата се пази:
// по нея тече срокът.
export function sealOldLines() {
  return [
    'for f in "$D"/*.sql.gz "$D"/*.sqlite.gz "$D"/*.tar.gz; do',
    '  [ -f "$f" ] || continue',
    `  if ${SEAL} -in "$f" -out "$f.enc.part" && ${OPEN} -in "$f.enc.part" | cmp -s - "$f" \\`,
    '    && touch -r "$f" "$f.enc.part" && mv "$f.enc.part" "$f.enc"; then rm -f -- "$f"; echo "  🔒 $(basename "$f")"',
    '  else rm -f "$f.enc.part"; echo "  ✘ не можах да шифровам $(basename "$f")"; rc=1; fi',
    'done',
  ];
}
