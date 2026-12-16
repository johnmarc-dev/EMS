T.U.L.O.N.G. for XAMPP

1. Copy the entire TULong folder to C:\xampp\htdocs\TULong.
   Keep tulong.sql outside htdocs. Do not put it in mysql\data.
2. Start Apache and MySQL in the XAMPP Control Panel.
3. For a fresh install, open http://localhost/phpmyadmin/ and import
   tulong.sql. It creates the normalized tulong schema.
   For an existing installation, back up tulong first, then run the
   upgrade-3nf.sql file from the original project folder once against tulong.
   Keep that migration file outside htdocs. It preserves current
   records while replacing repeated center, barangay, location, supply-item,
   and person text with related IDs and foreign keys. Shared descriptive data
   is stored in people, barangays, locations, supply_items, and modules.
   Related module rows reference these records and centers through foreign keys.
4. Copy config.example.php to config.php. Defaults are 127.0.0.1, port 3306,
   database tulong, user root and an empty password. Adjust to your local MySQL
   credentials. Do not commit config.php.
5. Open http://localhost/TULong/ through Apache. If Apache uses a different
   port, include it in both URLs. Do not double-click index.html.

Requires PHP 8 with PDO MySQL and MySQL 8 or MariaDB 10.4+.
Export tulong in phpMyAdmin to back up data. A fresh install starts empty.
Login and open self-registration are enabled for localhost. New accounts use
a 12-character-minimum password and are stored in the separate accounts table
with a password hash; the users table remains the directory. All signed-in
accounts receive one of three enforced roles:
Super Admin can manage all modules and login-account roles/status.
Admin can create and edit operational records, but cannot manage accounts.
User can view records but cannot save changes.
Open registration remains enabled; new accounts start as User. Register the
intended Super Admin account, then promote it once in phpMyAdmin:

UPDATE users u JOIN accounts a ON a.user_id=u.id
SET u.role='Super Admin'
WHERE a.username='YOUR_USERNAME' AND u.status='Active';

Super Admins can promote other registered accounts to Admin or User. Keep at
least one active Super Admin. Keep Apache off public networks and only register
accounts you trust.
Evacuee registrations count toward Total Evacuees. Center
occupancy is entered separately. Attendance and transfers do not change it.
Activity shows the last 100 saves. Refresh to see changes from another tab.

The evacuation map uses Leaflet and OpenStreetMap tiles, so it needs an
internet connection.
In Evacuation Map, select a saved center or + New center under Plot location.
Click or tap the map, review the coordinates and center details, then Save.
Select a pin to see occupancy or move it. Show all resets the view.
You can also enter latitude and longitude in Center Management.
Map coordinates are optional; the map defaults to Malabon City.

Local development only. Use fictional information. Alerts are illustrations.
Keep this installation off public networks.

