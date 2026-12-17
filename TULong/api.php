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
require_once __DIR__ . '/activity.php';
startAppSession();
$tables = require __DIR__ . '/fields.php';

function columns(array $fields): string {
    return implode(',', array_map(static function (string $field): string {
        return '`' . $field . '`';
    }, $fields));
}

function readableModulesForActor(array $actor): array {
    $operationalModules = [
        'centers','evacuees','families','attendance','missing','operations',
        'teams','vehicles','routes','incidents','supplies','medical','transfers'
    ];
    if ($actor['role'] === 'Super Admin') {
        return array_merge(array_diff($operationalModules, ['medical']), ['users']);
    }
    if ($actor['role'] === 'Admin') {
        return array_merge($operationalModules, ['users']);
    }
    if ($actor['role'] !== 'User') {
        return [];
    }
    $modulesBySubtype = [
        'Registration Officer'=>['centers','evacuees','families','attendance'],
        'Evacuation Center Personnel'=>['centers','operations','supplies'],
        'Rescue Team'=>['centers','teams','routes','incidents','transfers'],
        'Driver'=>['centers','vehicles','routes','transfers'],
        'Medical Personnel'=>['centers','medical'],
        'Evacuee'=>['centers','incidents','missing'],
        'Public User'=>['centers']
    ];
    return $modulesBySubtype[$actor['subtype']] ?? ['centers'];
}

function writableModulesForActor(array $actor): array {
    if ($actor['role'] === 'Super Admin') {
        return ['users'];
    }
    if ($actor['role'] === 'Admin') {
        return [
            'centers','evacuees','families','attendance','missing','operations',
            'teams','vehicles','routes','incidents','supplies','medical','transfers','users'
        ];
    }
    $modulesBySubtype = [
        'Registration Officer'=>['evacuees','families','attendance'],
        'Evacuation Center Personnel'=>['centers','operations','supplies'],
        'Rescue Team'=>['incidents','transfers'],
        'Driver'=>['vehicles','transfers'],
        'Medical Personnel'=>['medical'],
        'Evacuee'=>['incidents','missing'],
        'Public User'=>[]
    ];
    return $modulesBySubtype[$actor['subtype']] ?? [];
}

function actorBarangayId(array $actor): ?int {
    return $actor['role'] === 'Super Admin' || !isset($actor['barangay_id'])
        ? null : (int)$actor['barangay_id'];
}

function canCreateRecord(array $actor, string $key): bool {
    if ($actor['role'] !== 'User') {
        return true;
    }
    $creatable = [
        'Registration Officer'=>['evacuees','families','attendance'],
        'Evacuation Center Personnel'=>['operations','supplies'],
        'Rescue Team'=>['incidents'],
        'Driver'=>[],
        'Medical Personnel'=>['medical'],
        'Evacuee'=>['incidents','missing'],
        'Public User'=>[]
    ];
    return in_array($key,$creatable[$actor['subtype']] ?? [],true);
}

function sameCoordinate(mixed $input, mixed $stored): bool {
    return $input === null
        ? $stored === null
        : $stored !== null && (float)$input === (float)$stored;
}

function recordScope(string $key, array $actor): array {
    $sources = [
        'centers'=>['centers c','c.id','c.barangay_id=?'],
        'evacuees'=>['evacuees e JOIN centers c ON c.id=e.center_id','e.id','c.barangay_id=?'],
        'families'=>['families f JOIN centers c ON c.id=f.center_id','f.id','c.barangay_id=?'],
        'attendance'=>['attendance a JOIN centers c ON c.id=a.center_id','a.id','c.barangay_id=?'],
        'missing'=>['missing m','m.id','m.barangay_id=?'],
        'operations'=>['operations o','o.id','o.barangay_id=?'],
        'teams'=>['teams t','t.id','t.barangay_id=?'],
        'vehicles'=>['vehicles v','v.id','v.barangay_id=?'],
        'routes'=>['routes r','r.id','r.barangay_id=?'],
        'incidents'=>['incidents i','i.id','i.barangay_id=?'],
        'supplies'=>['supplies s JOIN centers c ON c.id=s.center_id','s.id','c.barangay_id=?'],
        'medical'=>['medical m JOIN centers c ON c.id=m.center_id','m.id','c.barangay_id=?'],
        'transfers'=>[
            'transfers t JOIN centers f ON f.id=t.from_center_id JOIN centers d ON d.id=t.to_center_id',
            't.id','f.barangay_id=? AND d.barangay_id=?'
        ],
        'users'=>['users u','u.id','u.barangay_id=?']
    ];
    [$from,$id,$predicate] = $sources[$key];
    if ($actor['role'] === 'Super Admin') {
        return ['from'=>$from,'id'=>$id,'condition'=>'','values'=>[]];
    }
    $areaId = actorBarangayId($actor);
    if (!$areaId) {
        return ['from'=>$from,'id'=>$id,'condition'=>' AND 1=0','values'=>[]];
    }
    if ($key === 'transfers') {
        return ['from'=>$from,'id'=>$id,'condition'=>" AND $predicate",'values'=>[$areaId,$areaId]];
    }
    $condition = " AND $predicate";
    if ($key === 'users') {
        $condition .= " AND u.role='User'";
    }
    return ['from'=>$from,'id'=>$id,'condition'=>$condition,'values'=>[$areaId]];
}

function validateRow(string $key, mixed $row, array $tables): array {
    if (!is_array($row) || array_keys($row) !== range(0, count($tables[$key]) - 1)) {
        throw new InvalidRecord('Invalid record.');
    }

    $integerRules = [
        'age' => [0, $key === 'evacuees' ? 120 : 1000000],
        'capacity' => [1, 1000000],
        'occupants' => [0, 1000000],
        'members' => [1, 1000000],
        'quantity' => [0, 1000000]
    ];
    $coordinateRules = ['latitude'=>[-90,90], 'longitude'=>[-180,180]];
    foreach ($tables[$key] as $i => $field) {
        $value = $row[$i];
        if ($key === 'users' && $field === 'barangay' && $value === '') {
            continue;
        }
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
            !in_array($row[3], [
                'Administrator','Registration Officer','Evacuation Center Personnel',
                'Rescue Team','Driver','Medical Personnel','Evacuee','Public User'
            ], true) || !in_array($row[5], ['Active','Inactive'], true) ||
            ($row[2] !== 'User' && $row[3] !== 'Administrator') ||
            ($row[2] === 'User' && $row[3] === 'Administrator')) {
            throw new InvalidRecord('Choose a valid account username, role, subtype and status.');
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

function scopedBarangayId(PDO $db, string $name, array $actor): int {
    $actorAreaId = actorBarangayId($actor);
    if ($actor['role'] !== 'Super Admin' &&
        (!$actorAreaId || strcasecmp($name, (string)$actor['barangay']) !== 0)) {
        throw new InvalidRecord('You can only save records in your assigned barangay.');
    }
    return lookupId($db, 'barangays', $name);
}

function centerId(PDO $db, string $name, array $actor): int {
    $sql = 'SELECT id FROM centers WHERE center=?';
    $values = [$name];
    if ($actor['role'] !== 'Super Admin') {
        $areaId = actorBarangayId($actor);
        if (!$areaId) {
            throw new InvalidRecord('Your account needs an assigned barangay to update records.');
        }
        $sql .= ' AND barangay_id=?';
        $values[] = $areaId;
    }
    $stmt = $db->prepare($sql);
    $stmt->execute($values);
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

function savePerson(PDO $db, string $key, array $row, ?int $personId, array $actor): int {
    $name = $row[0];
    if ($personId === null) {
        $age = null;
        $barangayId = null;
        if ($key === 'evacuees') {
            $age = $row[1];
            $barangayId = scopedBarangayId($db, $row[2], $actor);
        } elseif ($key === 'missing') {
            $age = $row[1];
            $barangayId = scopedBarangayId($db, $row[2], $actor);
        }
        $stmt = $db->prepare('INSERT INTO people (full_name,age,barangay_id) VALUES (?,?,?)');
        $stmt->execute([$name,$age,$barangayId]);
        return (int)$db->lastInsertId();
    }

    if ($key === 'evacuees') {
        $stmt = $db->prepare('UPDATE people SET full_name=?,age=?,barangay_id=? WHERE id=?');
        $stmt->execute([$name,$row[1],scopedBarangayId($db, $row[2], $actor),$personId]);
    } elseif ($key === 'missing') {
        $stmt = $db->prepare('UPDATE people SET full_name=?,age=?,barangay_id=? WHERE id=?');
        $stmt->execute([$name,$row[1],scopedBarangayId($db, $row[2], $actor),$personId]);
    } else {
        $stmt = $db->prepare('UPDATE people SET full_name=? WHERE id=?');
        $stmt->execute([$name,$personId]);
    }
    return $personId;
}

function storageValues(PDO $db, string $key, array $row, ?int $personId, array $actor): array {
    switch ($key) {
        case 'centers':
            return [
                'center'=>$row[0],
                'barangay_id'=>scopedBarangayId($db, $row[1], $actor),
                'capacity'=>$row[2],
                'occupants'=>$row[3],
                'latitude'=>$row[4],
                'longitude'=>$row[5]
            ];
        case 'evacuees':
            return ['person_id'=>$personId,'center_id'=>centerId($db,$row[3],$actor)];
        case 'families':
            return ['family_head_person_id'=>$personId,'members'=>$row[1],'center_id'=>centerId($db,$row[2],$actor)];
        case 'attendance':
            return ['person_id'=>$personId,'center_id'=>centerId($db,$row[1],$actor),'action'=>$row[2],'time'=>$row[3]];
        case 'missing':
            return [
                'person_id'=>$personId,
                'barangay_id'=>scopedBarangayId($db,$row[2],$actor),
                'last_seen_location_id'=>lookupId($db,'locations',$row[3]),
                'status'=>$row[4]
            ];
        case 'operations':
            return ['operation'=>$row[0],'barangay_id'=>scopedBarangayId($db,$row[1],$actor),'status'=>$row[2]];
        case 'teams':
            return [
                'team'=>$row[0],'members'=>$row[1],'assignment'=>$row[2],
                'barangay_id'=>scopedBarangayId($db,$row[3],$actor)
            ];
        case 'vehicles':
            return [
                'vehicle'=>$row[0],'type'=>$row[1],'status'=>$row[2],
                'barangay_id'=>scopedBarangayId($db,$row[3],$actor)
            ];
        case 'routes':
            return [
                'origin_location_id'=>lookupId($db,'locations',$row[0]),
                'destination_location_id'=>lookupId($db,'locations',$row[1]),
                'notes'=>$row[2],
                'barangay_id'=>scopedBarangayId($db,$row[3],$actor)
            ];
        case 'incidents':
            return [
                'incident'=>$row[0],
                'location_id'=>lookupId($db,'locations',$row[1]),
                'status'=>$row[2],
                'barangay_id'=>scopedBarangayId($db,$row[3],$actor)
            ];
        case 'supplies':
            return [
                'supply_item_id'=>lookupId($db,'supply_items',$row[0]),
                'quantity'=>$row[1],
                'center_id'=>centerId($db,$row[2],$actor)
            ];
        case 'medical':
            return ['case_id'=>$row[0],'center_id'=>centerId($db,$row[1],$actor),'priority'=>$row[2],'status'=>$row[3]];
        case 'transfers':
            return [
                'person_id'=>$personId,
                'from_center_id'=>centerId($db,$row[1],$actor),
                'to_center_id'=>centerId($db,$row[2],$actor),
                'status'=>$row[3]
            ];
        case 'users':
            if ($actor['role'] === 'Admin') {
                if ($row[2] !== 'User' || !$actor['barangay_id']) {
                    throw new InvalidRecord('Admins can only manage User accounts in their assigned barangay.');
                }
                $barangayId = (int)$actor['barangay_id'];
            } elseif ($row[2] === 'Super Admin') {
                if ($row[1] !== 'Super_Admin') {
                    throw new InvalidRecord('Super_Admin is the only Super Admin account.');
                }
                $barangayId = null;
            } else {
                $barangayId = $row[4] === '' ? null : lookupId($db,'barangays',$row[4]);
            }
            if ($row[2] === 'Admin' && !$barangayId) {
                throw new InvalidRecord('Assign every Admin account to a barangay.');
            }
            if ($row[2] === 'User' && $row[3] !== 'Public User' && $row[4] === '') {
                throw new InvalidRecord('Assign operational User accounts to a barangay.');
            }
            if ($row[2] === 'Super Admin' && $row[3] !== 'Administrator') {
                throw new InvalidRecord('The Super_Admin account must keep its Administrator subtype.');
            }
            return [
                'name'=>$row[0],
                'role'=>$row[2],
                'subtype'=>$row[3],
                'barangay_id'=>$barangayId,
                'status'=>$row[5]
            ];
    }
    throw new InvalidRecord('Unsupported module.');
}

function saveRecord(PDO $db, array $tables, array $request, array $actor): void {
    $key = $request['key'] ?? null;
    if (!is_string($key) || !isset($tables[$key])) {
        throw new InvalidRecord('Invalid module.');
    }
    if (!in_array($key, readableModulesForActor($actor), true)) {
        respond(403, ['error'=>'You do not have access to this module.']);
    }
    if (!in_array($key, writableModulesForActor($actor), true)) {
        respond(403, ['error'=>'Your account cannot edit this module.']);
    }
    $row = validateRow($key, $request['row'] ?? null, $tables);
    $editing = array_key_exists('id', $request);
    if ($editing && (!is_int($request['id']) || !is_int($request['revision'] ?? null))) {
        throw new InvalidRecord('Invalid record ID or revision.');
    }
    if ($key === 'incidents' && $actor['role'] === 'User' &&
        in_array($actor['subtype'],['Evacuee','Rescue Team'],true) && $editing) {
        respond(403, ['error'=>'This subtype can submit incident reports but cannot edit them.']);
    }
    if ($key === 'missing' && $actor['role'] === 'User' &&
        $actor['subtype'] === 'Evacuee' && $editing) {
        respond(403, ['error'=>'Evacuee accounts can submit missing-person reports but cannot view or edit them.']);
    }
    if (!$editing && !canCreateRecord($actor,$key)) {
        respond(403, ['error'=>'Your subtype can update assigned records but cannot create this record.']);
    }

    $db->beginTransaction();
    $record = null;
    if ($editing) {
        $scope = recordScope($key,$actor);
        $query = $key === 'users'
            ? 'SELECT revision,role,status,subtype,barangay_id FROM ' . $scope['from'] .
                ' WHERE ' . $scope['id'] . '=?' . $scope['condition'] . ' FOR UPDATE'
            : 'SELECT ' . explode('.', $scope['id'])[0] . '.revision FROM ' . $scope['from'] . ' WHERE ' . $scope['id'] .
                '=?' . $scope['condition'] . ' FOR UPDATE';
        $lock = $db->prepare($query);
        $lock->execute(array_merge([$request['id']],$scope['values']));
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
        if ($actor['role'] === 'Admin' && ($record['role'] !== 'User' || $row[2] !== 'User')) {
            throw new InvalidRecord('Admins can only manage User accounts in their assigned barangay.');
        }
        if ($row[2] === 'Super Admin' && $accountUsername !== 'Super_Admin') {
            throw new InvalidRecord('Super_Admin is the only Super Admin account.');
        }
        if ($accountUsername === 'Super_Admin' &&
            ($row[0] !== 'Super_Admin' || $row[2] !== 'Super Admin' ||
             $row[3] !== 'Administrator' || $row[4] !== '' || $row[5] !== 'Active')) {
            throw new InvalidRecord('The Super_Admin account must remain active with its fixed name and role.');
        }
        if (hash_equals($accountUsername, $actor['username']) && $row[5] !== 'Active') {
            throw new InvalidRecord('You cannot deactivate your own account while signed in.');
        }
    }

    if ($actor['role'] === 'User' && $editing) {
        if ($actor['subtype'] === 'Evacuation Center Personnel' && $key === 'centers') {
            $stmt = $db->prepare(
                'SELECT c.center,b.name,c.capacity,c.occupants,c.latitude,c.longitude
                 FROM centers c JOIN barangays b ON b.id=c.barangay_id WHERE c.id=?'
            );
            $stmt->execute([$request['id']]);
            $current = $stmt->fetch(PDO::FETCH_NUM);
            if (!$current || $row[0] !== $current[0] || strcasecmp($row[1],$current[1]) !== 0 ||
                !sameCoordinate($row[4],$current[4]) || !sameCoordinate($row[5],$current[5])) {
                throw new InvalidRecord('Center personnel may only update capacity and occupancy.');
            }
        } elseif ($actor['subtype'] === 'Driver' && $key === 'vehicles') {
            $stmt = $db->prepare(
                'SELECT v.vehicle,v.type,v.status,b.name FROM vehicles v
                 LEFT JOIN barangays b ON b.id=v.barangay_id WHERE v.id=?'
            );
            $stmt->execute([$request['id']]);
            $current = $stmt->fetch(PDO::FETCH_NUM);
            if (!$current || $row[0] !== $current[0] || $row[1] !== $current[1] ||
                $row[3] !== ($current[3] ?? '')) {
                throw new InvalidRecord('Drivers may only update vehicle status.');
            }
        } elseif (in_array($actor['subtype'],['Driver','Rescue Team'],true) && $key === 'transfers') {
            $stmt = $db->prepare(
                'SELECT p.full_name,f.center,d.center FROM transfers t
                 JOIN people p ON p.id=t.person_id
                 JOIN centers f ON f.id=t.from_center_id
                 JOIN centers d ON d.id=t.to_center_id WHERE t.id=?'
            );
            $stmt->execute([$request['id']]);
            $current = $stmt->fetch(PDO::FETCH_NUM);
            if (!$current || $row[0] !== $current[0] || $row[1] !== $current[1] || $row[2] !== $current[2]) {
                throw new InvalidRecord('Responders may only update transfer status.');
            }
        }
    }

    $before = null;
    if ($editing) {
        // The scoped row was locked above and the module key was validated against fields.php.
        $snapshot = $db->prepare("SELECT * FROM `$key` WHERE id=?");
        $snapshot->execute([$request['id']]);
        $before = $snapshot->fetch(PDO::FETCH_ASSOC);
    }
    $personId = $editing ? existingPersonId($db,$key,$request['id']) : null;
    if ($key === 'attendance' && $editing) throw new InvalidRecord('Record a new attendance action instead.');
    if (in_array($key,['attendance','transfers'],true)) {
        if ($editing) {
            $stmt = $db->prepare('SELECT status,from_center_id,to_center_id FROM transfers WHERE id=?');
            $stmt->execute([$request['id']]);
            $prior = $stmt->fetch(PDO::FETCH_ASSOC);
            if (in_array(strtolower($prior['status']),['completed','cancelled'],true) ||
                centerId($db,$row[1],$actor) !== (int)$prior['from_center_id'] ||
                centerId($db,$row[2],$actor) !== (int)$prior['to_center_id']) {
                throw new InvalidRecord('Only open transfer statuses can be changed.');
            }
        } else {
            $stmt = $db->prepare('SELECT e.person_id FROM evacuees e JOIN centers c ON c.id=e.center_id
                WHERE e.id=? AND c.barangay_id=? FOR UPDATE');
            $stmt->execute([$request['evacueeId'] ?? 0,actorBarangayId($actor)]);
            $personId = (int)$stmt->fetchColumn();
            if (!$personId) throw new InvalidRecord('Select a registered evacuee in your barangay.');
        }
    }
    $hasPerson = in_array($key,['evacuees','families','missing'],true);
    if ($hasPerson) {
        $personId = savePerson($db,$key,$row,$personId,$actor);
    }
    $values = storageValues($db,$key,$row,$personId,$actor);
    require_once __DIR__ . '/occupancy.php';
    updateOccupancy($db,$key,$values,$request['id'] ?? null);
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
    logRecordChange($db,$actor,$key,$id,$values,$before);
    $db->commit();
}

function fetchRecords(PDO $db, array $actor): array {
    $queries = [
        'centers'=>['SELECT c.id,c.revision,c.center,b.name,c.capacity,c.occupants,c.latitude,c.longitude FROM centers c JOIN barangays b ON b.id=c.barangay_id','c.barangay_id'],
        'evacuees'=>['SELECT e.id,e.revision,p.full_name,p.age,COALESCE(b.name,\'\'),c.center,s.person_id IS NOT NULL FROM evacuees e LEFT JOIN active_stays s ON s.person_id=e.person_id JOIN people p ON p.id=e.person_id LEFT JOIN barangays b ON b.id=p.barangay_id JOIN centers c ON c.id=e.center_id','c.barangay_id'],
        'families'=>['SELECT f.id,f.revision,p.full_name,f.members,c.center FROM families f JOIN people p ON p.id=f.family_head_person_id JOIN centers c ON c.id=f.center_id','c.barangay_id'],
        'attendance'=>['SELECT a.id,a.revision,p.full_name,c.center,a.action,a.time FROM attendance a JOIN people p ON p.id=a.person_id JOIN centers c ON c.id=a.center_id','c.barangay_id'],
        'missing'=>['SELECT m.id,m.revision,p.full_name,p.age,COALESCE(b.name,\'\'),l.name,m.status FROM missing m JOIN people p ON p.id=m.person_id LEFT JOIN barangays b ON b.id=m.barangay_id JOIN locations l ON l.id=m.last_seen_location_id','m.barangay_id'],
        'operations'=>['SELECT o.id,o.revision,o.operation,b.name,o.status FROM operations o JOIN barangays b ON b.id=o.barangay_id','o.barangay_id'],
        'teams'=>['SELECT t.id,t.revision,t.team,t.members,t.assignment,b.name FROM teams t LEFT JOIN barangays b ON b.id=t.barangay_id','t.barangay_id'],
        'vehicles'=>['SELECT v.id,v.revision,v.vehicle,v.type,v.status,b.name FROM vehicles v LEFT JOIN barangays b ON b.id=v.barangay_id','v.barangay_id'],
        'routes'=>['SELECT r.id,r.revision,o.name,d.name,r.notes,b.name FROM routes r JOIN locations o ON o.id=r.origin_location_id JOIN locations d ON d.id=r.destination_location_id LEFT JOIN barangays b ON b.id=r.barangay_id','r.barangay_id'],
        'incidents'=>['SELECT i.id,i.revision,i.incident,l.name,i.status,b.name FROM incidents i JOIN locations l ON l.id=i.location_id LEFT JOIN barangays b ON b.id=i.barangay_id','i.barangay_id'],
        'supplies'=>['SELECT s.id,s.revision,i.name,s.quantity,c.center FROM supplies s JOIN supply_items i ON i.id=s.supply_item_id JOIN centers c ON c.id=s.center_id','c.barangay_id'],
        'medical'=>['SELECT m.id,m.revision,m.case_id,c.center,m.priority,m.status FROM medical m JOIN centers c ON c.id=m.center_id','c.barangay_id'],
        'transfers'=>['SELECT t.id,t.revision,p.full_name,f.center,d.center,t.status FROM transfers t JOIN people p ON p.id=t.person_id JOIN centers f ON f.id=t.from_center_id JOIN centers d ON d.id=t.to_center_id','f.barangay_id']
    ];
    $records = [];
    $readableModules = readableModulesForActor($actor);
    $areaId = actorBarangayId($actor);
    foreach ($queries as $key=>[$sql,$areaColumn]) {
        if (in_array($key, $readableModules, true)) {
            if ($actor['role'] === 'User' && $actor['subtype'] === 'Evacuee' && $key === 'missing') {
                $records[$key] = [];
                continue;
            }
            if ($actor['role'] !== 'Super Admin' &&
                !($actor['role'] === 'User' && !$areaId && $key === 'centers')) {
                if (!$areaId) {
                    $sql .= ' WHERE 1=0';
                } elseif ($key === 'transfers') {
                    $sql .= ' WHERE f.barangay_id=? AND d.barangay_id=?';
                } else {
                    $sql .= " WHERE $areaColumn=?";
                }
            }
            $sql .= ' ORDER BY 1';
            $stmt = $db->prepare($sql);
            $values = $actor['role'] !== 'Super Admin' && $areaId
                ? ($key === 'transfers' ? [$areaId,$areaId] : [$areaId]) : [];
            $stmt->execute($values);
            $records[$key] = $stmt->fetchAll(PDO::FETCH_NUM);
        }
    }
    $records['users'] = in_array('users', $readableModules, true)
        ? (function () use ($db,$actor,$areaId): array {
            $sql = 'SELECT u.id,u.revision,u.name,a.username,u.role,u.subtype,COALESCE(b.name,\'\'),u.status
                    FROM users u JOIN accounts a ON a.user_id=u.id
                    LEFT JOIN barangays b ON b.id=u.barangay_id';
            if ($actor['role'] !== 'Super Admin') {
                if (!$areaId) return [];
                $sql .= " WHERE u.barangay_id=? AND u.role='User'";
                $stmt = $db->prepare($sql . ' ORDER BY u.id');
                $stmt->execute([$areaId]);
                return $stmt->fetchAll(PDO::FETCH_NUM);
            }
            return $db->query($sql . ' ORDER BY u.id')->fetchAll(PDO::FETCH_NUM);
        })()
        : [];
    return $records;
}

function dashboardCounts(PDO $db, array $actor): array {
    if ($actor['role'] === 'User' && $actor['subtype'] === 'Public User') {
        return [];
    }
    $areaId = actorBarangayId($actor);
    if (!$areaId && $actor['role'] !== 'Super Admin') {
        return ['evacuees'=>0,'families'=>0,'missing'=>0];
    }
    $evacueeScope = $areaId ? ' WHERE c.barangay_id=?' : '';
    $familyScope = $areaId ? ' WHERE c.barangay_id=?' : '';
    $missingScope = $areaId ? ' WHERE barangay_id=?' : '';
    $sql = "SELECT
        (SELECT COUNT(*) FROM evacuees e JOIN centers c ON c.id=e.center_id$evacueeScope) AS evacuees,
        (SELECT COUNT(*) FROM families f JOIN centers c ON c.id=f.center_id$familyScope) AS families,
        (SELECT COUNT(*) FROM missing$missingScope) AS missing";
    $values = $areaId ? [$areaId,$areaId,$areaId] : [];
    $stmt = $db->prepare($sql);
    $stmt->execute($values);
    $counts = $stmt->fetch(PDO::FETCH_ASSOC);
    $summary = [
        'evacuees'=>(int)$counts['evacuees'],
        'families'=>(int)$counts['families'],
        'missing'=>(int)$counts['missing']
    ];
    if ($actor['role'] === 'Super Admin') {
        $summary['medical'] = (int)$db->query('SELECT COUNT(*) FROM medical')->fetchColumn();
    }
    return $summary;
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
    if ($method === 'GET' && isset($_GET['older'])) {
        if ($sessionUser['role'] !== 'Super Admin') respond(403,['error'=>'Access denied.']);
        respond(200,['activity'=>recentActivity($db,(int)$_GET['older'])]);
    }
    $stamp = $db->query('SELECT COUNT(*),MAX(id) FROM activity')->fetch(PDO::FETCH_NUM);
    $version = hash('sha256',json_encode([$stamp,$sessionUser]));
    if ($method === 'GET' && ($_GET['since'] ?? null) === $version) {
        respond(200,['unchanged'=>true]);
    }
    $barangays = $sessionUser['role'] === 'Super Admin'
        ? $db->query('SELECT name FROM barangays ORDER BY name')->fetchAll(PDO::FETCH_COLUMN)
        : ($sessionUser['barangay'] ? [$sessionUser['barangay']] : []);
    $activity = $sessionUser['role'] === 'Super Admin' ? recentActivity($db) : [];
    respond(200, [
        'version'=>$version,
        'viewer'=>$sessionUser['username'],
        'access'=>[$sessionUser['role'],$sessionUser['subtype'],$sessionUser['barangay']],
        'records'=>fetchRecords($db,$sessionUser),
        'summary'=>dashboardCounts($db,$sessionUser),
        'barangays'=>$barangays,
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
