<?php
declare(strict_types=1);

// The caller owns the transaction. Keep identity snapshots independent of later role changes.
function recordActivity(PDO $db, array $actor, string $key, int $id, string $action, string $description): void {
    $db->prepare('INSERT INTO activity (module_key,record_id,`action`) VALUES (?,?,?)')
       ->execute([$key,$id,$action]);
    $event = (int)$db->lastInsertId();
    $role = $actor['role'] === 'User' ? $actor['subtype'] : $actor['role'];
    $db->prepare('INSERT INTO activity_details
        (activity_id,actor_username,actor_role,actor_barangay,description) VALUES (?,?,?,?,?)')
       ->execute([$event,$actor['username'],$role,$actor['barangay'] ?? null,$description]);
}

function logRecordChange(PDO $db, array $actor, string $key, int $id, array $values, ?array $before): void {
    $subjects = [
        'centers'=>'center','evacuees'=>'evacuee','families'=>'family','attendance'=>'attendance',
        'missing'=>'missing-person report','operations'=>'operation','teams'=>'team','vehicles'=>'vehicle',
        'routes'=>'route','incidents'=>'incident report','supplies'=>'supply record',
        'medical'=>'medical case','transfers'=>'transfer','users'=>'account'
    ];
    $verb = $before !== null ? 'Updated' : (in_array($key,['evacuees','families'],true) ? 'Registered' : 'Added');
    $description = "$verb {$subjects[$key]}";
    if ($key !== 'medical') $description .= " #$id";
    if ($key === 'attendance') $description = $values['action'].' at center #'.$values['center_id'];
    // Only operational fields may include actual values. Do not log arbitrary notes or names.
    $visible = ['capacity','occupants','quantity','members','center_id','from_center_id','to_center_id','barangay_id','role','subtype'];
    if (in_array($key,['users','transfers','vehicles','operations'],true)) $visible[] = 'status';
    $changes = [];
    foreach ($values as $field=>$value) {
        if ($before !== null && (string)$before[$field] === (string)$value) continue;
        $label = str_replace('_',' ',preg_replace('/_id$/','',$field));
        if (in_array($field,$visible,true)) {
            $old = $before === null ? '' : ($before[$field] ?? 'unassigned').' -> ';
            $changes[] = $label.' '.$old.($value ?? 'unassigned');
        } elseif ($before !== null) {
            $changes[] = $label.' changed';
        }
    }
    if ($changes && !in_array($key,['medical','attendance'],true)) $description .= ' (' . implode(', ',$changes) . ')';
    recordActivity($db,$actor,$key,$id,$before===null?'Record added':'Record updated',$description);
}

function recentActivity(PDO $db, int $before=0): array {
    $sql = 'SELECT a.id,a.module_key AS section,a.`action`,a.saved_at,
                   d.actor_username,d.actor_role,d.actor_barangay,d.description
            FROM activity a LEFT JOIN activity_details d ON d.activity_id=a.id';
    if ($before>0) $sql .= ' WHERE a.id < '.$before;
    return $db->query($sql.' ORDER BY a.id DESC LIMIT 100')->fetchAll(PDO::FETCH_ASSOC);
}
