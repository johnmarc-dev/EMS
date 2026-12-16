<?php
declare(strict_types=1);

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

final class InvalidRecord extends RuntimeException {}

if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true) ||
    !in_array(strtolower($_SERVER['SERVER_NAME'] ?? ''), ['localhost', '127.0.0.1', '::1', '[::1]'], true) ||
    ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') {
    respond(403, ['error' => 'Open this application on localhost.']);
}

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET','POST'], true)) {
    respond(405, ['error' => 'Unsupported request.']);
}

require __DIR__ . '/session.php';
startAppSession();
$tables = require __DIR__ . '/fields.php';

function columns(array $fields): string {
    return implode(',', array_map(static function (string $field): string {
        return '`' . $field . '`';
    }, $fields));
}

function validateRow(string $key, mixed $row, array $tables): array {
    if (!is_array($row) || array_keys($row) !== range(0, count($tables[$key]) - 1)) {
        throw new InvalidRecord('Invalid record.');
    }

    $integerRules = [
        'age' => [0, 1000000],
        'capacity' => [1, 1000000],
        'occupants' => [0, 1000000],
        'members' => [1, 1000000],
        'quantity' => [0, 1000000]
    ];
    $coordinateRules = ['latitude'=>[-90,90], 'longitude'=>[-180,180]];
    foreach ($tables[$key] as $i => $field) {
        $value = $row[$i];
        if (isset($integerRules[$field])) {
            [$min,$max] = $integerRules[$field];
            if (!is_int($value) || $value < $min || $value > $max) {
                throw new InvalidRecord("Invalid $field.");
            }
        } elseif (isset($coordinateRules[$field])) {
            [$min,$max] = $coordinateRules[$field];
            if ($value !== null && (!is_int($value) && !is_float($value) ||
                !is_finite((float)$value) || $value < $min || $value > $max)) {
                throw new InvalidRecord("Invalid $field.");
            }
            $row[$i] = $value === null ? null : (float)$value;
        } elseif (!is_string($value) || !preg_match('/^.{1,70}$/usD', trim($value)) ||
                  strpos($value, chr(0)) !== false) {
            throw new InvalidRecord("Invalid $field.");
        } else {
            $row[$i] = trim($value);
        }
    }

    if ($key === 'centers') {
        if ($row[3] > $row[2]) {
            throw new InvalidRecord('Occupants exceed capacity.');
        }
        if (($row[4] === null) !== ($row[5] === null)) {
            throw new InvalidRecord('Enter both map coordinates, or leave both blank.');
        }
    } elseif ($key === 'users') {
        if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/D', $row[1]) ||
            !in_array($row[2], ['Super Admin','Admin','User'], true) ||
            !in_array($row[3], ['Active','Inactive'], true)) {
            throw new InvalidRecord('Choose a valid account username, role and status.');
        }
    }
    return $row;
}

function lookupId(PDO $db, string $table, string $name): int {
    $allowed = ['barangays','locations','supply_items'];
    if (!in_array($table, $allowed, true)) {
        throw new LogicException('Unsupported lookup table.');
    }
    $stmt = $db->prepare("INSERT INTO `$table` (`name`) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)");
    $stmt->execute([$name]);
    return (int)$db->lastInsertId();
}

function centerId(PDO $db, string $name): int {
    $stmt = $db->prepare('SELECT id FROM centers WHERE center=?');
    $stmt->execute([$name]);
    $id = $stmt->fetchColumn();
    if ($id === false) {
        throw new InvalidRecord('Select an existing evacuation center first.');
    }
    return (int)$id;
}

function existingPersonId(PDO $db, string $key, int $id): ?int {
    $columns = [
        'evacuees'=>'person_id',
        'families'=>'family_head_person_id',
        'attendance'=>'person_id',
        'missing'=>'person_id',
        'transfers'=>'person_id'
    ];
    if (!isset($columns[$key])) {
        return null;
    }
    $stmt = $db->prepare("SELECT `{$columns[$key]}` FROM `$key` WHERE id=?");
    $stmt->execute([$id]);
    $personId = $stmt->fetchColumn();
    return $personId === false ? null : (int)$personId;
}

function savePerson(PDO $db, string $key, array $row, ?int $personId): int {
    $name = $row[0];
    if ($personId === null) {
        $age = null;
        $barangayId = null;
        if ($key === 'evacuees') {
            $age = $row[1];
            $barangayId = lookupId($db, 'barangays', $row[2]);
        } elseif ($key === 'missing') {
            $age = $row[1];
        }
        $stmt = $db->prepare('INSERT INTO people (full_name,age,barangay_id) VALUES (?,?,?)');
        $stmt->execute([$name,$age,$barangayId]);
        return (int)$db->lastInsertId();
    }

    if ($key === 'evacuees') {
        $stmt = $db->prepare('UPDATE people SET full_name=?,age=?,barangay_id=? WHERE id=?');
        $stmt->execute([$name,$row[1],lookupId($db, 'barangays', $row[2]),$personId]);
    } elseif ($key === 'missing') {
        $stmt = $db->prepare('UPDATE people SET full_name=?,age=? WHERE id=?');
        $stmt->execute([$name,$row[1],$personId]);
    } else {
        $stmt = $db->prepare('UPDATE people SET full_name=? WHERE id=?');
        $stmt->execute([$name,$personId]);
    }
    return $personId;
}

function storageValues(PDO $db, string $key, array $row, ?int $personId): array {
    switch ($key) {
        case 'centers':
            return [
                'center'=>$row[0],
                'barangay_id'=>lookupId($db, 'barangays', $row[1]),
                'capacity'=>$row[2],
                'occupants'=>$row[3],
                'latitude'=>$row[4],
                'longitude'=>$row[5]
            ];
        case 'evacuees':
            return ['person_id'=>$personId,'center_id'=>centerId($db,$row[3])];
        case 'families':
            return ['family_head_person_id'=>$personId,'members'=>$row[1],'center_id'=>centerId($db,$row[2])];
        case 'attendance':
            return ['person_id'=>$personId,'center_id'=>centerId($db,$row[1]),'action'=>$row[2],'time'=>$row[3]];
        case 'missing':
            return ['person_id'=>$personId,'last_seen_location_id'=>lookupId($db,'locations',$row[2]),'status'=>$row[3]];
        case 'operations':
            return ['operation'=>$row[0],'barangay_id'=>lookupId($db,'barangays',$row[1]),'status'=>$row[2]];
        case 'teams':
            return ['team'=>$row[0],'members'=>$row[1],'assignment'=>$row[2]];
        case 'vehicles':
            return ['vehicle'=>$row[0],'type'=>$row[1],'status'=>$row[2]];
        case 'routes':
            return [
                'origin_location_id'=>lookupId($db,'locations',$row[0]),
                'destination_location_id'=>lookupId($db,'locations',$row[1]),
                'notes'=>$row[2]
            ];
        case 'incidents':
            return ['incident'=>$row[0],'location_id'=>lookupId($db,'locations',$row[1]),'status'=>$row[2]];
        case 'supplies':
            return [
                'supply_item_id'=>lookupId($db,'supply_items',$row[0]),
                'quantity'=>$row[1],
                'center_id'=>centerId($db,$row[2])
            ];
        case 'medical':
            return ['case_id'=>$row[0],'center_id'=>centerId($db,$row[1]),'priority'=>$row[2],'status'=>$row[3]];
        case 'transfers':
            return [
                'person_id'=>$personId,
                'from_center_id'=>centerId($db,$row[1]),
                'to_center_id'=>centerId($db,$row[2]),
                'status'=>$row[3]
            ];
        case 'users':
            return ['name'=>$row[0],'role'=>$row[2],'status'=>$row[3]];
    }
    throw new InvalidRecord('Unsupported module.');
}

function saveRecord(PDO $db, array $tables, array $request, array $actor): void {
    $key = $request['key'] ?? null;
    if (!is_string($key) || !isset($tables[$key])) {
        throw new InvalidRecord('Invalid module.');
    }
    if ($key === 'users' && $actor['role'] !== 'Super Admin') {
        respond(403, ['error'=>'Only a Super Admin can manage accounts.']);
    }
    if (!in_array($actor['role'], ['Super Admin','Admin'], true)) {
        respond(403, ['error'=>'Your User role has read-only access.']);
    }
    $row = validateRow($key, $request['row'] ?? null, $tables);
    $editing = array_key_exists('id', $request);
    if ($editing && (!is_int($request['id']) || !is_int($request['revision'] ?? null))) {
        throw new InvalidRecord('Invalid record ID or revision.');
    }
    if ($key === 'users' && !$editing) {
        throw new InvalidRecord('Register a login account before assigning its role.');
    }

    $db->beginTransaction();
    $record = null;
    if ($editing) {
        $query = $key === 'users'
            ? 'SELECT revision,role,status FROM users WHERE id=? FOR UPDATE'
            : "SELECT revision FROM `$key` WHERE id=? FOR UPDATE";
        $lock = $db->prepare($query);
        $lock->execute([$request['id']]);
        $record = $lock->fetch(PDO::FETCH_ASSOC);
        if (!$record || (int)$record['revision'] !== $request['revision']) {
            $db->rollBack();
            respond(409, ['error'=>'Record changed. Refresh before editing again.']);
        }
    }

    if ($key === 'users') {
        $account = $db->prepare('SELECT username FROM accounts WHERE user_id=? FOR UPDATE');
        $account->execute([$request['id']]);
        $accountUsername = $account->fetchColumn();
        if (!is_string($accountUsername)) {
            throw new InvalidRecord('Only registered login accounts can be managed here.');
        }
        if (!hash_equals($accountUsername, $row[1])) {
            throw new InvalidRecord('The account username cannot be changed here.');
        }
        if (hash_equals($accountUsername, $actor['username']) && $row[3] !== 'Active') {
            throw new InvalidRecord('You cannot deactivate your own account while signed in.');
        }
        if ($record['role'] === 'Super Admin' && $record['status'] === 'Active' &&
            ($row[2] !== 'Super Admin' || $row[3] !== 'Active')) {
            $activeSuperAdmins = (int)$db->query(
                "SELECT COUNT(*) FROM users u JOIN accounts a ON a.user_id=u.id
                 WHERE u.role='Super Admin' AND u.status='Active'"
            )->fetchColumn();
            if ($activeSuperAdmins <= 1) {
                throw new InvalidRecord('Keep at least one active Super Admin.');
            }
        }
    }

    $personId = $editing ? existingPersonId($db,$key,$request['id']) : null;
    $hasPerson = in_array($key,['evacuees','families','attendance','missing','transfers'],true);
    if ($hasPerson) {
        $personId = savePerson($db,$key,$row,$personId);
    }
    $values = storageValues($db,$key,$row,$personId);
    $columns = array_keys($values);
    if ($editing) {
        $set = implode(',',array_map(static function (string $field): string {
            return '`' . $field . '`=?';
        },$columns));
        $stmt = $db->prepare("UPDATE `$key` SET $set, revision=revision+1 WHERE id=? AND revision=?");
        $stmt->execute(array_merge(array_values($values),[$request['id'],$request['revision']]));
        if ($stmt->rowCount() !== 1) {
            $db->rollBack();
            respond(409, ['error'=>'Record changed. Refresh before editing again.']);
        }
        $id = $request['id'];
    } else {
        $slots = implode(',',array_fill(0,count($columns),'?'));
        $stmt = $db->prepare("INSERT INTO `$key` (" . columns($columns) . ") VALUES ($slots)");
        $stmt->execute(array_values($values));
        $id = (int)$db->lastInsertId();
    }
    $db->prepare('INSERT INTO activity (module_key,record_id,`action`) VALUES (?,?,?)')
       ->execute([$key,$id,$editing?'Record updated':'Record added']);
    $db->commit();
}

function fetchRecords(PDO $db, bool $includeUserAccounts): array {
    $queries = [
        'centers'=>'SELECT c.id,c.revision,c.center,b.name,c.capacity,c.occupants,c.latitude,c.longitude FROM centers c JOIN barangays b ON b.id=c.barangay_id ORDER BY c.id',
        'evacuees'=>'SELECT e.id,e.revision,p.full_name,p.age,COALESCE(b.name,\'\'),c.center FROM evacuees e JOIN people p ON p.id=e.person_id LEFT JOIN barangays b ON b.id=p.barangay_id JOIN centers c ON c.id=e.center_id ORDER BY e.id',
        'families'=>'SELECT f.id,f.revision,p.full_name,f.members,c.center FROM families f JOIN people p ON p.id=f.family_head_person_id JOIN centers c ON c.id=f.center_id ORDER BY f.id',
        'attendance'=>'SELECT a.id,a.revision,p.full_name,c.center,a.action,a.time FROM attendance a JOIN people p ON p.id=a.person_id JOIN centers c ON c.id=a.center_id ORDER BY a.id',
        'missing'=>'SELECT m.id,m.revision,p.full_name,p.age,l.name,m.status FROM missing m JOIN people p ON p.id=m.person_id JOIN locations l ON l.id=m.last_seen_location_id ORDER BY m.id',
        'operations'=>'SELECT o.id,o.revision,o.operation,b.name,o.status FROM operations o JOIN barangays b ON b.id=o.barangay_id ORDER BY o.id',
        'teams'=>'SELECT id,revision,team,members,assignment FROM teams ORDER BY id',
        'vehicles'=>'SELECT id,revision,vehicle,type,status FROM vehicles ORDER BY id',
        'routes'=>'SELECT r.id,r.revision,o.name,d.name,r.notes FROM routes r JOIN locations o ON o.id=r.origin_location_id JOIN locations d ON d.id=r.destination_location_id ORDER BY r.id',
        'incidents'=>'SELECT i.id,i.revision,i.incident,l.name,i.status FROM incidents i JOIN locations l ON l.id=i.location_id ORDER BY i.id',
        'supplies'=>'SELECT s.id,s.revision,i.name,s.quantity,c.center FROM supplies s JOIN supply_items i ON i.id=s.supply_item_id JOIN centers c ON c.id=s.center_id ORDER BY s.id',
        'medical'=>'SELECT m.id,m.revision,m.case_id,c.center,m.priority,m.status FROM medical m JOIN centers c ON c.id=m.center_id ORDER BY m.id',
        'transfers'=>'SELECT t.id,t.revision,p.full_name,f.center,d.center,t.status FROM transfers t JOIN people p ON p.id=t.person_id JOIN centers f ON f.id=t.from_center_id JOIN centers d ON d.id=t.to_center_id ORDER BY t.id'
    ];
    $records = [];
    foreach ($queries as $key=>$sql) {
        $records[$key] = $db->query($sql)->fetchAll(PDO::FETCH_NUM);
    }
    $records['users'] = $includeUserAccounts
        ? $db->query(
            'SELECT u.id,u.revision,u.name,a.username,u.role,u.status
             FROM users u JOIN accounts a ON a.user_id=u.id ORDER BY u.id'
        )->fetchAll(PDO::FETCH_NUM)
        : [];
    return $records;
}

try {
    $config = require __DIR__ . '/config.php';
    $dsn = "mysql:host={$config['host']};port={$config['port']};dbname={$config['database']};charset=utf8mb4";
    $db = new PDO($dsn, $config['username'], $config['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false
    ]);
    $db->exec("SET time_zone = '+00:00'");
    $sessionUser = currentSessionUser($db);
    if ($sessionUser === null) {
        respond(401, ['error'=>'Sign in to continue.']);
    }
    if ($method === 'POST') {
        if (!validCsrfHeader()) {
            respond(403, ['error'=>'Refresh the page and try again.']);
        }
        if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') {
            respond(415, ['error'=>'JSON required.']);
        }
        $request = json_decode(file_get_contents('php://input', false, null, 0, 8193), true);
        if (!is_array($request)) {
            throw new InvalidRecord('Invalid JSON request.');
        }
        saveRecord($db,$tables,$request,$sessionUser);
    }
    $activity = $db->query('SELECT module_key AS section, `action`, saved_at FROM activity ORDER BY id DESC LIMIT 100')
                   ->fetchAll(PDO::FETCH_ASSOC);
    respond(200, [
        'records'=>fetchRecords($db,$sessionUser['role']==='Super Admin'),
        'activity'=>$activity
    ]);
} catch (InvalidRecord $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    respond(400, ['error'=>$error->getMessage()]);
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    error_log('TULong database error code ' . $error->getCode());
    respond(500, ['error'=>'Check MySQL, config.php and the tulong schema migration.']);
}
