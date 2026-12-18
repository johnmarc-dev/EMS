<?php
declare(strict_types=1);

// Called inside saveRecord's transaction. Existing manual totals are retained.
function updateOccupancy(PDO $db, string $key, array $values, ?int $id): void {
    if ($key === 'centers' && $id) {
        $stmt = $db->prepare('SELECT person_id FROM active_stays WHERE center_id=? FOR UPDATE');
        $stmt->execute([$id]);
        if ($values['occupants'] < count($stmt->fetchAll())) {
            throw new InvalidRecord('Occupancy cannot be lower than the number checked in.');
        }
        return;
    }
    if (!in_array($key,['attendance','transfers','evacuees'],true)) return;
    $person = $values['person_id'];
    $stmt = $db->prepare('SELECT center_id FROM evacuees WHERE person_id=? FOR UPDATE');
    $stmt->execute([$person]);
    $assigned = (int)$stmt->fetchColumn();
    $stmt = $db->prepare('SELECT center_id FROM active_stays WHERE person_id=? FOR UPDATE');
    $stmt->execute([$person]);
    $current = (int)$stmt->fetchColumn();
    if ($key === 'evacuees') {
        if ($current && $current !== $values['center_id']) throw new InvalidRecord('Use a transfer to move a checked-in evacuee.');
        return;
    }
    if ($key === 'transfers') {
        $status = $values['status'];
        if ($status === 'Cancelled') return;
        if (!in_array($status,['Pending','In transit','Completed'],true)) throw new InvalidRecord('Invalid transfer status.');
        $from = $values['from_center_id'];
        $to = $values['to_center_id'];
        if ($from === $to) throw new InvalidRecord('Choose a different destination.');
    } else {
        if (!in_array($values['action'],['Check-in','Check-out'],true)) throw new InvalidRecord('Invalid attendance action.');
        $from = $values['action'] === 'Check-out' ? $values['center_id'] : 0;
        $to = $from ? 0 : $values['center_id'];
    }
    if (!$assigned || $current !== $from) {
        throw new InvalidRecord($from ? 'Evacuee is not checked in at the selected center.' : 'Evacuee is already checked in.');
    }
    if ($key === 'transfers' && $status !== 'Completed') return;
    if ($from) {
        $stmt = $db->prepare('UPDATE centers SET occupants=occupants-1, revision=revision+1 WHERE id=? AND occupants>0');
        $stmt->execute([$from]);
        if (!$stmt->rowCount()) throw new InvalidRecord('Check the source occupancy.');
        $db->prepare('DELETE FROM active_stays WHERE person_id=?')->execute([$person]);
    }
    if ($to) {
        $stmt = $db->prepare('UPDATE centers SET occupants=occupants+1, revision=revision+1 WHERE id=? AND occupants<capacity');
        $stmt->execute([$to]);
        if (!$stmt->rowCount()) throw new InvalidRecord('The selected center is full.');
        $db->prepare('INSERT INTO active_stays (person_id,center_id) VALUES (?,?)')->execute([$person,$to]);
        $db->prepare('UPDATE evacuees SET center_id=?,revision=revision+1 WHERE person_id=?')->execute([$to,$person]);
    }
}
