<?php
declare(strict_types=1);

function nx_private_root(): string {
    $root = (string) (getenv('NEXUS_PRIVATE_DIR') ?: dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . '.nexus-private');
    if (!is_dir($root) && !mkdir($root, 0700, true) && !is_dir($root)) nx_reply(503, ['error' => 'Armazenamento privado indisponível.']);
    return $root;
}

function nx_storage_key(): string {
    $path = nx_private_root() . DIRECTORY_SEPARATOR . 'master.key';
    if (!is_file($path)) {
        $handle = @fopen($path, 'x');
        if ($handle !== false) {
            fwrite($handle, random_bytes(32));
            fclose($handle);
            @chmod($path, 0600);
        }
    }
    $key = @file_get_contents($path);
    if (!is_string($key) || strlen($key) !== 32) nx_reply(503, ['error' => 'Chave privada indisponível.']);
    return $key;
}

function nx_seal(array $value): string {
    if (!function_exists('openssl_encrypt')) nx_reply(503, ['error' => 'OpenSSL indisponível.']);
    $nonce = random_bytes(12);
    $tag = '';
    $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    $cipher = openssl_encrypt($json, 'aes-256-gcm', nx_storage_key(), OPENSSL_RAW_DATA, $nonce, $tag);
    if ($cipher === false) nx_reply(503, ['error' => 'Falha ao proteger dados.']);
    return base64_encode($nonce . $tag . $cipher);
}

function nx_open(string $sealed): array {
    $raw = base64_decode($sealed, true);
    if ($raw === false || strlen($raw) < 29) nx_reply(503, ['error' => 'Dados privados inválidos.']);
    $json = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', nx_storage_key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    if ($json === false) nx_reply(503, ['error' => 'Não foi possível ler os dados privados.']);
    $data = json_decode($json, true);
    if (!is_array($data)) nx_reply(503, ['error' => 'Dados privados inválidos.']);
    return $data;
}

function nx_subject(): string {
    $sub = (string) ($_SESSION['google_sub'] ?? '');
    if (!preg_match('/^[A-Za-z0-9_-]{10,255}$/', $sub)) nx_reply(401, ['error' => 'Conecte sua conta Google.']);
    return $sub;
}

function nx_private_path(string $kind, ?string $sub = null): string {
    $hash = hash('sha256', $sub ?? nx_subject());
    return nx_private_root() . DIRECTORY_SEPARATOR . $kind . '-' . $hash . '.enc';
}

function nx_read_private(string $kind, ?string $sub = null): array {
    $path = nx_private_path($kind, $sub);
    $raw = @file_get_contents($path);
    return $raw === false ? [] : nx_open($raw);
}

function nx_write_private(string $kind, array $value, ?string $sub = null): void {
    $path = nx_private_path($kind, $sub);
    $tmp = $path . '.' . bin2hex(random_bytes(8)) . '.tmp';
    if (file_put_contents($tmp, nx_seal($value), LOCK_EX) === false) nx_reply(503, ['error' => 'Falha ao salvar no servidor.']);
    @chmod($tmp, 0600);
    if (!rename($tmp, $path)) nx_reply(503, ['error' => 'Falha ao publicar dados no servidor.']);
}

function nx_data_get(): array {
    $saved = nx_read_private('data');
    return is_array($saved['keys'] ?? null) ? $saved['keys'] : [];
}

function nx_data_put(array $changes): void {
    $lockPath = nx_private_path('data') . '.lock';
    $lock = fopen($lockPath, 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) nx_reply(503, ['error' => 'Dados ocupados. Tente novamente.']);
    $keys = nx_data_get();
    foreach ($changes as $key => $value) {
        if (!is_string($key) || !preg_match('/^nexus_[a-z0-9_]{1,90}$/', $key) || !is_string($value) || strlen($value) > 5000000) {
            flock($lock, LOCK_UN); fclose($lock);
            nx_reply(400, ['error' => 'Chave ou valor inválido.']);
        }
        $keys[$key] = $value;
    }
    if (strlen(json_encode($keys)) > 12000000) {
        flock($lock, LOCK_UN); fclose($lock);
        nx_reply(413, ['error' => 'Dados acima do limite de armazenamento.']);
    }
    nx_write_private('data', ['keys' => $keys, 'updated_at' => time()]);
    flock($lock, LOCK_UN); fclose($lock);
}

function nx_file_path(string $id): string {
    if (!preg_match('/^[a-f0-9-]{36}$/i', $id)) nx_reply(400, ['error' => 'ID de arquivo inválido.']);
    $dir = nx_private_root() . DIRECTORY_SEPARATOR . 'files-' . hash('sha256', nx_subject());
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) nx_reply(503, ['error' => 'Pasta privada indisponível.']);
    return $dir . DIRECTORY_SEPARATOR . strtolower($id);
}
