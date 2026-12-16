<?php
// Ordered to match the editable fields in modules.js.
return [
    'centers' => ['center', 'barangay', 'capacity', 'occupants', 'latitude', 'longitude'],
    'evacuees' => ['name', 'age', 'barangay', 'center'],
    'families' => ['family_head', 'members', 'center'],
    'attendance' => ['name', 'center', 'action', 'time'],
    'missing' => ['name', 'age', 'last_seen', 'status'],
    'operations' => ['operation', 'barangay', 'status'],
    'teams' => ['team', 'members', 'assignment'],
    'vehicles' => ['vehicle', 'type', 'status'],
    'routes' => ['origin', 'destination', 'notes'],
    'incidents' => ['incident', 'location', 'status'],
    'supplies' => ['item', 'quantity', 'center'],
    'medical' => ['case_id', 'center', 'priority', 'status'],
    'transfers' => ['name', 'from', 'to', 'status'],
    'users' => ['name', 'username', 'role', 'status'],
];
