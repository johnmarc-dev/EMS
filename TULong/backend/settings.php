<?php
declare(strict_types=1);

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) {
    throw new RuntimeException('Missing backend/config.php. Copy backend/config.example.php to get started.');
}
if (!defined('TULONG_CONFIG_ACCESS')) {
    define('TULONG_CONFIG_ACCESS', true);
}
$settings = require $configFile;
if (!is_array($settings)) {
    throw new RuntimeException('Invalid backend/config.php.');
}
foreach (['host', 'database', 'username', 'password'] as $key) {
    if (!is_string($settings[$key] ?? null) || ($key !== 'password' && trim($settings[$key]) === '')) {
        throw new RuntimeException("Invalid $key in backend/config.php.");
    }
}
$port = filter_var($settings['port'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1,'max_range'=>65535]]);
if ($port === false) {
    throw new RuntimeException('Invalid port in backend/config.php.');
}
$settings['port'] = $port;
return $settings;
