<?php
declare(strict_types=1);

// Google OAuth for NEXUS. Refresh tokens and NEXUS data are encrypted outside public_html.
const NEXUS_GOOGLE_REDIRECT = 'https://matheusfilgueiras.com/api/google/callback';
const NEXUS_GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.file';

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

function nx_origin_guard(): void {
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== 'https://matheusfilgueiras.com') nx_reply(403, ['error' => 'Origem não autorizada.']);
}

function nx_post_guard(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') nx_reply(405, ['error' => 'Método não permitido.']);
    nx_origin_guard();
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
    nx_subject();
    if (!is_array($token)) $token = [];
    if (($token['expires_at'] ?? 0) > time() + 60 && !empty($token['access_token'])) return (string) $token['access_token'];
    $account = nx_read_private('account');
    $refresh = (string) ($account['refresh_token'] ?? '');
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

require_once __DIR__ . '/_nexus-storage.php';

$route = (string) ($_GET['route'] ?? '');
[$clientId, $clientSecret] = nx_config();
if ($route === 'status') {
    nx_session();
    nx_reply(200, ['configured' => $clientId !== '' && $clientSecret !== '',
        'connected' => isset($_SESSION['google_sub']), 'email' => $_SESSION['google_email'] ?? null,
        'account_id' => isset($_SESSION['google_sub']) ? hash('sha256', (string) $_SESSION['google_sub']) : null]);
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
    [$identityStatus, $identity] = nx_http('https://openidconnect.googleapis.com/v1/userinfo', 'GET', null,
        ['Authorization: Bearer ' . $data['access_token']]);
    if ($identityStatus !== 200 || empty($identity['sub']) || ($identity['email_verified'] ?? false) !== true) nx_redirect('identity_error');
    session_regenerate_id(true);
    $_SESSION['google_sub'] = (string) $identity['sub'];
    $_SESSION['google_email'] = (string) ($identity['email'] ?? '');
    $previous = nx_read_private('account');
    $refresh = (string) ($data['refresh_token'] ?? $previous['refresh_token'] ?? '');
    nx_write_private('account', ['email' => $_SESSION['google_email'], 'refresh_token' => $refresh]);
    $_SESSION['google_token'] = ['access_token' => $data['access_token'],
        'expires_at' => time() + (int) ($data['expires_in'] ?? 3600)];
    nx_redirect('connected');
}

nx_session();
if ($route === 'disconnect') {
    nx_post_guard();
    $account = nx_read_private('account');
    $refresh = (string) ($account['refresh_token'] ?? '');
    if ($refresh !== '') nx_http('https://oauth2.googleapis.com/revoke', 'POST', http_build_query(['token' => $refresh]), ['Content-Type: application/x-www-form-urlencoded']);
    nx_write_private('account', ['email' => $account['email'] ?? '', 'refresh_token' => '']);
    unset($_SESSION['google_token'], $_SESSION['google_sub'], $_SESSION['google_email']);
    nx_reply(200, ['connected' => false]);
}
if ($route === 'nexus/data') {
    nx_subject();
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET') nx_reply(200, ['keys' => nx_data_get()]);
    nx_post_guard();
    $body = nx_body(12000000);
    if (!is_array($body['changes'] ?? null)) nx_reply(400, ['error' => 'Alterações inválidas.']);
    nx_data_put($body['changes']);
    nx_reply(200, ['saved' => true]);
}
if ($route === 'nexus/file') {
    nx_subject();
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if ($method === 'POST') {
        nx_origin_guard();
        $upload = $_FILES['file'] ?? null;
        if (!is_array($upload) || ($upload['error'] ?? 1) !== UPLOAD_ERR_OK || ($upload['size'] ?? 0) > 25000000) nx_reply(400, ['error' => 'Arquivo inválido ou acima de 25 MB.']);
        $name = substr(basename((string) ($upload['name'] ?? 'arquivo')), 0, 180);
        $mime = (string) ($upload['type'] ?? '');
        $model = preg_match('/\.(stl|ply|glb|gltf|obj)$/i', $name) && in_array($mime, ['', 'application/octet-stream', 'model/stl', 'model/gltf-binary', 'model/gltf+json', 'model/obj'], true);
        if (!preg_match('#^(image/(png|jpeg|webp|gif)|audio/(mpeg|mp4|ogg|wav|webm)|video/(mp4|webm|ogg)|application/pdf)$#i', $mime) && !$model) nx_reply(400, ['error' => 'Formato de arquivo não permitido.']);
        if ($mime === '') $mime = 'application/octet-stream';
        $id = (string) ($_POST['id'] ?? '');
        if ($id === '') {
            $random = bin2hex(random_bytes(16));
            $id = substr($random, 0, 8) . '-' . substr($random, 8, 4) . '-4' . substr($random, 13, 3) . '-a' . substr($random, 17, 3) . '-' . substr($random, 20, 12);
        }
        $path = nx_file_path($id);
        if (!is_file($path)) {
            $tmp = $path . '.tmp';
            if (!move_uploaded_file((string) $upload['tmp_name'], $tmp) || !rename($tmp, $path)) nx_reply(503, ['error' => 'Falha ao salvar arquivo.']);
            @chmod($path, 0600);
            file_put_contents($path . '.meta', json_encode(['name' => $name, 'type' => $mime]), LOCK_EX);
        }
        nx_reply(200, ['id' => $id, 'name' => $name, 'type' => $mime]);
    }
    $id = (string) ($_GET['id'] ?? '');
    $path = nx_file_path($id);
    if ($method === 'DELETE') {
        nx_origin_guard();
        @unlink($path); @unlink($path . '.meta');
        nx_reply(200, ['deleted' => true]);
    }
    if ($method !== 'GET') nx_reply(405, ['error' => 'Método não permitido.']);
    if (!is_file($path)) nx_reply(404, ['error' => 'Arquivo não encontrado.']);
    $meta = json_decode((string) @file_get_contents($path . '.meta'), true);
    header('Content-Type: ' . (is_array($meta) ? ($meta['type'] ?? 'application/octet-stream') : 'application/octet-stream'));
    header('Content-Disposition: attachment');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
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
