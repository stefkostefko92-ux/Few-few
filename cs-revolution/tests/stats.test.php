<?php
/**
 * Тестове на статистиката за посещенията — ЯДРО (лични данни). Задача на собственика, 21.12.2026.
 *
 *   php tests/stats.test.php          (от cs-revolution/)
 *
 * Критерии за приемане:
 *  С1  Пазят се само дневни сборове. Файлът не съдържа IP, браузър, час, пълен адрес на препращащата страница
 *      или друг идентификатор; отговорът не слага бисквитка.
 *  С2  Брои се само заявка от нашия сайт (Origin), с позволен вид и страница, която съществува.
 *      Всичко друго се подминава с 204, без запис и без обяснение. Друг метод → 405.
 *  С3  DNT: 1 и Sec-GPC: 1 се уважават — нищо не се брои. Ботове не се броят.
 *  С4  Посещение = отваряне, дошло отвън (друг сайт или директно). Преход вътре в сайта и презареждане
 *      са отваряне на страница, но не ново посещение.
 *  С5  Контактите (WhatsApp, телефон, имейл, форма) се броят по вид и по страница.
 *  С6  Файлът не може да расте без край: до 200 източника на ден, останалите влизат в „(other)“ (познатите
 *      търсачки винаги имат място); отварянията и всеки вид контакт имат отделен таван;
 *      след тавана за деня не се записва повече; дни отпреди 13 месеца се трият.
 *  С7  Отчетът се чете само с админ сесия (401 без сесия, 403 без X-CS-Admin).
 *  С8  Едновременни заявки не губят бройки.
 *  С9  Библиотеката api/_stats.php не е входна точка (404 при пряка заявка).
 */
declare(strict_types=1);

$ROOT = dirname(__DIR__);
$TMP  = sys_get_temp_dir() . '/cs-stats-test-' . bin2hex(random_bytes(4));
$WEB  = $TMP . '/web';
$LOGS = $TMP . '/logs';
@mkdir($WEB . '/api', 0755, true);
@mkdir($LOGS, 0750, true);
foreach (glob($ROOT . '/api/*.php') as $f) copy($f, $WEB . '/api/' . basename($f));
foreach (['', '/contatti', '/en/blog/post'] as $d) { @mkdir($WEB . $d, 0755, true); file_put_contents($WEB . $d . '/index.html', 'x'); }
$ENV = ['CS_LOG_DIR' => $LOGS, 'CS_ADMIN_CREDENTIALS' => $TMP . '/none.json', 'PATH' => getenv('PATH') ?: '/usr/bin:/bin', 'PHP_CLI_SERVER_WORKERS' => '6'];

$pass = 0; $fail = 0;
function ok(bool $c, string $name): void { global $pass, $fail; if ($c) { $pass++; echo "  ✓ $name\n"; } else { $fail++; echo "  ✗ $name\n"; } }
function section(string $s): void { echo "\n$s\n"; }

putenv('CS_LOG_DIR=' . $LOGS);
require $ROOT . '/api/_auth.php';
require $ROOT . '/api/_stats.php';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
$srv = ['HTTP_ORIGIN' => 'https://carbonstealth.eu', 'HTTP_USER_AGENT' => UA, 'REMOTE_ADDR' => '203.0.113.77'];
$ev = static fn(array $in, array $s = []) => cs_stats_event($in, $s + $srv, $WEB);

section('С2 · какво се приема');
ok($ev(['t' => 'view', 'p' => '/contatti/', 'r' => 'www.google.com']) === ['type' => 'view', 'path' => '/contatti/', 'source' => 'google.com'], 'валидно отваряне от Google');
ok($ev(['t' => 'view', 'p' => '/', 'r' => '']) === ['type' => 'view', 'path' => '/', 'source' => '(direct)'], 'директно влизане');
ok($ev(['t' => 'hack', 'p' => '/']) === null && $ev(['p' => '/']) === null && $ev(['t' => ['view'], 'p' => '/']) === null, 'непознат, липсващ или масив вместо вид → нищо');
ok($ev(['t' => 'view', 'p' => '/nyama/']) === null && $ev(['t' => 'view', 'p' => '/../logs/']) === null && $ev(['t' => 'view', 'p' => "/contatti/\0"]) === null && $ev(['t' => 'view', 'p' => '/<b>/']) === null, 'страница, която я няма, или опит за излизане от папката → нищо');
ok($ev(['t' => 'view', 'p' => '/admin/']) === null && $ev(['t' => 'view', 'p' => '/api/']) === null, 'админ и api не се броят');
ok($ev(['t' => 'view', 'p' => '/'], ['HTTP_ORIGIN' => 'https://evil.example']) === null && $ev(['t' => 'view', 'p' => '/'], ['HTTP_ORIGIN' => '']) === null, 'чужд или липсващ Origin → нищо');

section('С3 · отказ от проследяване и ботове');
ok($ev(['t' => 'view', 'p' => '/'], ['HTTP_DNT' => '1']) === null, 'DNT: 1 → не се брои');
ok($ev(['t' => 'view', 'p' => '/'], ['HTTP_SEC_GPC' => '1']) === null, 'Sec-GPC: 1 → не се брои');
ok($ev(['t' => 'view', 'p' => '/'], ['HTTP_USER_AGENT' => 'Googlebot/2.1']) === null && $ev(['t' => 'view', 'p' => '/'], ['HTTP_USER_AGENT' => '']) === null, 'бот или празен браузър → не се брои');

section('С4 · посещение и отваряне');
ok($ev(['t' => 'view', 'p' => '/', 'r' => 'carbonstealth.eu'])['source'] === null && $ev(['t' => 'view', 'p' => '/', 'r' => 'www.carbonstealth.eu'])['source'] === null, 'преход вътре в сайта няма източник');
ok($ev(['t' => 'view', 'p' => '/', 'r' => 'https://site.it/pagina?email=a@b.it'])['source'] === '(other)' && $ev(['t' => 'view', 'p' => '/', 'r' => '10.0.0.5'])['source'] === '(other)' && $ev(['t' => 'view', 'p' => '/', 'r' => str_repeat('a', 300) . '.com'])['source'] === '(other)', 'адрес с път, IP или прекалено дълъг хост → „(other)“, без съдържанието му');
$d = [];
foreach (['google.com', null, null] as $src) $d = cs_stats_add($d, ['type' => 'view', 'path' => '/', 'source' => $src]);
ok($d['t']['view'] === 3 && $d['t']['visit'] === 1 && $d['s'] === ['google.com' => 1], 'три отваряния, едно посещение, един източник');

section('С5 · контакти');
foreach (['whatsapp', 'phone', 'email', 'form'] as $t) $d = cs_stats_add($d, ['type' => $t, 'path' => '/contatti/', 'source' => null]);
ok($d['t']['whatsapp'] === 1 && $d['t']['phone'] === 1 && $d['t']['email'] === 1 && $d['t']['form'] === 1 && $d['p']['/contatti/'] === ['v' => 0, 'c' => 4] && $d['p']['/']['v'] === 3, 'броят се по вид и по страница');

section('С6 · тавани и срок');
$big = [];
for ($i = 0; $i < 260; $i++) $big = cs_stats_add($big, ['type' => 'view', 'path' => '/', 'source' => "h$i.example"]);
ok(count($big['s']) === 201 && $big['s']['(other)'] === 60 && $big['t']['visit'] === 260, 'над 200 източника отиват в „(other)“, бройката е вярна');
$full = ['t' => ['view' => CS_STATS_DAY_MAX, 'visit' => 5]];
ok(cs_stats_add($full, ['type' => 'view', 'path' => '/', 'source' => null]) === $full, 'след тавана на отварянията за деня те не се добавят');
$d = cs_stats_add($full, ['type' => 'phone', 'path' => '/', 'source' => null]);
ok(($d['t']['phone'] ?? 0) === 1 && $d['p']['/']['c'] === 1, 'контакт се брои и след тавана на отварянията');
$d = ['t' => ['phone' => CS_STATS_CONTACT_MAX]];
ok(cs_stats_add($d, ['type' => 'phone', 'path' => '/', 'source' => null]) === $d && (cs_stats_add($d, ['type' => 'form', 'path' => '/', 'source' => null])['t']['form'] ?? 0) === 1, 'всеки вид контакт има собствен таван');
$d = cs_stats_add($big, ['type' => 'view', 'path' => '/', 'source' => 'google.com']);
$d = cs_stats_add($d, ['type' => 'view', 'path' => '/', 'source' => 'chatgpt.com']);
ok(($d['s']['google.com'] ?? 0) === 1 && ($d['s']['chatgpt.com'] ?? 0) === 1 && $d['s']['(other)'] === 60, 'запълнен с измислени имена списък не скрива търсачките');
$today = cs_stats_today();
$old = date('Y-m-d', strtotime($today . ' -14 months')); $keep = date('Y-m-d', strtotime($today . ' -12 months'));
file_put_contents(cs_stats_file($old), '{}'); file_put_contents(cs_stats_file($old) . '.lock', ''); file_put_contents(cs_stats_file($keep), '{}');
cs_stats_prune($today);
ok(!is_file(cs_stats_file($old)) && !is_file(cs_stats_file($old) . '.lock') && is_file(cs_stats_file($keep)), 'дни отпреди 13 месеца се трият, по-новите остават');

// ── истинският сървър ─────────────────────────────────────────────────────────
$PORT = random_int(20000, 40000);
$proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:$PORT", '-t', $WEB], [1 => ['file', $TMP . '/out', 'w'], 2 => ['file', $TMP . '/err', 'w']], $pipes, $WEB, $ENV);
register_shutdown_function(function () use (&$proc, $TMP) { if (is_resource($proc)) { proc_terminate($proc); proc_close($proc); } exec('rm -rf ' . escapeshellarg($TMP)); });
for ($i = 0; $i < 50; $i++) { $c = @fsockopen('127.0.0.1', $PORT, $e, $s, 0.1); if ($c) { fclose($c); break; } usleep(100000); }
const O = 'Origin: https://carbonstealth.eu';
function http(string $method, string $path, array $h = [], ?string $body = null): array {
    global $PORT;
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $h), 'content' => $body ?? '', 'user_agent' => UA, 'ignore_errors' => true, 'timeout' => 30]]);
    $r = @file_get_contents("http://127.0.0.1:$PORT$path", false, $ctx);
    $st = preg_match('#^HTTP/\S+\s+(\d+)#', $http_response_header[0] ?? '', $mm) ? (int)$mm[1] : 0;
    return [$st, json_decode((string)$r, true), (string)$r, implode("\n", $http_response_header ?? [])];
}
$FILE = cs_stats_file($today);

section('С9 · библиотеката не е входна точка');
[$st, , $b] = http('GET', '/api/_stats.php');
ok($st === 404 && trim($b) === '', 'GET /api/_stats.php → 404 без съдържание');

section('С1, С2 · запис през сървъра');
[$st, , $b, $h] = http('POST', '/api/stats.php', [O, 'Content-Type: text/plain'], '{"t":"view","p":"/contatti/","r":"www.google.com","email":"ana@example.it"}');
$raw = (string)@file_get_contents($FILE);
ok($st === 204 && $b === '' && stripos($h, 'Set-Cookie') === false, 'POST → 204 без съдържание и без бисквитка');
ok($raw === '{"t":{"view":1,"visit":1},"p":{"/contatti/":{"v":1,"c":0}},"s":{"google.com":1}}', 'във файла са само сборове');
ok(strpos($raw, '127.0.0.1') === false && stripos($raw, 'iphone') === false && strpos($raw, 'ana@') === false && (fileperms($FILE) & 0777) === 0600, 'няма IP, браузър или подадени данни; файлът е 0600');
$bad = [['{"t":"view","p":"/contatti/"}', []], ['не е json', [O]], ['[]', [O]], ['{"t":"view","p":"/' . str_repeat('a', 5000) . '"}', [O]], ['{"t":"view","p":"/","r":""}', [O, 'DNT: 1']]];
$codes = array_map(fn($x) => http('POST', '/api/stats.php', $x[1], $x[0])[0], $bad);
ok((string)file_get_contents($FILE) === $raw && $codes === [204, 204, 204, 204, 204], 'без Origin, грешен JSON, огромно тяло и DNT → 204 и нищо не се променя');
[$st] = http('DELETE', '/api/stats.php', [O]);
ok($st === 405, 'друг метод → 405');

section('С8 · едновременни заявки');
$mh = curl_multi_init(); $hs = [];
for ($i = 0; $i < 60; $i++) {
    $c = curl_init("http://127.0.0.1:$PORT/api/stats.php");
    curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => '{"t":"whatsapp","p":"/"}', CURLOPT_HTTPHEADER => [O], CURLOPT_USERAGENT => UA, CURLOPT_RETURNTRANSFER => true, CURLOPT_PROXY => '', CURLOPT_TIMEOUT => 30]);
    curl_multi_add_handle($mh, $c); $hs[] = $c;
}
do { curl_multi_exec($mh, $run); curl_multi_select($mh, 0.2); } while ($run > 0);
foreach ($hs as $c) curl_multi_remove_handle($mh, $c);
curl_multi_close($mh);
ok((json_decode((string)file_get_contents($FILE), true)['t']['whatsapp'] ?? 0) === 60, '60 едновременни клика → точно 60');

section('С7 · отчетът');
[$st] = http('GET', '/api/stats.php?days=30');
ok($st === 401, 'без сесия → 401');
$tok = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
file_put_contents("$LOGS/admin_sessions.json", json_encode([hash('sha256', $tok) => ['email' => 'admin@carbonstealth.eu', 'created' => time(), 'last_seen' => time()]]));
[$st] = http('GET', '/api/stats.php?days=30', ["Cookie: __Host-cs_admin=$tok"]);
ok($st === 403, 'сесия без X-CS-Admin → 403');
file_put_contents(cs_stats_file(date('Y-m-d', strtotime($today . ' -35 days'))), '{"t":{"view":10,"visit":4,"phone":2},"p":{"/":{"v":10,"c":2}},"s":{"bing.com":4}}');
$ADM = ["Cookie: __Host-cs_admin=$tok", 'X-CS-Admin: 1'];
[$st, $j] = http('GET', '/api/stats.php?days=30', $ADM);
ok($st === 200 && ($j['ok'] ?? false) && count($j['days']) === 30 && end($j['days'])['d'] === $today && end($j['days'])['view'] === 1, '30 дни по ред, последният е днес');
ok(($j['total']['whatsapp'] ?? 0) === 60 && ($j['total']['contacts'] ?? 0) === 60 && ($j['prev']['view'] ?? 0) === 10 && ($j['prev']['contacts'] ?? 0) === 2, 'сборът и предишният период са верни');
ok(($j['pages'][0] ?? null) === ['p' => '/', 'v' => 0, 'c' => 60] && ($j['sources'][0] ?? null) === ['s' => 'google.com', 'n' => 1], 'страниците са подредени по контакти, после по отваряния');
[, $j] = http('GET', '/api/stats.php?days=99999', $ADM);
ok(count($j['days'] ?? []) === 365, 'периодът е ограничен до 365 дни');

echo "\n" . ($fail === 0 ? "ВСИЧКО МИНАВА" : "ПАДАТ: $fail") . " · минават $pass\n";
exit($fail === 0 ? 0 : 1);
