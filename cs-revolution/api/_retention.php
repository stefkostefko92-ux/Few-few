<?php
/**
 * Carbon Stealth VCC — срок за пазене на личните данни (политика за поверителност, т. 5).
 *
 *   запитвания      leads.log (от /test/), contacts_ГГГГ-ММ.log (от формата)   24 месеца
 *   проверки        scans.log (само със съгласие)                              12 месеца
 *
 * IP и браузър не се записват в тези файлове; от редове отпреди 21.12.2026 се махат при първото почистване.
 * Почистването няма нужда от cron: тръгва с първата заявка за деня (cs_retention_daily()).
 * Критериите и тестовете: tests/retention.test.php. Не е входна точка (404 при пряка заявка; nginx също я отказва).
 */

if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

if (!function_exists('cs_retention_run')) {
    define('CS_KEEP_LEADS', '24 months');
    define('CS_KEEP_SCANS', '12 months');

    /** Записът и почистването минават през една ключалка: иначе ред, дописан към вече заменен файл, се губи. */
    function cs_log_locked(string $file, callable $fn): void {
        $old = umask(0077);
        $lp = @fopen($file . '.lock', 'c');
        umask($old);
        if ($lp) @flock($lp, LOCK_EX);
        $fn((bool)$lp);
        if ($lp) { @flock($lp, LOCK_UN); fclose($lp); }
    }

    /** Дописва един запис (JSON на ред). Без ключалка пак се дописва — запитване не се губи. */
    function cs_log_append(string $file, array $entry): void {
        cs_log_locked($file, static function () use ($file, $entry): void {
            $new = !file_exists($file);
            @file_put_contents($file, json_encode($entry, JSON_INVALID_UTF8_SUBSTITUTE) . "\n", FILE_APPEND | LOCK_EX);
            if ($new) @chmod($file, 0600);   // лични данни — само за собственика на файла
        });
    }

    /** Маха изтеклите записи и полетата ip/ua. Файлът се заменя атомарно и само ако има промяна. */
    function cs_log_expire(string $file, string $keep): void {
        if (!is_file($file)) return;
        // един ден по-рано: почистването е веднъж на ден, а срокът е „до“ толкова месеца
        $limit = strtotime("-$keep +1 day");
        cs_log_locked($file, static function (bool $locked) use ($file, $limit): void {
            if (!$locked) return;
            $raw = (string)@file_get_contents($file);
            $out = '';
            foreach (explode("\n", $raw) as $line) {
                $e = json_decode($line, true);
                if (!is_array($e)) continue;                      // празен или счупен ред: панелът не го чете, а срок няма
                $ts = strtotime((string)($e['ts'] ?? ''));
                if ($ts !== false && $ts < $limit) continue;
                if ($ts !== false && !isset($e['ip']) && !isset($e['ua'])) { $out .= $line . "\n"; continue; }
                unset($e['ip'], $e['ua']);
                if ($ts === false) $e['ts'] = date('c');          // без дата: срокът тече от днес
                $out .= json_encode($e, JSON_INVALID_UTF8_SUBSTITUTE) . "\n";
            }
            if ($out === $raw) return;
            $tmp = $file . '.' . bin2hex(random_bytes(6)) . '.tmp';
            $old = umask(0077);
            $done = @file_put_contents($tmp, $out) === strlen($out) && @chmod($tmp, 0600) && @rename($tmp, $file);
            umask($old);
            if (!$done) @unlink($tmp);
        });
    }

    function cs_retention_run(): void {
        cs_log_expire(cs_log_dir() . '/leads.log', CS_KEEP_LEADS);
        cs_log_expire(cs_log_dir() . '/scans.log', CS_KEEP_SCANS);
        // формата пази по файл на месец: цял месец се трие, щом първият му запис стане на 24 месеца
        $cut = date('Y-m', strtotime('-' . CS_KEEP_LEADS));
        foreach (glob(cs_log_dir() . '/contacts_*.log') ?: [] as $f) {
            if (preg_match('/^contacts_(\d{4}-\d{2})\.log\z/', basename($f), $m) && $m[1] <= $cut) @unlink($f);
        }
    }

    /** Вика се при всяка заявка към stats.php, analyze.php и contact.php; работи веднъж на ден. */
    function cs_retention_daily(): void {
        $file = cs_log_dir() . '/retention.json';
        $today = date('Y-m-d');
        if ((cs_admin_read($file)['d'] ?? '') === $today) return;
        $mine = false;
        cs_admin_locked($file, static function (array $d) use ($today, &$mine): array {
            $mine = ($d['d'] ?? '') !== $today;
            return ['d' => $today];
        });
        if ($mine) cs_retention_run();
    }

    /** Запитванията от $since насам — за потока в панела, след като файлът е заменен от почистването. */
    function cs_leads_since(string $file, int $since): array {
        $out = [];
        foreach (@file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $e = json_decode($line, true);
            if (is_array($e) && (int)strtotime((string)($e['ts'] ?? '')) >= $since) $out[] = $e;
        }
        return $out;
    }
}
