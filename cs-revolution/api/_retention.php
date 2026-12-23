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
            clearstatcache(true, $file);
            $new = !file_exists($file);
            // недописан последен ред (пълен диск, спрян процес): новият запис започва на свой ред, иначе се залепва за него
            $size = $new ? 0 : (int)@filesize($file);
            $gap = $size > 0 && @file_get_contents($file, false, null, $size - 1, 1) !== "\n" ? "\n" : '';
            @file_put_contents($file, $gap . json_encode($entry, JSON_INVALID_UTF8_SUBSTITUTE) . "\n", FILE_APPEND | LOCK_EX);
            if ($new) @chmod($file, 0600);   // лични данни — само за собственика на файла
        });
    }

    /** Записът от един ред. Залепен за недописан ред („{"ts":…,"na{"ts":…}“) — взима се целият запис накрая. */
    function cs_log_entry(string $line): ?array {
        $e = json_decode($line, true);
        if (!is_array($e) && ($at = strrpos($line, '{"ts":')) > 0) $e = json_decode(substr($line, $at), true);
        return is_array($e) ? $e : null;
    }

    /** Редът, както остава след почистването: null = маха се. */
    function cs_log_keep(string $line, int $limit): ?string {
        $e = cs_log_entry($line);
        if ($e === null) return null;                             // празен или счупен ред: панелът не го чете, а срок няма
        $ts = strtotime((string)($e['ts'] ?? ''));
        if ($ts !== false && $ts < $limit) return null;
        if ($ts !== false && !isset($e['ip']) && !isset($e['ua']) && json_decode($line) !== null) return $line;
        unset($e['ip'], $e['ua']);
        if ($ts === false) $e['ts'] = date('c');                  // без дата: срокът тече от днес
        return (string)json_encode($e, JSON_INVALID_UTF8_SUBSTITUTE);
    }

    /**
     * Маха изтеклите записи и полетата ip/ua. Чете ред по ред (големият файл не изчерпва паметта); файлът се
     * заменя атомарно, само ако има промяна и само ако е прочетен и записан докрай.
     */
    function cs_log_expire(string $file, string $keep, ?int $now = null): void {
        // един ден по-рано: почистването е веднъж на ден, а срокът е „до“ толкова месеца
        $limit = (int)strtotime("-$keep +1 day", $now ?? time());
        cs_log_locked($file, static function (bool $locked) use ($file, $limit): void {
            if (!$locked) return;
            foreach (glob($file . '.*.tmp') ?: [] as $t) @unlink($t);   // копие от прекъснато почистване — и то е с лични данни
            $in = is_file($file) ? @fopen($file, 'r') : false;
            if (!$in) return;
            $tmp = $file . '.' . bin2hex(random_bytes(6)) . '.tmp';
            $old = umask(0077);
            $out = @fopen($tmp, 'x');
            umask($old);
            if (!$out) { fclose($in); return; }
            $changed = false; $ok = true;
            while ($ok && ($raw = fgets($in)) !== false) {
                $kept = cs_log_keep(rtrim($raw, "\n"), $limit);
                $new = $kept === null ? '' : $kept . "\n";
                $changed = $changed || $new !== $raw;
                $ok = $new === '' || @fwrite($out, $new) === strlen($new);
            }
            $ok = $ok && feof($in);
            fclose($in);
            $ok = fflush($out) && $ok;
            $ok = fclose($out) && $ok;
            if (!($ok && $changed && @chmod($tmp, 0600) && @rename($tmp, $file))) @unlink($tmp);
        });
    }

    /** $now е само за тестовете. */
    function cs_retention_run(?int $now = null): void {
        $now ??= time();
        cs_log_expire(cs_log_dir() . '/leads.log', CS_KEEP_LEADS, $now);
        cs_log_expire(cs_log_dir() . '/scans.log', CS_KEEP_SCANS, $now);
        // формата пази по файл на месец: цял месец се трие, щом първият му запис стане на 24 месеца.
        // Смята се от първо число: от 29 февруари „-24 месеца“ прелива в март и трие месец по-рано.
        $cut = date('Y-m', (int)strtotime(date('Y-m-01', $now) . ' -' . CS_KEEP_LEADS));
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
        // белегът не се е записал (пълен диск) → не чистим, иначе всяка заявка би чела целия файл
        if ($mine && (cs_admin_read($file)['d'] ?? '') === $today) cs_retention_run();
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
