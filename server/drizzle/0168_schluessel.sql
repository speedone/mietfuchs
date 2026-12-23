CREATE TABLE `property_lock_keys` (
	`property_id` text NOT NULL,
	`kind` text NOT NULL,
	`count` integer NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`property_id`, `kind`),
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_lock_keys_kind_present" CHECK(trim("kind") <> ''),
	CONSTRAINT "property_lock_keys_count_positive" CHECK("count" > 0)
);
--> statement-breakpoint
CREATE TABLE `unit_lock_keys` (
	`unit_id` text NOT NULL,
	`kind` text NOT NULL,
	`count` integer NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`unit_id`, `kind`),
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "unit_lock_keys_kind_present" CHECK(trim("kind") <> ''),
	CONSTRAINT "unit_lock_keys_count_positive" CHECK("count" > 0)
);
