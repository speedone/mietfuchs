PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_units` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`name` text NOT NULL,
	`area_m2` real NOT NULL,
	`participates` integer NOT NULL,
	`self_used` integer,
	`self_persons` integer,
	`mea` real,
	`rooms` integer,
	`floor` text,
	`notes` text,
	`parent_unit_id` text,
	`kind` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`parent_unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "units_area_not_negative" CHECK("area_m2" >= 0),
	CONSTRAINT "units_self_persons_not_negative" CHECK("self_persons" >= 0),
	CONSTRAINT "units_rooms_not_negative" CHECK("rooms" >= 0),
	CONSTRAINT "units_mea_not_negative" CHECK("mea" >= 0),
	CONSTRAINT "units_parent_valid" CHECK("parent_unit_id" IS NULL OR "parent_unit_id" <> "id"),
	CONSTRAINT "units_kind_known" CHECK("kind" IS NULL OR "kind" IN ('wohnung', 'gewerbe', 'stellplatz', 'lager'))
);
--> statement-breakpoint
INSERT INTO `__new_units`("id", "property_id", "name", "area_m2", "participates", "self_used", "self_persons", "mea", "rooms", "floor", "notes", "parent_unit_id", "kind") SELECT "id", "property_id", "name", "area_m2", "participates", "self_used", "self_persons", "mea", "rooms", "floor", "notes", "parent_unit_id", "kind" FROM `units`;--> statement-breakpoint
DROP TABLE `units`;--> statement-breakpoint
ALTER TABLE `__new_units` RENAME TO `units`;--> statement-breakpoint
PRAGMA foreign_keys=ON;