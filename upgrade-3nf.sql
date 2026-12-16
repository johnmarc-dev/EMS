-- One-time migration from the original T.U.L.O.N.G. schema.
-- Back up the tulong database before running this file.
USE tulong;
SET NAMES utf8mb4;

CREATE TABLE `modules` (
  `module_key` VARCHAR(32) NOT NULL PRIMARY KEY,
  `label` VARCHAR(70) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `modules` (`module_key`,`label`) VALUES
  ('centers','Evacuation Center Management'),
  ('evacuees','Evacuees List'),
  ('families','Family Registration'),
  ('attendance','Check-in & Check-out'),
  ('missing','Missing Person Monitoring'),
  ('operations','Operations Monitoring'),
  ('teams','Evacuation Team'),
  ('vehicles','Emergency Vehicles'),
  ('routes','Evacuation Routes'),
  ('incidents','Incident Reports'),
  ('supplies','Food & Water Supply'),
  ('medical','Medical Assistance'),
  ('transfers','Evacuee Transfer'),
  ('users','User Management');

CREATE TABLE `barangays` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `locations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `people` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `full_name` VARCHAR(70) NOT NULL,
  `age` INT UNSIGNED NULL,
  `barangay_id` INT UNSIGNED NULL,
  CONSTRAINT `fk_people_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `supply_items` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `barangays` (`name`)
SELECT COALESCE(NULLIF(TRIM(`barangay`),''),'Unspecified') FROM `centers`
UNION
SELECT COALESCE(NULLIF(TRIM(`barangay`),''),'Unspecified') FROM `evacuees`
UNION
SELECT COALESCE(NULLIF(TRIM(`barangay`),''),'Unspecified') FROM `operations`;

INSERT IGNORE INTO `locations` (`name`)
SELECT COALESCE(NULLIF(TRIM(`last_seen`),''),'Unspecified') FROM `missing`
UNION
SELECT COALESCE(NULLIF(TRIM(`origin`),''),'Unspecified') FROM `routes`
UNION
SELECT COALESCE(NULLIF(TRIM(`destination`),''),'Unspecified') FROM `routes`
UNION
SELECT COALESCE(NULLIF(TRIM(`location`),''),'Unspecified') FROM `incidents`;

INSERT IGNORE INTO `supply_items` (`name`)
SELECT COALESCE(NULLIF(TRIM(`item`),''),'Unspecified') FROM `supplies`;

SET @people_evacuees = 0;
SET @people_families = (SELECT COALESCE(MAX(`id`),0) FROM `evacuees`);
SET @people_attendance = @people_families + (SELECT COALESCE(MAX(`id`),0) FROM `families`);
SET @people_missing = @people_attendance + (SELECT COALESCE(MAX(`id`),0) FROM `attendance`);
SET @people_transfers = @people_missing + (SELECT COALESCE(MAX(`id`),0) FROM `missing`);

INSERT INTO `people` (`id`,`full_name`,`age`,`barangay_id`)
SELECT e.`id` + @people_evacuees, e.`name`, e.`age`, b.`id`
FROM `evacuees` e
JOIN `barangays` b ON b.`name` = COALESCE(NULLIF(TRIM(e.`barangay`),''),'Unspecified');
INSERT INTO `people` (`id`,`full_name`)
SELECT f.`id` + @people_families, f.`family_head` FROM `families` f;
INSERT INTO `people` (`id`,`full_name`)
SELECT a.`id` + @people_attendance, a.`name` FROM `attendance` a;
INSERT INTO `people` (`id`,`full_name`,`age`)
SELECT m.`id` + @people_missing, m.`name`, m.`age` FROM `missing` m;
INSERT INTO `people` (`id`,`full_name`)
SELECT t.`id` + @people_transfers, t.`name` FROM `transfers` t;

ALTER TABLE `centers`
  ADD COLUMN `barangay_id` INT UNSIGNED NULL,
  ADD COLUMN `latitude` DECIMAL(9,6) NULL,
  ADD COLUMN `longitude` DECIMAL(9,6) NULL;
ALTER TABLE `evacuees`
  ADD COLUMN `person_id` INT UNSIGNED NULL,
  ADD COLUMN `center_id` INT UNSIGNED NULL;
ALTER TABLE `families`
  ADD COLUMN `family_head_person_id` INT UNSIGNED NULL,
  ADD COLUMN `center_id` INT UNSIGNED NULL;
ALTER TABLE `attendance`
  ADD COLUMN `person_id` INT UNSIGNED NULL,
  ADD COLUMN `center_id` INT UNSIGNED NULL;
ALTER TABLE `missing`
  ADD COLUMN `person_id` INT UNSIGNED NULL,
  ADD COLUMN `last_seen_location_id` INT UNSIGNED NULL;
ALTER TABLE `operations` ADD COLUMN `barangay_id` INT UNSIGNED NULL;
ALTER TABLE `routes`
  ADD COLUMN `origin_location_id` INT UNSIGNED NULL,
  ADD COLUMN `destination_location_id` INT UNSIGNED NULL;
ALTER TABLE `incidents` ADD COLUMN `location_id` INT UNSIGNED NULL;
ALTER TABLE `supplies`
  ADD COLUMN `supply_item_id` INT UNSIGNED NULL,
  ADD COLUMN `center_id` INT UNSIGNED NULL;
ALTER TABLE `medical` ADD COLUMN `center_id` INT UNSIGNED NULL;
ALTER TABLE `transfers`
  ADD COLUMN `person_id` INT UNSIGNED NULL,
  ADD COLUMN `from_center_id` INT UNSIGNED NULL,
  ADD COLUMN `to_center_id` INT UNSIGNED NULL;
ALTER TABLE `activity` ADD COLUMN `module_key` VARCHAR(32) NULL;

UPDATE `centers` c
JOIN `barangays` b ON b.`name` = COALESCE(NULLIF(TRIM(c.`barangay`),''),'Unspecified')
SET c.`barangay_id` = b.`id`;

UPDATE `evacuees` e
JOIN `centers` c ON c.`center` = e.`center`
SET e.`person_id` = e.`id` + @people_evacuees, e.`center_id` = c.`id`;
UPDATE `families` f
JOIN `centers` c ON c.`center` = f.`center`
SET f.`family_head_person_id` = f.`id` + @people_families, f.`center_id` = c.`id`;
UPDATE `attendance` a
JOIN `centers` c ON c.`center` = a.`center`
SET a.`person_id` = a.`id` + @people_attendance, a.`center_id` = c.`id`;
UPDATE `missing` m
JOIN `locations` l ON l.`name` = COALESCE(NULLIF(TRIM(m.`last_seen`),''),'Unspecified')
SET m.`person_id` = m.`id` + @people_missing, m.`last_seen_location_id` = l.`id`;
UPDATE `operations` o
JOIN `barangays` b ON b.`name` = COALESCE(NULLIF(TRIM(o.`barangay`),''),'Unspecified')
SET o.`barangay_id` = b.`id`;
UPDATE `routes` r
JOIN `locations` o ON o.`name` = COALESCE(NULLIF(TRIM(r.`origin`),''),'Unspecified')
JOIN `locations` d ON d.`name` = COALESCE(NULLIF(TRIM(r.`destination`),''),'Unspecified')
SET r.`origin_location_id` = o.`id`, r.`destination_location_id` = d.`id`;
UPDATE `incidents` i
JOIN `locations` l ON l.`name` = COALESCE(NULLIF(TRIM(i.`location`),''),'Unspecified')
SET i.`location_id` = l.`id`;
UPDATE `supplies` s
JOIN `supply_items` i ON i.`name` = COALESCE(NULLIF(TRIM(s.`item`),''),'Unspecified')
JOIN `centers` c ON c.`center` = s.`center`
SET s.`supply_item_id` = i.`id`, s.`center_id` = c.`id`;
UPDATE `medical` m
JOIN `centers` c ON c.`center` = m.`center`
SET m.`center_id` = c.`id`;
UPDATE `transfers` t
JOIN `centers` f ON f.`center` = t.`from`
JOIN `centers` d ON d.`center` = t.`to`
SET t.`person_id` = t.`id` + @people_transfers,
    t.`from_center_id` = f.`id`, t.`to_center_id` = d.`id`;
UPDATE `activity` SET `module_key` = `section`;

ALTER TABLE `centers`
  MODIFY COLUMN `barangay_id` INT UNSIGNED NOT NULL,
  ADD UNIQUE KEY `uq_centers_center` (`center`),
  DROP COLUMN `barangay`,
  ADD CONSTRAINT `chk_center_coordinates` CHECK (
    (`latitude` IS NULL AND `longitude` IS NULL) OR
    (`latitude` BETWEEN -90 AND 90 AND `longitude` BETWEEN -180 AND 180)),
  ADD CONSTRAINT `fk_centers_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `people`
  ADD CONSTRAINT `chk_people_age` CHECK (`age` IS NULL OR `age` BETWEEN 0 AND 1000000);
ALTER TABLE `evacuees`
  MODIFY COLUMN `person_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `name`,
  DROP COLUMN `age`,
  DROP COLUMN `barangay`,
  DROP COLUMN `center`,
  ADD UNIQUE KEY `uq_evacuees_person` (`person_id`),
  ADD CONSTRAINT `fk_evacuees_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_evacuees_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `families`
  MODIFY COLUMN `family_head_person_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `family_head`,
  DROP COLUMN `center`,
  ADD CONSTRAINT `fk_families_head` FOREIGN KEY (`family_head_person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_families_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `attendance`
  MODIFY COLUMN `person_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `name`,
  DROP COLUMN `center`,
  ADD CONSTRAINT `fk_attendance_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_attendance_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `missing`
  MODIFY COLUMN `person_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `last_seen_location_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `name`,
  DROP COLUMN `age`,
  DROP COLUMN `last_seen`,
  ADD CONSTRAINT `fk_missing_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_missing_location` FOREIGN KEY (`last_seen_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `operations`
  MODIFY COLUMN `barangay_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `barangay`,
  ADD CONSTRAINT `fk_operations_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `routes`
  MODIFY COLUMN `origin_location_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `destination_location_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `origin`,
  DROP COLUMN `destination`,
  ADD CONSTRAINT `fk_routes_origin` FOREIGN KEY (`origin_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_routes_destination` FOREIGN KEY (`destination_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `incidents`
  MODIFY COLUMN `location_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `location`,
  ADD CONSTRAINT `fk_incidents_location` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `supplies`
  MODIFY COLUMN `supply_item_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `item`,
  DROP COLUMN `center`,
  ADD CONSTRAINT `fk_supplies_item` FOREIGN KEY (`supply_item_id`) REFERENCES `supply_items` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_supplies_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `medical`
  MODIFY COLUMN `center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `center`,
  ADD CONSTRAINT `fk_medical_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `transfers`
  MODIFY COLUMN `person_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `from_center_id` INT UNSIGNED NOT NULL,
  MODIFY COLUMN `to_center_id` INT UNSIGNED NOT NULL,
  DROP COLUMN `name`,
  DROP COLUMN `from`,
  DROP COLUMN `to`,
  ADD CONSTRAINT `fk_transfers_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_transfers_from_center` FOREIGN KEY (`from_center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_transfers_to_center` FOREIGN KEY (`to_center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE `activity`
  MODIFY COLUMN `module_key` VARCHAR(32) NOT NULL,
  DROP COLUMN `section`,
  ADD CONSTRAINT `fk_activity_module` FOREIGN KEY (`module_key`) REFERENCES `modules` (`module_key`)
    ON UPDATE CASCADE ON DELETE RESTRICT;

CREATE TABLE `accounts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT UNSIGNED NOT NULL UNIQUE,
  `username` VARCHAR(32) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_accounts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
