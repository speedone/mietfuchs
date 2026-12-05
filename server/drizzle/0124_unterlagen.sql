CREATE TABLE `document_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_folder_id` text,
	`property_id` text,
	`unit_id` text,
	`tenancy_id` text,
	`equipment_id` text,
	`damage_id` text,
	`work_id` text,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`parent_folder_id`) REFERENCES `document_folders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "document_folders_name_valid" CHECK(length(trim("name")) BETWEEN 1 AND 120),
	CONSTRAINT "document_folders_not_own_parent" CHECK("parent_folder_id" IS NULL OR "parent_folder_id" <> "id"),
	CONSTRAINT "document_folders_one_anchor" CHECK(("unit_id" IS NOT NULL) + ("tenancy_id" IS NOT NULL) + ("equipment_id" IS NOT NULL) + ("damage_id" IS NOT NULL) + ("work_id" IS NOT NULL) <= 1),
	CONSTRAINT "document_folders_anchor_in_property" CHECK("property_id" IS NOT NULL OR ("unit_id" IS NULL AND "tenancy_id" IS NULL AND "equipment_id" IS NULL AND "damage_id" IS NULL AND "work_id" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `document_folders_parent_idx` ON `document_folders` (`parent_folder_id`);--> statement-breakpoint
CREATE INDEX `document_folders_property_idx` ON `document_folders` (`property_id`);--> statement-breakpoint
CREATE TABLE `serial_counter` (
	`id` integer PRIMARY KEY NOT NULL,
	`next` integer NOT NULL,
	CONSTRAINT "serial_counter_single_row" CHECK("id" = 1),
	CONSTRAINT "serial_counter_next_positive" CHECK("next" > 0)
);
--> statement-breakpoint
ALTER TABLE `documents` ADD `folder_id` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `serial` integer;--> statement-breakpoint
ALTER TABLE `documents` ADD `permanent` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `documents` ADD `valid_until` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `generated_ref` text;--> statement-breakpoint
CREATE UNIQUE INDEX `documents_serial_unique` ON `documents` (`serial`);--> statement-breakpoint
CREATE INDEX `documents_folder_idx` ON `documents` (`folder_id`);--> statement-breakpoint
ALTER TABLE `properties` ADD `archived_on` text;--> statement-breakpoint
ALTER TABLE `properties` ADD `archive_reason` text;--> statement-breakpoint
ALTER TABLE `properties` ADD `sale_contract_on` text;--> statement-breakpoint
ALTER TABLE `uploads` ADD `folder_id` text;--> statement-breakpoint
ALTER TABLE `uploads` ADD `serial` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `uploads_serial_unique` ON `uploads` (`serial`);--> statement-breakpoint
CREATE INDEX `uploads_folder_idx` ON `uploads` (`folder_id`);