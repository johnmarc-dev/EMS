<?php
declare(strict_types=1);

// Process variables take precedence over the private .env file.
$path = getenv('TULONG_ENV_FILE') ?: dirname(__DIR__,2).'/.env';
$values = [];
if (is_file($path)) {
    $lines = file($path, FILE_IGNORE_NEW_LINES);
    if ($lines === false) throw new RuntimeException('Cannot read the environment file.');
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') continue;
        if (!preg_match('/^([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/D', $line, $parts)) {
            throw new RuntimeException('Invalid environment file format.');
        }
        $value = $parts[2];
        if (str_starts_with($value, '"')) {
            $value = json_decode($value, true, 2, JSON_THROW_ON_ERROR);
        } elseif (str_starts_with($value, "'") && str_ends_with($value, "'")) {
            $value = substr($value, 1, -1);
        }
        $values[$parts[1]] = $value;
    }
}
$settings = [];
foreach (['host'=>'DB_HOST','port'=>'DB_PORT','database'=>'DB_DATABASE',
          'username'=>'DB_USERNAME','password'=>'DB_PASSWORD',
          'bootstrap_super_admin_password'=>'BOOTSTRAP_SUPER_ADMIN_PASSWORD'] as $key=>$variable) {
    $env = getenv($variable);
    $settings[$key] = $env !== false ? $env : ($values[$variable] ?? '');
}
if (!filter_var($settings['port'], FILTER_VALIDATE_INT, ['options'=>['min_range'=>1,'max_range'=>65535]]) ||
    $settings['host'] === '' || $settings['username'] === '' || $settings['database'] === '') {
    throw new RuntimeException('Missing database settings.');
}
$settings['port'] = (int)$settings['port'];
return $settings;
