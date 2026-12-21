<?php
/**
 * Тестове на срока за пазене — ЯДРО (лични данни). Политика за поверителност, т. 1 и 5.
 *
 *   php tests/retention.test.php          (от cs-revolution/)
 *
 * Критерии за приемане:
 *  Л1  Запитване (leads.log от /test/, contacts_ГГГГ-ММ.log от формата) не остава повече от 24 месеца.
 *  Л2  Проверка на сайт (scans.log) не остава повече от 12 месеца.
 *  Л3  IP адрес и браузър не се записват в leads.log и scans.log, а от старите редове се махат.
 *  Л4  Всичко останало остава: по-нови записи, ред и съдържание са същите; без промяна файлът не се презаписва.
 *      Запис без дата получава днешната (ще изтече след срока), ред, който не е запис, се маха.
 *  Л5  Почистването и новите запитвания не си пречат: едновременен запис не губи нито едно.
 *  Л6  Почистването тръгва само, най-много веднъж на ден, от коя да е заявка към сайта — и без ново запитване.
 *  Л7  Потокът в админ панела не изпуска запитване, дошло точно при почистването.
 *  Л8  Библиотеката api/_retention.php не е входна точка (404 при пряка заявка).
 */
declare(strict_types=1);

$ROOT = dirname(__DIR__);
$TMP  = sys_get_temp_dir() . '/cs-retention-test-' . bin2hex(random_bytes(4));
$WEB  = $TMP . '/web';
$LOGS = $TMP . '/logs';
@mkdir($WEB . '/api', 0755, true);
@mkdir($LOGS, 0750, true);
file_put_contents($WEB . '/index.html', 'x');
foreach (glob($ROOT . '/api/*.php') as $f) copy($f, $WEB . '/api/' . basename($f));
@unlink($WEB . '/api/smtp-local.php');       // тестът никога не праща писма
$ENV = ['CS_LOG_DIR' => $LOGS, 'CS_ADMIN_CREDENTIALS' => $TMP . '/cred.json', 'PHP_CLI_SERVER_WORKERS' => '6', 'PATH' => '/nonexistent'];
file_put_contents($TMP . '/cred.json', json_encode(['email' => 'admin@carbonstealth.eu']));

$done = 0; $fail = 0;
function ok(bool $c, string $name): void { global $done, $fail; if ($c) { $done++; echo "  ✓ $name\n"; } else { $fail++; echo "  ✗ $name\n"; } }
function section(string $s): void { echo "\n$s\n"; }
function rows(string $f): array { return array_map(fn($l) => json_decode($l, true), file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []); }

putenv('CS_LOG_DIR=' . $LOGS);
require $ROOT . '/api/_auth.php';
require $ROOT . '/api/_retention.php';
$ago = fn(string $x): string => date('c', strtotime($x));
$line = fn(array $e): string => json_encode($e) . "\n";
$LEADS = "$LOGS/leads.log"; $SCANS = "$LOGS/scans.log";

section('Л1, Л3, Л4 · запитвания от /test/');
file_put_contents($LEADS,
    $line(['ts' => $ago('-30 months'), 'name' => 'Old', 'email' => 'old@x.it', 'ip' => '192.0.2.1', 'ua' => 'UA'])
  . $line(['ts' => $ago('-24 months'), 'name' => 'Edge', 'email' => 'edge@x.it'])
  . $line(['ts' => $ago('-23 months'), 'name' => 'Анна', 'email' => 'anna@x.it', 'message' => 'Здравейте / ciao', 'ip' => '192.0.2.2', 'ua' => 'Mozilla'])
  . "счупен ред\n"
  . $line(['name' => 'NoDate', 'email' => 'nd@x.it']));
chmod($LEADS, 0600);
cs_retention_run();
$r = rows($LEADS);
ok(array_column($r, 'name') === ['Анна', 'NoDate'], 'по-старите от 24 месеца ги няма, по-новите са по ред');
ok(strpos((string)file_get_contents($LEADS), '192.0.2') === false && !isset($r[0]['ua']), 'IP и браузърът са махнати от стария ред');
ok(($r[0]['email'] ?? '') === 'anna@x.it' && ($r[0]['message'] ?? '') === 'Здравейте / ciao', 'останалото съдържание е непокътнато');
ok(abs(time() - (int)strtotime($r[1]['ts'] ?? '1970-01-01')) < 60, 'запис без дата получава днешната');
ok((fileperms($LEADS) & 0777) === 0600, 'файлът остава 0600');
$ino = fileinode($LEADS); cs_retention_run(); clearstatcache();
ok(fileinode($LEADS) === $ino, 'втори път няма какво да се маха → файлът не се презаписва');

section('Л2 · проверки на сайтове');
file_put_contents($SCANS, $line(['ts' => $ago('-13 months'), 'host' => 'old.it', 'ip' => '192.0.2.3']) . $line(['ts' => $ago('-11 months'), 'host' => 'new.it', 'ip' => '192.0.2.4', 'ua' => 'M', 'perf_mobile' => 90]));
cs_retention_run();
$r = rows($SCANS);
ok(count($r) === 1 && $r[0]['host'] === 'new.it' && $r[0]['perf_mobile'] === 90 && !isset($r[0]['ip'], $r[0]['ua']), 'остават 12 месеца, без IP и браузър');

section('Л1 · формата за контакт (файл на месец)');
$m = fn(int $n): string => "$LOGS/contacts_" . date('Y-m', strtotime(date('Y-m-01') . " -$n months")) . '.log';
foreach ([25, 24, 23, 0] as $n) file_put_contents($m($n), "ред\n");
file_put_contents("$LOGS/contacts_notes.log", 'x');
cs_retention_run();
ok(!is_file($m(25)) && !is_file($m(24)), 'месецът отпреди 24 месеца е изтрит цял — никой запис в него не става по-стар');
ok(is_file($m(23)) && is_file($m(0)) && is_file("$LOGS/contacts_notes.log"), 'по-новите и чуждите файлове остават');

section('Л5 · едновременно почистване и запис');
@unlink($LEADS);
for ($i = 0; $i < 300; $i++) file_put_contents($LEADS, $line(['ts' => $ago($i % 2 ? '-30 months' : '-1 month'), 'name' => "s$i"]), FILE_APPEND);
$kid = $TMP . '/kid.php';
file_put_contents($kid, '<?php putenv("CS_LOG_DIR=' . $LOGS . '"); require ' . var_export($ROOT . '/api/_auth.php', true) . '; require ' . var_export($ROOT . '/api/_retention.php', true) . ';
for ($i = 0; $i < 150; $i++) { if ($argv[1] === "w") cs_log_append(cs_log_dir() . "/leads.log", ["ts" => date("c"), "name" => "n" . $argv[2] . "-" . $i]);
else { file_put_contents(cs_log_dir() . "/leads.log.old", ""); cs_log_append(cs_log_dir() . "/leads.log", ["ts" => date("c", strtotime("-30 months")), "name" => "x"]); cs_retention_run(); } }');
$ps = [];
foreach ([['w', '1'], ['w', '2'], ['w', '3'], ['w', '4'], ['r', '1'], ['r', '2']] as $a) $ps[] = proc_open([PHP_BINARY, $kid, ...$a], [], $x);
foreach ($ps as $p) proc_close($p);
cs_retention_run();
$names = array_column(rows($LEADS), 'name');
ok(count(array_filter($names, fn($n) => $n[0] === 'n')) === 600 && count(array_unique($names)) === count($names), '4 процеса × 150 нови записа + 2 почистващи → всичките 600 са налице, без повторения');
ok(count(array_filter($names, fn($n) => $n[0] === 's')) === 150 && !in_array('x', $names, true), 'старите 150 валидни са налице, изтеклите ги няма');

// ── истинският сървър ─────────────────────────────────────────────────────────
$PORT = random_int(20000, 40000);
$proc = proc_open([PHP_BINARY, '-d', 'sendmail_path=/bin/true', '-S', "127.0.0.1:$PORT", '-t', $WEB], [1 => ['file', $TMP . '/out', 'w'], 2 => ['file', $TMP . '/err', 'w']], $pipes, $WEB, $ENV);
register_shutdown_function(function () use (&$proc, $TMP) { if (is_resource($proc)) { proc_terminate($proc); proc_close($proc); } exec('rm -rf ' . escapeshellarg($TMP)); });
for ($i = 0; $i < 50; $i++) { $c = @fsockopen('127.0.0.1', $PORT, $e, $s, 0.1); if ($c) { fclose($c); break; } usleep(100000); }
const O = 'Origin: https://carbonstealth.eu';
function http(string $method, string $path, array $h = [], ?string $body = null): array {
    global $PORT;
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $h), 'content' => $body ?? '', 'user_agent' => 'Mozilla/5.0 (iPhone)', 'ignore_errors' => true, 'timeout' => 30]]);
    $r = @file_get_contents("http://127.0.0.1:$PORT$path", false, $ctx);
    return [preg_match('#^HTTP/\S+\s+(\d+)#', $http_response_header[0] ?? '', $mm) ? (int)$mm[1] : 0, json_decode((string)$r, true), (string)$r];
}

section('Л8 · библиотеката не е входна точка');
[$st, , $b] = http('GET', '/api/_retention.php');
ok($st === 404 && trim($b) === '', 'GET /api/_retention.php → 404 без съдържание');

section('Л6 · тръгва само, веднъж на ден');
$old = $line(['ts' => $ago('-30 months'), 'name' => 'Old']);
file_put_contents($LEADS, $old); @unlink("$LOGS/retention.json");
http('POST', '/api/stats.php', [O], '{"t":"view","p":"/","r":""}');
ok(trim((string)file_get_contents($LEADS)) === '', 'едно отваряне на страница е достатъчно, без ново запитване');
file_put_contents($LEADS, $old);
http('POST', '/api/stats.php', [O], '{"t":"view","p":"/","r":""}');
ok((string)file_get_contents($LEADS) === $old, 'втората заявка за деня не чисти отново');
file_put_contents("$LOGS/retention.json", json_encode(['d' => date('Y-m-d', strtotime('-1 day'))]));
http('POST', '/api/stats.php', [O, 'DNT: 1'], '{"t":"view","p":"/","r":""}');
ok(trim((string)file_get_contents($LEADS)) === '', 'на следващия ден — пак, дори отварянето да не се брои (DNT)');

section('Л3 · новите записи през сървъра');
@unlink($LEADS);
[$st, $j] = http('POST', '/api/analyze.php?action=lead', [O, 'Content-Type: application/json'], json_encode(['action' => 'lead', 'name' => 'Мария', 'phone' => '+359 88 000 0000', 'message' => 'Тест']));
$r = is_file($LEADS) ? rows($LEADS) : [];
ok($st === 200 && ($j['ok'] ?? false) && count($r) === 1 && $r[0]['name'] === 'Мария', 'запитване от /test/ се записва');
ok(count($r) === 1 && !isset($r[0]['ip']) && !isset($r[0]['ua']) && strpos(json_encode($r), '127.0.0.1') === false, 'без IP и браузър');
$src = (string)file_get_contents($ROOT . '/api/analyze.php');
ok(!preg_match("/'(?:ip|ua)'\s*=>/", $src), 'нито едно място в analyze.php не записва IP или браузър');

section('Л7 · потокът в админ панела');
$tok = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
file_put_contents("$LOGS/admin_sessions.json", json_encode([hash('sha256', $tok) => ['email' => 'admin@carbonstealth.eu', 'created' => time(), 'last_seen' => time()]]));
file_put_contents($LEADS, str_repeat($line(['ts' => $ago('-30 months'), 'name' => 'Old', 'message' => str_repeat('x', 400)]), 5) . $line(['ts' => $ago('-1 month'), 'name' => 'Seen']));
[, $j] = http('GET', '/api/sse-ticket.php', ["Cookie: __Host-cs_admin=$tok", 'X-CS-Admin: 1']);
$fp = @fopen("http://127.0.0.1:$PORT/api/sse-leads.php?ticket=" . urlencode((string)($j['ticket'] ?? '')), 'r');
$got = '';
if ($fp) {
    stream_set_blocking($fp, false);
    $t0 = microtime(true); $step = 0;
    while (microtime(true) - $t0 < 9) {
        $got .= (string)fread($fp, 8192);
        if ($step === 0 && strpos($got, 'event: connected') !== false) { usleep(600000); cs_retention_run(); cs_log_append($LEADS, ['ts' => date('c'), 'name' => 'Fresh']); $step = 1; }
        if ($step === 1 && strpos($got, 'Fresh') !== false) { cs_log_append($LEADS, ['ts' => date('c'), 'name' => 'Second']); $step = 2; }
        if ($step === 2 && strpos($got, 'Second') !== false) break;
        usleep(50000);
    }
    fclose($fp);
}
ok(strpos($got, '"name":"Fresh"') !== false, 'запитването, дошло при почистването, стига до панела');
ok(strpos($got, '"name":"Second"') !== false && strpos($got, 'Seen') === false && strpos($got, '"Old"') === false, 'следващото — също; старите не се пращат пак');

echo "\n" . ($fail === 0 ? "ВСИЧКО МИНАВА" : "ПАДАТ: $fail") . " · минават $done\n";
exit($fail === 0 ? 0 : 1);
