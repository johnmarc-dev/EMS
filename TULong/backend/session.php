<?php
declare(strict_types=1);

function startAppSession(): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('TULongSession');
    // Both PHP endpoints share the application root cookie, including pre-move sessions.
    $path = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/', 2)), '/') . '/';
    if ($path === '//') $path = '/';
    $secure = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_set_cookie_params([
        'lifetime'=>0,
        'path'=>$path,
        'secure'=>$secure,
        'httponly'=>true,
        'samesite'=>'Lax'
    ]);
    session_start();
    if (!isset($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
}

function currentSessionUser(PDO $db): ?array {
    $id = $_SESSION['user_id'] ?? null;
    if (!is_int($id) || $id < 1) {
        return null;
    }
    $stmt = $db->prepare(
        "SELECT a.user_id,a.username,a.password_hash,u.name,u.status,u.role,u.subtype,u.barangay_id,b.name AS barangay
         FROM accounts a JOIN users u ON u.id=a.user_id
         LEFT JOIN barangays b ON b.id=u.barangay_id
         WHERE a.user_id=?"
    );
    $stmt->execute([$id]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$user || $user['status'] !== 'Active' ||
        !hash_equals(hash('sha256',$user['password_hash']), $_SESSION['credential'] ?? '')) {
        unset($_SESSION['user_id'],$_SESSION['credential']);
        return null;
    }
    unset($user['password_hash']);
    return $user;
}

function validCsrfHeader(): bool {
    $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    return is_string($provided) && isset($_SESSION['csrf_token']) &&
        hash_equals($_SESSION['csrf_token'], $provided);
}

function establishSession(array $user): array {
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int)$user['user_id'];
    $_SESSION['credential'] = hash('sha256',$user['password_hash']);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    return [
        'name'=>$user['name'],
        'username'=>$user['username'],
        'role'=>$user['role'],
        'subtype'=>$user['subtype'],
        'barangay_id'=>$user['barangay_id'] === null ? null : (int)$user['barangay_id'],
        'barangay'=>$user['barangay'],
        'csrfToken'=>$_SESSION['csrf_token']
    ];
}

function endAppSession(): void {
    $params = session_get_cookie_params();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        setcookie(session_name(), '', [
            'expires'=>time()-42000,
            'path'=>$params['path'],
            'domain'=>$params['domain'],
            'secure'=>$params['secure'],
            'httponly'=>$params['httponly'],
            'samesite'=>$params['samesite'] ?? 'Lax'
        ]);
    }
    session_destroy();
}
