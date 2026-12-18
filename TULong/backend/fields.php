<?php
// Ordered to match the editable fields in modules.js.
return [
    'centers' => ['center', 'barangay', 'capacity', 'occupants', 'latitude', 'longitude'],
    'evacuees' => ['name', 'age', 'barangay', 'center'],
    'families' => ['family_head', 'members', 'center'],
    'attendance' => ['name', 'center', 'action', 'time'],
    'missing' => ['name', 'age', 'barangay', 'last_seen', 'status'],
    'operations' => ['operation', 'barangay', 'status'],
    'teams' => ['team', 'members', 'assignment', 'barangay'],
    'vehicles' => ['vehicle', 'type', 'status', 'barangay'],
    'routes' => ['origin', 'destination', 'notes', 'barangay'],
    'incidents' => ['incident', 'location', 'status', 'barangay'],
    'supplies' => ['item', 'quantity', 'center'],
    'medical' => ['case_id', 'center', 'priority', 'status'],
    'transfers' => ['name', 'from', 'to', 'status'],
    'users' => ['name', 'username', 'role', 'subtype', 'barangay', 'status'],
];
