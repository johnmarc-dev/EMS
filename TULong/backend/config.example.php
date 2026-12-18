<?php
declare(strict_types=1);

if (!defined('TULONG_CONFIG_ACCESS')) {
    http_response_code(404);
    exit;
}

return [
    'host' => 'your_mysql_hostname',
    'port' => 3306,
    'database' => 'your_full_prefixed_database_name',
    'username' => 'your_mysql_username',
    'password' => 'replace_with_your_mysql_password',
    'bootstrap_super_admin_password' => ''
];
