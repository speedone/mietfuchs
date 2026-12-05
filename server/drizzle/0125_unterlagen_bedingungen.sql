PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text,
	`unit_id` text,
	`tenancy_id` text,
	`subject_label` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`title` text NOT NULL,
	`file` text,
	`original_name` text,
	`mime_type` text,
	`size_bytes` integer,
	`sha256` text,
	`text` text,
	`issued_invoice_number` text,
	`locked_until` text,
	`lock_rule` text,
	`retain_until` text,
	`retain_rule` text,
	`in_tax_zip` integer NOT NULL,
	`created_at` text NOT NULL,
	`equipment_id` text,
	`work_id` text,
	`damage_id` text,
	`folder_id` text,
	`serial` integer,
	`permanent` integer DEFAULT false NOT NULL,
	`valid_until` text,
	`generated_ref` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "documents_kind_known" CHECK("kind" IN ('mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'uebergabeprotokoll', 'schreiben', 'zustellnachweis', 'kautionsnachweis', 'pruefnachweis', 'angebot', 'versicherung', 'foto', 'notiz', 'sonstiges', 'rechnung', 'e-rechnung', 'dauerrechnung', 'kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'energieausweis', 'bescheid', 'abrechnung')),
	CONSTRAINT "documents_date_valid" CHECK("date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "documents_locked_until_valid" CHECK("locked_until" IS NULL OR "locked_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "documents_retain_until_valid" CHECK("retain_until" IS NULL OR "retain_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "documents_title_valid" CHECK(length(trim("title")) BETWEEN 1 AND 200),
	CONSTRAINT "documents_note_valid" CHECK(("kind" = 'notiz') = ("text" IS NOT NULL) AND ("kind" <> 'notiz' OR "file" IS NULL) AND ("file" IS NOT NULL OR "kind" = 'notiz' OR "generated_ref" IS NOT NULL) AND ("text" IS NULL OR length("text") <= 4000)),
	CONSTRAINT "documents_permanent_known" CHECK("permanent" IN (0, 1)),
	CONSTRAINT "documents_valid_until_valid" CHECK("valid_until" IS NULL OR "valid_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "documents_generated_ref_valid" CHECK("generated_ref" IS NULL OR length("generated_ref") BETWEEN 1 AND 200),
	CONSTRAINT "documents_serial_positive" CHECK("serial" IS NULL OR "serial" > 0),
	CONSTRAINT "documents_size_not_negative" CHECK("size_bytes" >= 0),
	CONSTRAINT "documents_in_tax_zip_known" CHECK("in_tax_zip" IN (0, 1)),
	CONSTRAINT "documents_lock_valid" CHECK(("locked_until" IS NULL) = ("lock_rule" IS NULL)),
	CONSTRAINT "documents_retain_valid" CHECK(("retain_until" IS NULL) = ("retain_rule" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_documents`("id", "property_id", "unit_id", "tenancy_id", "subject_label", "kind", "date", "title", "file", "original_name", "mime_type", "size_bytes", "sha256", "text", "issued_invoice_number", "locked_until", "lock_rule", "retain_until", "retain_rule", "in_tax_zip", "created_at", "equipment_id", "work_id", "damage_id", "folder_id", "serial", "permanent", "valid_until", "generated_ref") SELECT "id", "property_id", "unit_id", "tenancy_id", "subject_label", "kind", "date", "title", "file", "original_name", "mime_type", "size_bytes", "sha256", "text", "issued_invoice_number", "locked_until", "lock_rule", "retain_until", "retain_rule", "in_tax_zip", "created_at", "equipment_id", "work_id", "damage_id", "folder_id", "serial", "permanent", "valid_until", "generated_ref" FROM `documents`;--> statement-breakpoint
DROP TABLE `documents`;--> statement-breakpoint
ALTER TABLE `__new_documents` RENAME TO `documents`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `documents_serial_unique` ON `documents` (`serial`);--> statement-breakpoint
CREATE INDEX `documents_folder_idx` ON `documents` (`folder_id`);--> statement-breakpoint
CREATE INDEX `documents_property_idx` ON `documents` (`property_id`);--> statement-breakpoint
CREATE INDEX `documents_damage_idx` ON `documents` (`damage_id`);--> statement-breakpoint
CREATE INDEX `documents_equipment_idx` ON `documents` (`equipment_id`);--> statement-breakpoint
CREATE INDEX `documents_work_idx` ON `documents` (`work_id`);--> statement-breakpoint
CREATE INDEX `documents_tenancy_idx` ON `documents` (`tenancy_id`);--> statement-breakpoint
CREATE INDEX `documents_unit_idx` ON `documents` (`unit_id`);