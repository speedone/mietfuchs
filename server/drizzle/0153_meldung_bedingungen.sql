PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_damages` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`unit_id` text,
	`equipment_id` text,
	`tenancy_id` text,
	`noticed_on` text NOT NULL,
	`reported_by` text,
	`title` text NOT NULL,
	`description` text,
	`cause` text NOT NULL,
	`insurance` text,
	`status` text NOT NULL,
	`done_on` text,
	`kind` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "damages_cause_known" CHECK("cause" IN ('wear', 'tenant', 'thirdParty', 'chance', 'unknown')),
	CONSTRAINT "damages_insurance_known" CHECK("insurance" IN ('none', 'claimed', 'paid', 'refused')),
	CONSTRAINT "damages_status_known" CHECK("status" IN ('open', 'commissioned', 'done', 'declined')),
	CONSTRAINT "damages_kind_known" CHECK("kind" IS NULL OR "kind" = 'request'),
	CONSTRAINT "damages_noticed_on_valid" CHECK("noticed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "damages_done_on_valid" CHECK("done_on" IS NULL OR "done_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "damages_done_valid" CHECK("done_on" IS NULL OR "status" = 'done'),
	CONSTRAINT "damages_title_valid" CHECK(length(trim("title")) BETWEEN 1 AND 120),
	CONSTRAINT "damages_reported_by_valid" CHECK("reported_by" IS NULL OR length(trim("reported_by")) BETWEEN 1 AND 120),
	CONSTRAINT "damages_description_valid" CHECK("description" IS NULL OR length("description") <= 2000)
);
--> statement-breakpoint
INSERT INTO `__new_damages`("id", "property_id", "unit_id", "equipment_id", "tenancy_id", "noticed_on", "reported_by", "title", "description", "cause", "insurance", "status", "done_on", "kind") SELECT "id", "property_id", "unit_id", "equipment_id", "tenancy_id", "noticed_on", "reported_by", "title", "description", "cause", "insurance", "status", "done_on", "kind" FROM `damages`;--> statement-breakpoint
DROP TABLE `damages`;--> statement-breakpoint
ALTER TABLE `__new_damages` RENAME TO `damages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `damages_property_idx` ON `damages` (`property_id`);--> statement-breakpoint
CREATE INDEX `damages_unit_idx` ON `damages` (`unit_id`);--> statement-breakpoint
CREATE INDEX `damages_equipment_idx` ON `damages` (`equipment_id`);--> statement-breakpoint
CREATE INDEX `damages_tenancy_idx` ON `damages` (`tenancy_id`);