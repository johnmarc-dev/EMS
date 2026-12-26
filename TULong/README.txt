T.U.L.O.N.G. for XAMPP

Project layout
  TULong/index.html       Application entry point
  TULong/frontend/css     Stylesheets
  TULong/frontend/js      Browser scripts and map boundary
  TULong/frontend/assets  Images, icons and credits
  TULong/backend          PHP endpoints and session handling
  database/tulong.sql     Database setup and upgrades, outside htdocs

Keep the same application URL when upgrading an existing installation.

1. Copy the entire TULong folder to C:\xampp\htdocs\TULong.
   Keep tulong.sql outside htdocs. Do not put it in mysql\data.
2. Start Apache and MySQL in the XAMPP Control Panel.
3. Back up your existing database if applicable. Open http://localhost/phpmyadmin/
   and import database/tulong.sql. This single file creates a fresh database or upgrades
   an existing normalized (3NF) installation. It adds missing tables, barangay
   assignments and user subtypes without dropping existing tables or records.
4. Copy backend/config.example.php to backend/config.php if it does not exist.
   Enter your MySQL settings in config.php. Never commit this file.
   To create Super_Admin, set bootstrap_super_admin_password to a private
   password of at least 12 characters and at most 72 bytes. Clear it once
   the account exists.
5. Open http://localhost/TULong/ through Apache. If Apache uses a different
   port, include it in both URLs. Do not double-click index.html.

Requires PHP 8 with PDO MySQL and MySQL 8 or MariaDB 10.4+.
For the demo host at https://tulong.freehosting.dev, the backend accepts only
that exact HTTPS hostname and localhost. Use the hosting provider's MySQL
settings in backend/config.php. Use only fake records on free hosting.
Export tulong in phpMyAdmin to back up data. A fresh install starts empty.
Login and open self-registration are enabled on localhost and the configured
demo host. New accounts use
a 12-character-minimum password and are stored in the separate accounts table
with a password hash; the users table remains the directory. Remember me keeps
the current browser signed in for up to 30 days using a revocable token.
Run database/tulong.sql before upgrading existing installations.
Super Admin manages all barangays, accounts, operations and activity logs.
Admin manages operations and Staff accounts within one barangay.
Staff register evacuees, record attendance and monitor their assigned center.
After migration, edit each former operational account and select its center.
The legacy subtype field stores the center ID for Staff. Zero means unassigned.
Residents sign up online, view maps and capacity alerts, and submit private
incident and missing-person reports to an existing barangay.
Super_Admin can create Admin accounts and assign their barangay. Any additional
Super Admin accounts are demoted to Admin on app startup. Keep Apache off public
networks and only register accounts you trust.
The import fills missing-person barangays from linked people when available.
Assign any remaining unassigned legacy operational records to their
correct barangays in the database before relying on barangay views. Assign
existing Admin accounts to barangays in Admin Accounts.
Evacuee registrations count toward Total Evacuees. New check-ins add one occupant and check-outs remove one. Completed transfers
move the registered evacuee and adjust both counts. Attendance is append-only.
Reimport tulong.sql before upgrading. Existing counts remain as a manual baseline.
For an occupied center, reconcile the physical roster before resuming operations:
subtract already counted residents from the manual total before entering their
initial check-ins. Historical entries are not replayed. Cancel old unlinked
transfers and recreate them with the registered evacuee selector.
Reimport tulong.sql before installing the audit update to create activity_details.
The Super Admin Activity Log starts with the latest 100 entries. Load older
entries to extend search and CSV export. Dates use the browser's local time.
Older entries without actor details display Unknown. Only application saves
and account creation are logged. Direct SQL changes require manual refresh.
Dashboard, map, capacity, reports and Activity Log check every five seconds
while visible. Updates pause during dialogs and map plotting. Record editors
use the last loaded data and retain their existing revision checks.

The evacuation map uses Leaflet and OpenStreetMap tiles, so it needs an
internet connection.
In Evacuation Map, select a saved center or + New center under Plot location.
Click or tap the map, review the coordinates and center details, then Save.
Select a pin to see occupancy or move it. Show all resets the view.
You can also enter latitude and longitude in Center Management.
Map coordinates are optional; the map defaults to Malabon City.

Local development only. Use fictional information. Capacity alerts use saved counts (80%, 95%, full).
Keep this installation off public networks.


Password recovery
Password resets are disabled pending email verification support.

Profile settings are available from the header avatar. Import the updated tulong.sql
for the profile_photos and profile_photo_chunks tables before using this version. Password changes revoke
other sessions and remembered logins. Usernames and assigned roles are read-only here.

New uploads retain the original file, including embedded metadata, for the signed-in owner.
Older photos show the cropped thumbnail until the original is uploaded again.

The Super Admin dashboard filters by barangay. Families, medical cases, supplies
and attendance follow the center. Incidents and missing reports use their own
barangay. The attendance chart shows daily check-ins and check-outs in Manila
calendar days for dated records. Other incident statuses count as active until
marked resolved, closed, completed or cancelled. Missing reports marked found,
located, reunited, resolved, closed or safe are excluded.
