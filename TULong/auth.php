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
startAppSession();

try {
    $config = require __DIR__ . '/config.php';
    $dsn = "mysql:host={$config['host']};port={$config['port']};dbname={$config['database']};charset=utf8mb4";
    $db = new PDO($dsn, $config['username'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false
    ]);

    if ($method === 'GET') {
        $user = currentSessionUser($db);
        authRespond(200, [
            'authenticated'=>$user !== null,
            'user'=>$user ? [
                'name'=>$user['name'],
                'username'=>$user['username'],
                'role'=>$user['role']
            ] : null,
            'csrfToken'=>$_SESSION['csrf_token']
        ]);
    }

    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
        authRespond(415, ['error'=>'JSON required.']);
    }
    if (!validCsrfHeader()) {
        authRespond(403, ['error'=>'Refresh the page and try again.']);
    }
    $request = json_decode(file_get_contents('php://input', false, null, 0, 8193), true);
    if (!is_array($request) || !is_string($request['action'] ?? null)) {
        throw new AuthInputError('Invalid request.');
    }

    if ($request['action'] === 'logout') {
        endAppSession();
        authRespond(200, ['authenticated'=>false]);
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
        if (strlen($password) < 12 || strlen($password) > 72) {
            throw new AuthInputError('Password must be 12–72 bytes long.');
        }
        if (!hash_equals($password, $confirmation)) {
            throw new AuthInputError('Passwords do not match.');
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
        if (!is_string($hash)) {
            throw new RuntimeException('Password hashing failed.');
        }

        $db->beginTransaction();
        $check = $db->prepare('SELECT id FROM accounts WHERE username=?');
        $check->execute([$username]);
        if ($check->fetchColumn() !== false) {
            $db->rollBack();
            throw new AuthInputError('That username is already registered.', 409);
        }
        $db->prepare('INSERT INTO users (name,role,status) VALUES (?,\'User\',\'Active\')')->execute([$name]);
        $userId = (int)$db->lastInsertId();
        $db->prepare('INSERT INTO accounts (user_id,username,password_hash) VALUES (?,?,?)')
           ->execute([$userId,$username,$hash]);
        $db->commit();
        $user = establishSession([
            'user_id'=>$userId,
            'name'=>$name,
            'username'=>$username,
            'role'=>'User'
        ]);
        authRespond(201, [
            'authenticated'=>true,
            'user'=>['name'=>$name,'username'=>$username,'role'=>'User'],
            'csrfToken'=>$user['csrfToken']
        ]);
    }

    if ($request['action'] === 'login') {
        $username = trim(is_string($request['username'] ?? null) ? $request['username'] : '');
        $password = is_string($request['password'] ?? null) ? $request['password'] : '';
        $stmt = $db->prepare(
            'SELECT a.id,a.user_id,a.password_hash,u.name,u.status,u.role
             FROM accounts a JOIN users u ON u.id=a.user_id WHERE a.username=?'
        );
        $stmt->execute([$username]);
        $account = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$account || $account['status'] !== 'Active' ||
            strlen($password) > 1024 || !password_verify($password, $account['password_hash'])) {
            authRespond(401, ['error'=>'Invalid username or password.']);
        }
        if (password_needs_rehash($account['password_hash'], PASSWORD_DEFAULT)) {
            $db->prepare('UPDATE accounts SET password_hash=? WHERE id=?')
               ->execute([password_hash($password, PASSWORD_DEFAULT),$account['id']]);
        }
        $user = establishSession([
            'user_id'=>(int)$account['user_id'],
            'name'=>$account['name'],
            'username'=>$username,
            'role'=>$account['role']
        ]);
        authRespond(200, [
            'authenticated'=>true,
            'user'=>[
                'name'=>$user['name'],
                'username'=>$username,
                'role'=>$user['role']
            ],
            'csrfToken'=>$user['csrfToken']
        ]);
    }

    throw new AuthInputError('Unsupported action.');
} catch (AuthInputError $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    authRespond($error->status, ['error'=>$error->getMessage()]);
} catch (PDOException $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('TULong auth database error code ' . $error->getCode());
    if ((string)$error->getCode() === '23000') {
        authRespond(409, ['error'=>'That username is already registered.']);
    }
    authRespond(500, ['error'=>'Could not complete the account request. Check MySQL and config.php.']);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('TULong auth error code ' . $error->getCode());
    authRespond(500, ['error'=>'Could not complete the account request. Check MySQL and config.php.']);
}
