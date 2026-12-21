<?php
/**
 * Carbon Stealth VCC — статистика на посещенията.
 *   POST (от сайта, public/js/cs-stats.js)  → брои едно събитие; винаги 204, без бисквитка и без обяснение
 *   GET  ?days=30 (само с админ сесия)      → отчет за панела
 * Какво се пази и какво не: api/_stats.php.
 */
declare(strict_types=1);
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
require_once __DIR__ . '/_auth.php';
require_once __DIR__ . '/_stats.php';
require_once __DIR__ . '/_retention.php';

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'POST') {
    $raw = (string)file_get_contents('php://input', false, null, 0, 1025);
    $in = strlen($raw) <= 1024 ? json_decode($raw, true, 3) : null;
    $ev = is_array($in) ? cs_stats_event($in, $_SERVER, dirname(__DIR__)) : null;
    if ($ev !== null) cs_stats_record($ev);
    cs_retention_daily();
    http_response_code(204);
    exit;
}
if ($method === 'GET') {
    cs_require_admin();
    cs_json_exit(200, cs_stats_report((int)($_GET['days'] ?? 30)));
}
http_response_code(405);
