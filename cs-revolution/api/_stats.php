<?php
/**
 * Carbon Stealth VCC — статистика на посещенията: чисти функции.
 *
 * Пазим САМО дневни сборове (файл stats_ГГГГ-ММ-ДД.json в cs_log_dir()): колко пъти е отворена всяка
 * страница, от кой сайт идват хората и колко пъти са ползвани WhatsApp, телефон, имейл и формата.
 * Без бисквитка, без запис в браузъра, без IP, без браузър, без час — от файла не може да се разпознае
 * човек и затова НЕ броим „уникални посетители“. DNT и Global Privacy Control се уважават.
 * Критериите и тестовете: tests/stats.test.php. Не е входна точка (404 при пряка заявка; nginx също я отказва).
 */

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

if (!function_exists('cs_stats_event')) {
    define('CS_STATS_CONTACTS', ['whatsapp', 'phone', 'email', 'form']);
    define('CS_STATS_SOURCES_MAX', 200);      // различни източници на ден; следващите → „(other)“
    define('CS_STATS_DAY_MAX', 200000);       // отваряния на ден; над това е злоупотреба, не посещения
    define('CS_STATS_CONTACT_MAX', 5000);     // на ден за всеки вид контакт — отделно, за да не ги спре вълна от отваряния
    // имат място и когато списъкът на източниците е запълнен (с измислени имена)
    define('CS_STATS_KNOWN', '/^(?:(?:google|yandex)\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|search\.(?:yahoo|brave)\.com|chatgpt\.com|perplexity\.ai|gemini\.google\.com|claude\.ai|copilot\.microsoft\.com|(?:l\.|m\.|lm\.)?facebook\.com|(?:l\.)?instagram\.com|linkedin\.com)\z/');
    define('CS_STATS_KEEP_MONTHS', 13);

    function cs_stats_today(): string { return (new DateTimeImmutable('now', new DateTimeZone('Europe/Sofia')))->format('Y-m-d'); }
    function cs_stats_file(string $day): string { return cs_log_dir() . '/stats_' . $day . '.json'; }

    /** Страницата трябва да съществува в сайта — така ключовете са ограничени до истинските адреси. */
    function cs_stats_path($v, string $webroot): ?string {
        if (!is_string($v) || !preg_match('#^/(?:[a-z0-9_-]+/)*\z#', $v) || strlen($v) > 200) return null;
        if (preg_match('#^/(?:admin|api)/#', $v)) return null;
        return is_file($webroot . $v . 'index.html') ? $v : null;
    }

    /** null = преход вътре в сайта; „(direct)“ = без препращаща страница; иначе само името на сайта. */
    function cs_stats_source($v): ?string {
        $h = is_string($v) ? strtolower(trim($v)) : '';
        if ($h === '') return '(direct)';
        $h = preg_replace('/^www\./', '', $h);
        if ($h === 'carbonstealth.eu') return null;
        return strlen($h) <= 100 && preg_match('/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]\z/', $h) ? $h : '(other)';
    }

    /** Заявката → събитие или null (не се брои). $server е $_SERVER; браузърът се гледа само за ботове и не се пази. */
    function cs_stats_event(array $in, array $server, string $webroot): ?array {
        if (!in_array($server['HTTP_ORIGIN'] ?? '', ['https://carbonstealth.eu', 'https://www.carbonstealth.eu'], true)) return null;
        if (($server['HTTP_DNT'] ?? '') === '1' || ($server['HTTP_SEC_GPC'] ?? '') === '1') return null;
        $ua = (string)($server['HTTP_USER_AGENT'] ?? '');
        if ($ua === '' || preg_match('/bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|curl|wget|python/i', $ua)) return null;
        $type = $in['t'] ?? null;
        if ($type !== 'view' && !in_array($type, CS_STATS_CONTACTS, true)) return null;
        $path = cs_stats_path($in['p'] ?? null, $webroot);
        if ($path === null) return null;
        return ['type' => $type, 'path' => $path, 'source' => $type === 'view' ? cs_stats_source($in['r'] ?? '') : null];
    }

    /** Добавя едно събитие към сборовете за деня: t = по вид, p = по страница (v отваряния, c контакти), s = източници. */
    function cs_stats_add(array $day, array $ev): array {
        if (($day['t'][$ev['type']] ?? 0) >= ($ev['type'] === 'view' ? CS_STATS_DAY_MAX : CS_STATS_CONTACT_MAX)) return $day;
        $day['t'][$ev['type']] = ($day['t'][$ev['type']] ?? 0) + 1;
        if ($ev['source'] !== null) $day['t']['visit'] = ($day['t']['visit'] ?? 0) + 1;
        $p = $day['p'][$ev['path']] ?? ['v' => 0, 'c' => 0];
        $p[$ev['type'] === 'view' ? 'v' : 'c']++;
        $day['p'][$ev['path']] = $p;
        if ($ev['source'] !== null) {
            $s = $ev['source'];
            if (!isset($day['s'][$s]) && count($day['s'] ?? []) >= CS_STATS_SOURCES_MAX && !preg_match(CS_STATS_KNOWN, $s)) $s = '(other)';
            $day['s'][$s] = ($day['s'][$s] ?? 0) + 1;
        }
        return $day;
    }

    function cs_stats_record(array $ev): void {
        $today = cs_stats_today();
        $file = cs_stats_file($today);
        $new = !is_file($file);
        cs_admin_locked($file, static fn(array $d) => cs_stats_add($d, $ev));
        if ($new) cs_stats_prune($today);     // веднъж на ден, с първото събитие
    }

    /** Трие дневните файлове отпреди CS_STATS_KEEP_MONTHS месеца (и ключалките им). */
    function cs_stats_prune(string $today): void {
        $limit = date('Y-m-d', strtotime($today . ' -' . CS_STATS_KEEP_MONTHS . ' months'));
        foreach (glob(cs_log_dir() . '/stats_*.json*') ?: [] as $f) {
            if (preg_match('/^stats_(\d{4}-\d{2}-\d{2})\.json(?:\.lock)?\z/', basename($f), $m) && $m[1] < $limit) @unlink($f);
        }
    }

    /** Отчетът за последните $n дни + сборът за предишните $n (за сравнение). */
    function cs_stats_report(int $n): array {
        $n = max(1, min(365, $n));
        $keys = array_merge(['view', 'visit'], CS_STATS_CONTACTS);
        $zero = array_fill_keys($keys, 0);
        $today = new DateTimeImmutable(cs_stats_today());
        $days = []; $total = $zero; $prev = $zero; $pages = []; $src = [];
        for ($i = 2 * $n - 1; $i >= 0; $i--) {
            $date = $today->modify("-$i days")->format('Y-m-d');
            $d = cs_admin_read(cs_stats_file($date));
            $row = [];
            foreach ($keys as $k) $row[$k] = (int)($d['t'][$k] ?? 0);
            if ($i >= $n) { foreach ($keys as $k) $prev[$k] += $row[$k]; continue; }
            foreach ($keys as $k) $total[$k] += $row[$k];
            $days[] = ['d' => $date] + $row;
            foreach ($d['p'] ?? [] as $p => $x) {
                $pages[$p] ??= ['p' => (string)$p, 'v' => 0, 'c' => 0];
                $pages[$p]['v'] += (int)($x['v'] ?? 0);
                $pages[$p]['c'] += (int)($x['c'] ?? 0);
            }
            foreach ($d['s'] ?? [] as $s => $x) $src[$s] = ($src[$s] ?? 0) + (int)$x;
        }
        $contacts = static fn(array $t): int => array_sum(array_intersect_key($t, array_flip(CS_STATS_CONTACTS)));
        $total['contacts'] = $contacts($total);
        $prev['contacts'] = $contacts($prev);
        usort($pages, static fn($a, $b) => [$b['c'], $b['v'], $a['p']] <=> [$a['c'], $a['v'], $b['p']]);
        arsort($src);
        $sources = [];
        foreach (array_slice($src, 0, 20, true) as $s => $x) $sources[] = ['s' => (string)$s, 'n' => $x];
        return ['ok' => true, 'days' => $days, 'total' => $total, 'prev' => $prev, 'pages' => array_slice($pages, 0, 30), 'sources' => $sources];
    }
}
