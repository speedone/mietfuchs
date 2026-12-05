CREATE TABLE `work_cost_items` (
	`work_id` text NOT NULL,
	`cost_item_id` text NOT NULL,
	PRIMARY KEY(`work_id`, `cost_item_id`),
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `work_cost_items_cost_item_idx` ON `work_cost_items` (`cost_item_id`);--> statement-breakpoint
CREATE TABLE `works` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`unit_id` text,
	`equipment_id` text,
	`duty_key` text,
	`kind` text NOT NULL,
	`done_on` text NOT NULL,
	`contractor` text,
	`by_community` integer NOT NULL,
	`description` text,
	`note` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "works_kind_known" CHECK("kind" IN ('inspection', 'maintenance', 'repair', 'renewal', 'installation', 'other')),
	CONSTRAINT "works_done_on_valid" CHECK("done_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "works_duty_valid" CHECK("duty_key" IS NULL OR ("kind" IN ('inspection', 'maintenance') AND length("duty_key") BETWEEN 1 AND 80)),
	CONSTRAINT "works_contractor_valid" CHECK("contractor" IS NULL OR length(trim("contractor")) BETWEEN 1 AND 120),
	CONSTRAINT "works_by_community_known" CHECK("by_community" IN (0, 1)),
	CONSTRAINT "works_description_valid" CHECK("description" IS NULL OR length("description") <= 500),
	CONSTRAINT "works_note_valid" CHECK("note" IS NULL OR length("note") <= 2000)
);
--> statement-breakpoint
CREATE INDEX `works_property_idx` ON `works` (`property_id`);--> statement-breakpoint
CREATE INDEX `works_unit_idx` ON `works` (`unit_id`);--> statement-breakpoint
CREATE INDEX `works_equipment_idx` ON `works` (`equipment_id`);--> statement-breakpoint
ALTER TABLE `documents` ADD `equipment_id` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `work_id` text;--> statement-breakpoint
CREATE INDEX `documents_equipment_idx` ON `documents` (`equipment_id`);--> statement-breakpoint
CREATE INDEX `documents_work_idx` ON `documents` (`work_id`);