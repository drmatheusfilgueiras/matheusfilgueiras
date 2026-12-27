<?php
declare(strict_types=1);

$root = sys_get_temp_dir() . '/nexus-storage-test-' . bin2hex(random_bytes(8));
putenv('NEXUS_PRIVATE_DIR=' . $root);
session_start();
function nx_reply(int $status, array $payload): never {
    throw new RuntimeException($status . ': ' . json_encode($payload));
}
require __DIR__ . '/../public/api/_nexus-storage.php';

$_SESSION['google_sub'] = '12345678901234567890';
nx_write_private('account', ['refresh_token' => 'very-secret-token']);
$encrypted = file_get_contents(nx_private_path('account'));
if (!is_string($encrypted) || str_contains($encrypted, 'very-secret-token')) throw new RuntimeException('Token was not encrypted.');
if (nx_read_private('account')['refresh_token'] !== 'very-secret-token') throw new RuntimeException('Cannot decrypt token.');
nx_data_put(['nexus_phase2_local_v2' => '{"version":2}']);
if (nx_data_get()['nexus_phase2_local_v2'] !== '{"version":2}') throw new RuntimeException('Cannot read saved data.');
$_SESSION['google_sub'] = '09876543210987654321';
if (nx_data_get() !== []) throw new RuntimeException('Accounts can read each other.');
nx_data_put(['nexus_phase2_local_v2' => '{"version":2,"records":[]}']);
$_SESSION['google_sub'] = '12345678901234567890';
if (nx_data_get()['nexus_phase2_local_v2'] !== '{"version":2}') throw new RuntimeException('Account data was overwritten.');

foreach (glob($root . '/*') ?: [] as $file) unlink($file);
rmdir($root);
echo "NEXUS private storage OK\n";
