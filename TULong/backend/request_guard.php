<?php
declare(strict_types=1);

function isAllowedAppRequest(): bool {
    $host = strtolower($_SERVER['HTTP_HOST'] ?? '');
    $host = preg_replace('/:\d+$/D', '', $host);
    $serverName = strtolower($_SERVER['SERVER_NAME'] ?? '');
    $remoteAddress = $_SERVER['REMOTE_ADDR'] ?? '';
    $localHosts = ['localhost','127.0.0.1','::1','[::1]'];
    $isLocal = in_array($remoteAddress, ['127.0.0.1','::1'], true)
        && in_array($host, $localHosts, true)
        && in_array($serverName, $localHosts, true);
    $isHosted = $host === 'tulong.freehosting.dev'
        && $serverName === 'tulong.freehosting.dev'
        && isset($_SERVER['HTTPS'])
        && $_SERVER['HTTPS'] !== ''
        && strtolower($_SERVER['HTTPS']) !== 'off';

    return ($isLocal || $isHosted)
        && ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') !== 'cross-site';
}
