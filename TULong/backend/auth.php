<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function authRespond(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

final class AuthInputError extends RuntimeException {
    public int $status;
    public function __construct(string $message, int $status=400) {
        parent::__construct($message);
        $this->status = $status;
    }
}

final class BootstrapSetupError extends RuntimeException {}

if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true) ||
    !in_array(strtolower($_SERVER['SERVER_NAME'] ?? ''), ['localhost', '127.0.0.1', '::1', '[::1]'], true) ||
    ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') {
    authRespond(403, ['error'=>'Open this application on localhost.']);
}

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET','POST'], true)) {
    authRespond(405, ['error'=>'Unsupported request.']);
}

require __DIR__ . '/session.php';
require_once __DIR__ . '/activity.php';
require_once __DIR__ . '/profile.php';
startAppSession();

function rememberCookieOptions(int $expires): array {
    $params = session_get_cookie_params();
    return [
        'expires'=>$expires,
        'path'=>$params['path'],
        'secure'=>$params['secure'],
        'httponly'=>true,
        'samesite'=>'Lax'
    ];
}

function clearRememberCookie(PDO $db): void {
    $token = $_COOKIE['TULongRemember'] ?? '';
    if (is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token)) {
        $db->prepare('DELETE FROM remember_tokens WHERE token_hash=?')
           ->execute([hash('sha256', $token)]);
    }
    unset($_COOKIE['TULongRemember']);
    if (!setcookie('TULongRemember', '', rememberCookieOptions(time()-3600))) {
        throw new RuntimeException('Could not clear the remember-me cookie.');
    }
}

function issueRememberCookie(PDO $db, int $accountId): void {
    $token = bin2hex(random_bytes(32));
    $expires = time() + 30 * 24 * 60 * 60;
    $db->beginTransaction();
    try {
        $check = $db->prepare('SELECT password_hash FROM accounts WHERE id=? FOR UPDATE');
        $check->execute([$accountId]);
        if (!hash_equals($_SESSION['credential'],hash('sha256',(string)$check->fetchColumn()))) {
            throw new AuthInputError('Sign in again with your new password.',401);
        }
        $db->exec('DELETE FROM remember_tokens WHERE expires_at<=UTC_TIMESTAMP()');
        $oldToken = $_COOKIE['TULongRemember'] ?? '';
        if (is_string($oldToken) && preg_match('/^[a-f0-9]{64}$/D', $oldToken)) {
            $db->prepare('DELETE FROM remember_tokens WHERE token_hash=?')
               ->execute([hash('sha256', $oldToken)]);
        }
        $db->prepare(
            'INSERT INTO remember_tokens (account_id,token_hash,expires_at)
             VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY))'
        )->execute([$accountId,hash('sha256', $token)]);
        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
    unset($_COOKIE['TULongRemember']);
    if (!setcookie('TULongRemember', $token, rememberCookieOptions($expires))) {
        throw new RuntimeException('Could not set the remember-me cookie.');
    }
}

function restoreRememberedSession(PDO $db): ?array {
    $token = $_COOKIE['TULongRemember'] ?? '';
    if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/D', $token)) {
        if (isset($_COOKIE['TULongRemember'])) clearRememberCookie($db);
        return null;
    }
    $tokenHash = hash('sha256', $token);
    $stmt = $db->prepare(
        'SELECT rt.account_id,a.user_id,a.username,a.password_hash,u.name,u.status,u.role,u.subtype,u.barangay_id,b.name AS barangay
         FROM remember_tokens rt
         JOIN accounts a ON a.id=rt.account_id
         JOIN users u ON u.id=a.user_id
         LEFT JOIN barangays b ON b.id=u.barangay_id
         WHERE rt.token_hash=? AND rt.expires_at>UTC_TIMESTAMP()'
    );
    $stmt->execute([$tokenHash]);
    $account = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$account || $account['status'] !== 'Active') {
        clearRememberCookie($db);
        return null;
    }
    $user = establishSession([
        'password_hash'=>$account['password_hash'],
        'user_id'=>(int)$account['user_id'],
        'name'=>$account['name'],
        'username'=>$account['username'],
        'role'=>$account['role'],
        'subtype'=>$account['subtype'],
        'barangay_id'=>$account['barangay_id'] === null ? null : (int)$account['barangay_id'],
        'barangay'=>$account['barangay']
    ]);
    issueRememberCookie($db, (int)$account['account_id']);
    return $user;
}

function ensureBootstrapSuperAdmin(PDO $db, array $config): void {
    $db->beginTransaction();
    try {
        $stmt = $db->prepare(
            'SELECT a.user_id,u.role
             FROM accounts a JOIN users u ON u.id=a.user_id
             WHERE a.username=? FOR UPDATE'
        );
        $stmt->execute(['Super_Admin']);
        $account = $stmt->fetch(PDO::FETCH_ASSOC);
        $needsPassword = !$account || $account['role'] !== 'Super Admin';
        $passwordHash = null;
        if ($needsPassword) {
            $password = $config['bootstrap_super_admin_password'] ?? '';
            $characters = is_string($password) ? preg_match_all('/./us', $password) : false;
            if ($characters === false || $characters < 12 || strlen($password) > 72) {
                throw new BootstrapSetupError(
                    'Set bootstrap_super_admin_password in backend/config.php to at least 12 characters and at most 72 bytes to create Super_Admin.'
                );
            }
            $passwordHash = password_hash($password, PASSWORD_DEFAULT);
            if (!is_string($passwordHash)) {
                throw new RuntimeException('Bootstrap password hashing failed.');
            }
        }

        if (!$account) {
            $db->prepare("INSERT INTO users (name,role,subtype,status) VALUES ('Super_Admin','Super Admin','Administrator','Active')")
               ->execute();
            $userId = (int)$db->lastInsertId();
            $db->prepare('INSERT INTO accounts (user_id,username,password_hash) VALUES (?,\'Super_Admin\',?)')
               ->execute([$userId,$passwordHash]);
        } else {
            $db->prepare(
                "UPDATE users SET role='Super Admin',subtype='Administrator',
                    barangay_id=NULL,status='Active',revision=revision+1
                 WHERE id=? AND (role<>'Super Admin' OR subtype<>'Administrator'
                    OR barangay_id IS NOT NULL OR status<>'Active')"
            )
               ->execute([(int)$account['user_id']]);
            $db->prepare("UPDATE accounts SET username='Super_Admin' WHERE user_id=?")
               ->execute([(int)$account['user_id']]);
            if ($passwordHash !== null) {
                $db->prepare('UPDATE accounts SET password_hash=? WHERE user_id=?')
                   ->execute([$passwordHash,(int)$account['user_id']]);
            }
        }
        $db->exec(
            "UPDATE users u JOIN accounts a ON a.user_id=u.id
             SET u.role='Admin',u.revision=u.revision+1
             WHERE u.role='Super Admin' AND a.username<>'Super_Admin'"
        );
        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
}

function validateNewPassword(string $password): void {
    $characters = preg_match_all('/./us', $password);
    if ($characters === false || $characters < 12 || strlen($password) > 72) {
        throw new AuthInputError('Password must be at least 12 characters and no more than 72 bytes.');
    }
}

function hashNewPassword(string $password): string {
    $hash = password_hash($password, PASSWORD_DEFAULT);
    if (!is_string($hash)) {
        throw new RuntimeException('Password hashing failed.');
    }
    return $hash;
}

function barangayIdFor(PDO $db, string $name): int {
    $stmt = $db->prepare(
        'INSERT INTO barangays (name) VALUES (?)
         ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)'
    );
    $stmt->execute([$name]);
    return (int)$db->lastInsertId();
}

function validSubtype(string $subtype): bool {
    return in_array($subtype, [
        'Registration Officer','Evacuation Center Personnel','Rescue Team',
        'Driver','Medical Personnel','Evacuee','Public User'
    ], true);
}

try {
    $config = require __DIR__ . '/settings.php';
    $dsn = "mysql:host={$config['host']};port={$config['port']};dbname={$config['database']};charset=utf8mb4";
    $db = new PDO($dsn, $config['username'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false
    ]);
    ensureBootstrapSuperAdmin($db, $config);

    if ($method === 'GET') {
        $user = currentSessionUser($db);
        if ($user === null) {
            $user = restoreRememberedSession($db);
        }
        if (isset($_GET['original'])) {
            if (!$user) authRespond(401, ['error'=>'Sign in again.']);
            serveOriginal($db, (int)$_SESSION['user_id']);
        }
        authRespond(200, [
            'authenticated'=>$user !== null,
            'user'=>$user ? [
                'photo'=>profilePhoto($db,(int)$_SESSION['user_id']),
                'name'=>$user['name'],
                'username'=>$user['username'],
                'role'=>$user['role'],
                'subtype'=>$user['subtype'],
                'barangay'=>$user['barangay']
            ] : null,
            'csrfToken'=>$_SESSION['csrf_token']
        ]);
    }

    $contentType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($contentType === 'multipart/form-data' && ($_POST['action'] ?? '') === 'updateProfile') {
        if (!validCsrfHeader()) authRespond(403, ['error'=>'Refresh the page and try again.']);
        updateProfile($db, $_POST);
    }
    if ($contentType !== 'application/json') {
        authRespond(415, ['error'=>'JSON required.']);
    }
    if (!validCsrfHeader()) {
        authRespond(403, ['error'=>'Refresh the page and try again.']);
    }
    $request = json_decode(file_get_contents('php://input', false, null, 0, 196609), true);
    if (!is_array($request) || !is_string($request['action'] ?? null)) {
        throw new AuthInputError('Invalid request.');
    }

    if (in_array($request['action'],['updateProfile','changePassword'],true)) {
        updateProfile($db,$request);
    }

    if ($request['action'] === 'logout') {
        clearRememberCookie($db);
        endAppSession();
        authRespond(200, ['authenticated'=>false]);
    }

    if ($request['action'] === 'createAdmin') {
        $actor = currentSessionUser($db);
        if (!$actor || $actor['role'] !== 'Super Admin') {
            authRespond(403, ['error'=>'Only Super_Admin can create Admin accounts.']);
        }
        $name = trim(is_string($request['name'] ?? null) ? $request['name'] : '');
        $username = trim(is_string($request['username'] ?? null) ? $request['username'] : '');
        $password = is_string($request['password'] ?? null) ? $request['password'] : '';
        $confirmation = is_string($request['confirmPassword'] ?? null) ? $request['confirmPassword'] : '';
        $barangay = trim(is_string($request['barangay'] ?? null) ? $request['barangay'] : '');
        if (!preg_match('/^.{1,70}$/usD', $name) || strpos($name, chr(0)) !== false) {
            throw new AuthInputError('Enter the Admin name (up to 70 characters).');
        }
        if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/D', $username)) {
            throw new AuthInputError('Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
        }
        if (strcasecmp($username, 'Super_Admin') === 0) {
            throw new AuthInputError('That username is reserved for the Super Admin account.', 409);
        }
        if (!preg_match('/^.{1,70}$/usD', $barangay) || strpos($barangay, chr(0)) !== false) {
            throw new AuthInputError('Enter the Admin’s assigned barangay.');
        }
        validateNewPassword($password);
        if (!hash_equals($password, $confirmation)) {
            throw new AuthInputError('Passwords do not match.');
        }
        $hash = hashNewPassword($password);

        $db->beginTransaction();
        $check = $db->prepare('SELECT id FROM accounts WHERE username=?');
        $check->execute([$username]);
        if ($check->fetchColumn() !== false) {
            $db->rollBack();
            throw new AuthInputError('That username is already registered.', 409);
        }
        $db->prepare(
            "INSERT INTO users (name,role,subtype,barangay_id,status)
             VALUES (?,'Admin','Administrator',?,'Active')"
        )->execute([$name,barangayIdFor($db,$barangay)]);
        $userId = (int)$db->lastInsertId();
        $db->prepare('INSERT INTO accounts (user_id,username,password_hash) VALUES (?,?,?)')
           ->execute([$userId,$username,$hash]);
        recordActivity($db,$actor,'users',$userId,'Admin account created','Created Admin account #'.$userId);
        $db->commit();
        authRespond(201, [
            'account'=>[
                'id'=>$userId,
                'revision'=>1,
                'name'=>$name,
                'username'=>$username,
                'role'=>'Admin',
                'subtype'=>'Administrator',
                'barangay'=>$barangay,
                'status'=>'Active'
            ]
        ]);
    }

    if ($request['action'] === 'createUser') {
        $actor = currentSessionUser($db);
        if (!$actor || !in_array($actor['role'], ['Super Admin','Admin'], true)) {
            authRespond(403, ['error'=>'Only an Admin or Super Admin can create operational User accounts.']);
        }
        $name = trim(is_string($request['name'] ?? null) ? $request['name'] : '');
        $username = trim(is_string($request['username'] ?? null) ? $request['username'] : '');
        $password = is_string($request['password'] ?? null) ? $request['password'] : '';
        $confirmation = is_string($request['confirmPassword'] ?? null) ? $request['confirmPassword'] : '';
        $subtype = is_string($request['subtype'] ?? null) ? $request['subtype'] : '';
        $barangay = trim(is_string($request['barangay'] ?? null) ? $request['barangay'] : '');
        if (!preg_match('/^.{1,70}$/usD', $name) || strpos($name, chr(0)) !== false) {
            throw new AuthInputError('Enter the User name (up to 70 characters).');
        }
        if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/D', $username) ||
            strcasecmp($username, 'Super_Admin') === 0) {
            throw new AuthInputError('Enter a valid, non-reserved username.');
        }
        if (!validSubtype($subtype)) {
            throw new AuthInputError('Choose a valid User subtype.');
        }
        if ($actor['role'] === 'Admin') {
            $barangayId = (int)$actor['barangay_id'];
            $barangay = $actor['barangay'];
            if ($barangayId < 1 || !in_array($subtype, [
                'Registration Officer','Evacuation Center Personnel','Rescue Team',
                'Driver','Medical Personnel','Evacuee','Public User'
            ], true)) {
                authRespond(403, ['error'=>'Your Admin account must have an assigned barangay.']);
            }
        } elseif ($subtype !== 'Public User' || $barangay !== '') {
            if (!preg_match('/^.{1,70}$/usD', $barangay) || strpos($barangay, chr(0)) !== false) {
                throw new AuthInputError('Enter the User’s assigned barangay.');
            }
            $barangayId = null;
        } else {
            $barangayId = null;
        }
        validateNewPassword($password);
        if (!hash_equals($password, $confirmation)) {
            throw new AuthInputError('Passwords do not match.');
        }
        $db->beginTransaction();
        $check = $db->prepare('SELECT id FROM accounts WHERE username=?');
        $check->execute([$username]);
        if ($check->fetchColumn() !== false) {
            $db->rollBack();
            throw new AuthInputError('That username is already registered.', 409);
        }
        if ($actor['role'] === 'Super Admin' && $barangay !== '') {
            $barangayId = barangayIdFor($db,$barangay);
        }
        $db->prepare(
            "INSERT INTO users (name,role,subtype,barangay_id,status)
             VALUES (?,'User',?,?,'Active')"
        )->execute([$name,$subtype,$barangayId]);
        $userId = (int)$db->lastInsertId();
        $db->prepare('INSERT INTO accounts (user_id,username,password_hash) VALUES (?,?,?)')
           ->execute([$userId,$username,hashNewPassword($password)]);
        recordActivity($db,$actor,'users',$userId,'User account created','Created User account #'.$userId);
        $db->commit();
        authRespond(201, [
            'account'=>[
                'id'=>$userId,
                'revision'=>1,
                'name'=>$name,
                'username'=>$username,
                'role'=>'User',
                'subtype'=>$subtype,
                'barangay'=>$barangay,
                'status'=>'Active'
            ]
        ]);
    }

    if ($request['action'] === 'register') {
        $name = trim(is_string($request['name'] ?? null) ? $request['name'] : '');
        $username = trim(is_string($request['username'] ?? null) ? $request['username'] : '');
        $password = is_string($request['password'] ?? null) ? $request['password'] : '';
        $confirmation = is_string($request['confirmPassword'] ?? null) ? $request['confirmPassword'] : '';
        if (!preg_match('/^.{1,70}$/usD', $name) || strpos($name, chr(0)) !== false) {
            throw new AuthInputError('Enter your name (up to 70 characters).');
        }
        if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/D', $username)) {
            throw new AuthInputError('Username must be 3–32 characters: letters, numbers, dot, dash or underscore.');
        }
        if (strcasecmp($username, 'Super_Admin') === 0) {
            throw new AuthInputError('That username is reserved for the Super Admin account.', 409);
        }
        validateNewPassword($password);
        if (!hash_equals($password, $confirmation)) {
            throw new AuthInputError('Passwords do not match.');
        }
        $hash = hashNewPassword($password);

        $db->beginTransaction();
        $check = $db->prepare('SELECT id FROM accounts WHERE username=?');
        $check->execute([$username]);
        if ($check->fetchColumn() !== false) {
            $db->rollBack();
            throw new AuthInputError('That username is already registered.', 409);
        }
        $db->prepare(
            "INSERT INTO users (name,role,subtype,status)
             VALUES (?,'User','Public User','Active')"
        )->execute([$name]);
        $userId = (int)$db->lastInsertId();
        $db->prepare('INSERT INTO accounts (user_id,username,password_hash) VALUES (?,?,?)')
           ->execute([$userId,$username,$hash]);
        recordActivity($db,['username'=>$username,'role'=>'User','subtype'=>'Public User'],
            'users',$userId,'Self-registration','Registered public account #'.$userId);
        $db->commit();
        $user = establishSession([
            'user_id'=>$userId,
            'password_hash'=>$hash,
            'name'=>$name,
            'username'=>$username,
            'role'=>'User',
            'subtype'=>'Public User',
            'barangay_id'=>null,
            'barangay'=>null
        ]);
        authRespond(201, [
            'authenticated'=>true,
            'user'=>[
                'name'=>$name,'username'=>$username,'role'=>'User',
                'subtype'=>'Public User','barangay'=>null
            ],
            'csrfToken'=>$user['csrfToken']
        ]);
    }

    if ($request['action'] === 'login') {
        $username = trim(is_string($request['username'] ?? null) ? $request['username'] : '');
        $password = is_string($request['password'] ?? null) ? $request['password'] : '';
        $rememberMe = $request['rememberMe'] ?? false;
        if (!is_bool($rememberMe)) {
            throw new AuthInputError('Invalid request.');
        }
        $stmt = $db->prepare(
            'SELECT a.id,a.user_id,a.password_hash,u.name,u.status,u.role,u.subtype,
                    u.barangay_id,b.name AS barangay
             FROM accounts a JOIN users u ON u.id=a.user_id
             LEFT JOIN barangays b ON b.id=u.barangay_id WHERE a.username=?'
        );
        $stmt->execute([$username]);
        $account = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$account || $account['status'] !== 'Active' ||
            strlen($password) > 1024 || !password_verify($password, $account['password_hash'])) {
            authRespond(401, ['error'=>'Invalid username or password.']);
        }
        if (password_needs_rehash($account['password_hash'], PASSWORD_DEFAULT)) {
            $newHash = hashNewPassword($password);
            $stmt = $db->prepare('UPDATE accounts SET password_hash=? WHERE id=? AND password_hash=?');
            $stmt->execute([$newHash,$account['id'],$account['password_hash']]);
            if (!$stmt->rowCount()) throw new AuthInputError('Please sign in again.',401);
            $account['password_hash'] = $newHash;
        }
        $user = establishSession([
            'user_id'=>(int)$account['user_id'],
            'password_hash'=>$account['password_hash'],
            'name'=>$account['name'],
            'username'=>$username,
            'role'=>$account['role'],
            'subtype'=>$account['subtype'],
            'barangay_id'=>$account['barangay_id'] === null ? null : (int)$account['barangay_id'],
            'barangay'=>$account['barangay']
        ]);
        if ($rememberMe) {
            issueRememberCookie($db, (int)$account['id']);
        } else {
            clearRememberCookie($db);
        }
        authRespond(200, [
            'authenticated'=>true,
            'user'=>[
                'name'=>$user['name'],
                'username'=>$username,
                'photo'=>profilePhoto($db,(int)$_SESSION['user_id']),
                'role'=>$user['role'],
                'subtype'=>$user['subtype'],
                'barangay'=>$user['barangay']
            ],
            'csrfToken'=>$user['csrfToken']
        ]);
    }

    throw new AuthInputError('Unsupported action.');
} catch (BootstrapSetupError $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    authRespond(503, ['error'=>$error->getMessage()]);
} catch (AuthInputError $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    authRespond($error->status, ['error'=>$error->getMessage()]);
} catch (PDOException $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('TULong auth database error code ' . $error->getCode());
    if ((string)$error->getCode() === '23000') {
        authRespond(409, ['error'=>'That username is already registered.']);
    }
    authRespond(500, ['error'=>'Could not complete the account request. Check MySQL and database settings.']);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('TULong auth error code ' . $error->getCode());
    authRespond(500, ['error'=>'Could not complete the account request. Check MySQL and database settings.']);
}
