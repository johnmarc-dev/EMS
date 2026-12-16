-- Fresh install: normalized T.U.L.O.N.G. schema.
CREATE DATABASE IF NOT EXISTS tulong CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE tulong;
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `modules` (
  `module_key` VARCHAR(32) NOT NULL PRIMARY KEY,
  `label` VARCHAR(70) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `modules` (`module_key`,`label`) VALUES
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

CREATE TABLE IF NOT EXISTS `barangays` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `locations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `people` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `full_name` VARCHAR(70) NOT NULL,
  `age` INT UNSIGNED NULL CHECK (`age` IS NULL OR `age` BETWEEN 0 AND 1000000),
  `barangay_id` INT UNSIGNED NULL,
  CONSTRAINT `fk_people_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `centers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `center` VARCHAR(70) NOT NULL UNIQUE,
  `barangay_id` INT UNSIGNED NOT NULL,
  `capacity` INT UNSIGNED NOT NULL CHECK (`capacity` BETWEEN 1 AND 1000000),
  `occupants` INT UNSIGNED NOT NULL CHECK (`occupants` BETWEEN 0 AND 1000000),
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  CHECK (`occupants` <= `capacity`),
  CHECK ((`latitude` IS NULL AND `longitude` IS NULL) OR
         (`latitude` BETWEEN -90 AND 90 AND `longitude` BETWEEN -180 AND 180)),
  CONSTRAINT `fk_centers_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `evacuees` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `person_id` INT UNSIGNED NOT NULL UNIQUE,
  `center_id` INT UNSIGNED NOT NULL,
  CONSTRAINT `fk_evacuees_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_evacuees_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `families` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `family_head_person_id` INT UNSIGNED NOT NULL,
  `members` INT UNSIGNED NOT NULL CHECK (`members` BETWEEN 1 AND 1000000),
  `center_id` INT UNSIGNED NOT NULL,
  CONSTRAINT `fk_families_head` FOREIGN KEY (`family_head_person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_families_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `attendance` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `person_id` INT UNSIGNED NOT NULL,
  `center_id` INT UNSIGNED NOT NULL,
  `action` VARCHAR(70) NOT NULL,
  `time` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_attendance_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_attendance_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `missing` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `person_id` INT UNSIGNED NOT NULL,
  `last_seen_location_id` INT UNSIGNED NOT NULL,
  `status` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_missing_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_missing_location` FOREIGN KEY (`last_seen_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `operations` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `operation` VARCHAR(70) NOT NULL,
  `barangay_id` INT UNSIGNED NOT NULL,
  `status` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_operations_barangay` FOREIGN KEY (`barangay_id`) REFERENCES `barangays` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `teams` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `team` VARCHAR(70) NOT NULL,
  `members` INT UNSIGNED NOT NULL CHECK (`members` BETWEEN 1 AND 1000000),
  `assignment` VARCHAR(70) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vehicles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `vehicle` VARCHAR(70) NOT NULL,
  `type` VARCHAR(70) NOT NULL,
  `status` VARCHAR(70) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `routes` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `origin_location_id` INT UNSIGNED NOT NULL,
  `destination_location_id` INT UNSIGNED NOT NULL,
  `notes` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_routes_origin` FOREIGN KEY (`origin_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_routes_destination` FOREIGN KEY (`destination_location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `incidents` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `incident` VARCHAR(70) NOT NULL,
  `location_id` INT UNSIGNED NOT NULL,
  `status` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_incidents_location` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supply_items` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(70) NOT NULL UNIQUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supplies` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `supply_item_id` INT UNSIGNED NOT NULL,
  `quantity` INT UNSIGNED NOT NULL CHECK (`quantity` BETWEEN 0 AND 1000000),
  `center_id` INT UNSIGNED NOT NULL,
  CONSTRAINT `fk_supplies_item` FOREIGN KEY (`supply_item_id`) REFERENCES `supply_items` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_supplies_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `medical` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `case_id` VARCHAR(70) NOT NULL,
  `center_id` INT UNSIGNED NOT NULL,
  `priority` VARCHAR(70) NOT NULL,
  `status` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_medical_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `transfers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `person_id` INT UNSIGNED NOT NULL,
  `from_center_id` INT UNSIGNED NOT NULL,
  `to_center_id` INT UNSIGNED NOT NULL,
  `status` VARCHAR(70) NOT NULL,
  CONSTRAINT `fk_transfers_person` FOREIGN KEY (`person_id`) REFERENCES `people` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_transfers_from_center` FOREIGN KEY (`from_center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT `fk_transfers_to_center` FOREIGN KEY (`to_center_id`) REFERENCES `centers` (`id`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `revision` INT UNSIGNED NOT NULL DEFAULT 1,
  `name` VARCHAR(70) NOT NULL,
  `role` VARCHAR(70) NOT NULL,
  `status` VARCHAR(70) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `accounts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT UNSIGNED NOT NULL UNIQUE,
  `username` VARCHAR(32) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_accounts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `activity` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `module_key` VARCHAR(32) NOT NULL,
  `record_id` INT UNSIGNED NOT NULL,
  `action` VARCHAR(32) NOT NULL,
  `saved_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_activity_module` FOREIGN KEY (`module_key`) REFERENCES `modules` (`module_key`)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
