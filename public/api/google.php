<?php
declare(strict_types=1);

// Google OAuth for NEXUS. Secrets and tokens never leave the PHP session.
const NEXUS_GOOGLE_REDIRECT = 'https://matheusfilgueiras.com/api/google/callback';
const NEXUS_GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.file';

header('Cache-Control: no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');

function nx_reply(int $status, array $payload): never {
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function nx_config(): array {
    $id = trim((string) (getenv('NEXUS_GOOGLE_CLIENT_ID') ?: ''));
    $secret = trim((string) (getenv('NEXUS_GOOGLE_CLIENT_SECRET') ?: ''));
    if ($id !== '' && $secret !== '') return [$id, $secret];
    $file = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . '.nexus-google-oauth.json';
    if (is_readable($file)) {
        $config = json_decode((string) file_get_contents($file), true);
        if (is_array($config)) {
            $id = trim((string) ($config['client_id'] ?? ''));
            $secret = trim((string) ($config['client_secret'] ?? ''));
        }
    }
    return [$id, $secret];
}

function nx_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('nexus_google');
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/api/google', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
    session_start();
}

function nx_post_guard(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') nx_reply(405, ['error' => 'Método não permitido.']);
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== 'https://matheusfilgueiras.com') nx_reply(403, ['error' => 'Origem não autorizada.']);
    if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') nx_reply(415, ['error' => 'Envie JSON.']);
}

function nx_body(int $limit = 1000000): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > $limit) nx_reply(413, ['error' => 'Dados acima do limite.']);
    $body = json_decode($raw, true);
    if (!is_array($body)) nx_reply(400, ['error' => 'JSON inválido.']);
    return $body;
}

function nx_http(string $url, string $method = 'GET', ?string $body = null, array $headers = []): array {
    if (!function_exists('curl_init')) nx_reply(503, ['error' => 'PHP cURL indisponível no servidor.']);
    $ch = curl_init($url);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 20, CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => false]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $raw = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if (!is_string($raw) || $status === 0) nx_reply(502, ['error' => 'Não foi possível contatar o Google.']);
    $json = json_decode($raw, true);
    return [$status, is_array($json) ? $json : []];
}

function nx_token(): string {
    $token = $_SESSION['google_token'] ?? null;
    if (!is_array($token)) nx_reply(401, ['error' => 'Conecte sua conta Google.']);
    if (($token['expires_at'] ?? 0) > time() + 60 && !empty($token['access_token'])) return (string) $token['access_token'];
    $refresh = (string) ($token['refresh_token'] ?? '');
    if ($refresh === '') nx_reply(401, ['error' => 'Sessão expirada. Conecte novamente.']);
    [$id, $secret] = nx_config();
    [$status, $data] = nx_http('https://oauth2.googleapis.com/token', 'POST', http_build_query([
        'client_id' => $id, 'client_secret' => $secret, 'refresh_token' => $refresh,
        'grant_type' => 'refresh_token']), ['Content-Type: application/x-www-form-urlencoded']);
    if ($status !== 200 || empty($data['access_token'])) nx_reply(401, ['error' => 'Autorização expirada. Conecte novamente.']);
    $_SESSION['google_token']['access_token'] = $data['access_token'];
    $_SESSION['google_token']['expires_at'] = time() + (int) ($data['expires_in'] ?? 3600);
    return (string) $data['access_token'];
}

function nx_google(string $url, string $method = 'GET', ?string $body = null, array $extra = []): array {
    return nx_http($url, $method, $body, array_merge(['Authorization: Bearer ' . nx_token()], $extra));
}

function nx_redirect(string $result): never {
    header('Location: /nexus/?google=' . rawurlencode($result), true, 303);
    exit;
}

$route = (string) ($_GET['route'] ?? '');
[$clientId, $clientSecret] = nx_config();
if ($route === 'status') {
    nx_session();
    nx_reply(200, ['configured' => $clientId !== '' && $clientSecret !== '',
        'connected' => isset($_SESSION['google_token'])]);
}
if ($clientId === '' || $clientSecret === '') nx_reply(503, ['error' => 'Credenciais Google ainda não configuradas no servidor.']);

if ($route === 'start') {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') nx_reply(405, ['error' => 'Método não permitido.']);
    nx_session();
    session_regenerate_id(true);
    $state = bin2hex(random_bytes(24));
    $verifier = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    $_SESSION['google_oauth_state'] = $state;
    $_SESSION['google_pkce_verifier'] = $verifier;
    $_SESSION['google_oauth_started'] = time();
    $params = ['client_id' => $clientId, 'redirect_uri' => NEXUS_GOOGLE_REDIRECT,
        'response_type' => 'code', 'scope' => NEXUS_GOOGLE_SCOPES, 'state' => $state,
        'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        'code_challenge_method' => 'S256', 'access_type' => 'offline', 'prompt' => 'consent'];
    header('Location: https://accounts.google.com/o/oauth2/v2/auth?' . http_build_query($params, '', '&', PHP_QUERY_RFC3986), true, 302);
    exit;
}

if ($route === 'callback') {
    nx_session();
    $state = (string) ($_GET['state'] ?? '');
    $expected = (string) ($_SESSION['google_oauth_state'] ?? '');
    $started = (int) ($_SESSION['google_oauth_started'] ?? 0);
    $verifier = (string) ($_SESSION['google_pkce_verifier'] ?? '');
    unset($_SESSION['google_oauth_state'], $_SESSION['google_oauth_started'], $_SESSION['google_pkce_verifier']);
    if ($state === '' || $expected === '' || !hash_equals($expected, $state) || time() - $started > 600) nx_redirect('state_error');
    if (isset($_GET['error'])) nx_redirect('denied');
    $code = (string) ($_GET['code'] ?? '');
    if ($code === '' || $verifier === '') nx_redirect('code_error');
    [$status, $data] = nx_http('https://oauth2.googleapis.com/token', 'POST', http_build_query([
        'client_id' => $clientId, 'client_secret' => $clientSecret,
        'redirect_uri' => NEXUS_GOOGLE_REDIRECT, 'grant_type' => 'authorization_code',
        'code' => $code, 'code_verifier' => $verifier]), ['Content-Type: application/x-www-form-urlencoded']);
    if ($status !== 200 || empty($data['access_token'])) nx_redirect('token_error');
    session_regenerate_id(true);
    $_SESSION['google_token'] = ['access_token' => $data['access_token'],
        'refresh_token' => $data['refresh_token'] ?? '',
        'expires_at' => time() + (int) ($data['expires_in'] ?? 3600)];
    nx_redirect('connected');
}

nx_session();
if ($route === 'disconnect') {
    nx_post_guard();
    $refresh = (string) ($_SESSION['google_token']['refresh_token'] ?? '');
    if ($refresh !== '') nx_http('https://oauth2.googleapis.com/revoke', 'POST', http_build_query(['token' => $refresh]), ['Content-Type: application/x-www-form-urlencoded']);
    unset($_SESSION['google_token']);
    nx_reply(200, ['connected' => false]);
}
if ($route === 'calendar/events') {
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') {
        [$status, $data] = nx_google('https://www.googleapis.com/calendar/v3/calendars/primary/events?' . http_build_query([
            'timeMin' => gmdate('Y-m-d\TH:i:s\Z', strtotime('-30 days')),
            'maxResults' => 100, 'singleEvents' => 'true', 'orderBy' => 'startTime']));
        nx_reply($status, $status === 200 ? ['events' => $data['items'] ?? []] : ['error' => 'Falha ao consultar o Calendar.']);
    }
    nx_post_guard();
    $body = nx_body(12000);
    $title = trim((string) ($body['title'] ?? ''));
    $start = (string) ($body['start'] ?? '');
    $end = (string) ($body['end'] ?? '');
    if ($title === '' || strlen($title) > 180 || !strtotime($start) || !strtotime($end) || strtotime($end) <= strtotime($start)) nx_reply(400, ['error' => 'Título e período válidos são obrigatórios.']);
    $event = ['summary' => $title, 'start' => ['dateTime' => date(DATE_ATOM, strtotime($start))],
        'end' => ['dateTime' => date(DATE_ATOM, strtotime($end))]];
    [$status, $data] = nx_google('https://www.googleapis.com/calendar/v3/calendars/primary/events', 'POST',
        json_encode($event, JSON_UNESCAPED_UNICODE), ['Content-Type: application/json']);
    nx_reply($status, $status === 200 || $status === 201 ? ['event' => $data] : ['error' => 'Falha ao criar evento no Calendar.']);
}
if ($route === 'drive/files') {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') nx_reply(405, ['error' => 'Método não permitido.']);
    [$status, $data] = nx_google('https://www.googleapis.com/drive/v3/files?' . http_build_query([
        'fields' => 'files(id,name,mimeType,webViewLink,createdTime),nextPageToken', 'pageSize' => 100,
        'q' => 'trashed = false', 'orderBy' => 'createdTime desc']));
    nx_reply($status, $status === 200 ? ['files' => $data['files'] ?? []] : ['error' => 'Falha ao consultar o Drive.']);
}
if ($route === 'drive/backup') {
    nx_post_guard();
    $body = nx_body(1000000);
    $backup = $body['backup'] ?? null;
    if (!is_array($backup) || ($backup['version'] ?? null) !== 2) nx_reply(400, ['error' => 'Backup NEXUS inválido.']);
    $json = json_encode($backup, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $boundary = 'nx' . bin2hex(random_bytes(12));
    $name = 'nexus-backup-' . gmdate('Y-m-d-His') . '.json';
    $multipart = '--' . $boundary . "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" . json_encode(['name' => $name, 'mimeType' => 'application/json']) . "\r\n"
        . '--' . $boundary . "\r\nContent-Type: application/json\r\n\r\n" . $json . "\r\n--" . $boundary . "--\r\n";
    [$status, $data] = nx_google('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
        'POST', $multipart, ['Content-Type: multipart/related; boundary=' . $boundary]);
    nx_reply($status, $status === 200 ? ['file' => $data] : ['error' => 'Falha ao salvar backup no Drive.']);
}
nx_reply(404, ['error' => 'Rota não encontrada.']);
