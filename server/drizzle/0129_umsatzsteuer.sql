CREATE TABLE `issued_invoices` (
	`number` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`property_id` text NOT NULL,
	`tenancy_id` text NOT NULL,
	`period` text NOT NULL,
	`plant_id` text,
	`issued_at` text NOT NULL,
	`corrects` text,
	`reason` text,
	`fingerprint` text NOT NULL,
	`model` text NOT NULL,
	`e_invoice` integer NOT NULL,
	`locked_until` text NOT NULL,
	`lock_rule` text NOT NULL,
	CONSTRAINT "issued_invoices_kind_known" CHECK("kind" IN ('B', 'H', 'D', 'K')),
	CONSTRAINT "issued_invoices_locked_until_valid" CHECK("locked_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "issued_invoices_model_is_json" CHECK(json_valid("model")),
	CONSTRAINT "issued_invoices_e_invoice_known" CHECK("e_invoice" IN (0, 1)),
	CONSTRAINT "issued_invoices_corrects_valid" CHECK(("kind" = 'K') = ("corrects" IS NOT NULL)),
	CONSTRAINT "issued_invoices_fingerprint_valid" CHECK(length("fingerprint") = 64)
);
--> statement-breakpoint
CREATE INDEX `issued_invoices_tenancy_idx` ON `issued_invoices` (`tenancy_id`,`period`);--> statement-breakpoint
CREATE TABLE `property_vat_status` (
	`property_id` text NOT NULL,
	`from` text NOT NULL,
	`status` text NOT NULL,
	PRIMARY KEY(`property_id`, `from`),
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_vat_status_status_known" CHECK("status" IN ('none', 'smallBusiness', 'regular')),
	CONSTRAINT "property_vat_status_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE TABLE `tenancy_prepayment_invoiced` (
	`tenancy_id` text NOT NULL,
	`from` text NOT NULL,
	`scope` text DEFAULT 'all' NOT NULL,
	`answer` text NOT NULL,
	PRIMARY KEY(`tenancy_id`, `scope`, `from`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_prepayment_invoiced_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "tenancy_prepayment_invoiced_scope_known" CHECK("scope" IN ('all', 'heating')),
	CONSTRAINT "tenancy_prepayment_invoiced_answer_known" CHECK("answer" IN ('yes', 'no', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE `tenancy_vat` (
	`tenancy_id` text NOT NULL,
	`from` text NOT NULL,
	`treatment` text NOT NULL,
	`on_top` text NOT NULL,
	`amounts_basis` text DEFAULT 'gross' NOT NULL,
	`opted_area_m2` real,
	`end_reason` text,
	`approved_on` text,
	PRIMARY KEY(`tenancy_id`, `from`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_vat_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "tenancy_vat_treatment_known" CHECK("treatment" IN ('exempt', 'parking', 'opted')),
	CONSTRAINT "tenancy_vat_on_top_known" CHECK("on_top" IN ('yes', 'no', 'unknown')),
	CONSTRAINT "tenancy_vat_amounts_basis_known" CHECK("amounts_basis" IN ('gross', 'net')),
	CONSTRAINT "tenancy_vat_end_reason_known" CHECK("end_reason" IN ('usageLeft', 'withdrawn', 'contractEnd')),
	CONSTRAINT "tenancy_vat_opted_area_not_negative" CHECK("opted_area_m2" >= 0),
	CONSTRAINT "tenancy_vat_end_reason_valid" CHECK("end_reason" IS NULL OR "treatment" = 'exempt'),
	CONSTRAINT "tenancy_vat_approval_valid" CHECK("approved_on" IS NULL OR "end_reason" IS 'withdrawn'),
	CONSTRAINT "tenancy_vat_approved_on_valid" CHECK("approved_on" IS NULL OR "approved_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE TABLE `tenancy_vat_confirmations` (
	`tenancy_id` text NOT NULL,
	`year` integer NOT NULL,
	`answer` text NOT NULL,
	`area_m2` real,
	`confirmed_on` text NOT NULL,
	PRIMARY KEY(`tenancy_id`, `year`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_vat_confirmations_answer_known" CHECK("answer" IN ('yes', 'partial', 'no')),
	CONSTRAINT "tenancy_vat_confirmations_year_valid" CHECK("year" BETWEEN 1900 AND 2200),
	CONSTRAINT "tenancy_vat_confirmations_area_not_negative" CHECK("area_m2" >= 0),
	CONSTRAINT "tenancy_vat_confirmations_confirmed_on_valid" CHECK("confirmed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE TABLE `vat_status` (
	`from` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	CONSTRAINT "vat_status_status_known" CHECK("status" IN ('none', 'smallBusiness', 'regular')),
	CONSTRAINT "vat_status_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
ALTER TABLE `cost_items` ADD `input_vat_cents` integer;--> statement-breakpoint
ALTER TABLE `cost_items` ADD `input_vat_by_rate` text;--> statement-breakpoint
ALTER TABLE `cost_items` ADD `invoice_date` text;--> statement-breakpoint
ALTER TABLE `properties` ADD `tax_number` text;--> statement-breakpoint
ALTER TABLE `properties` ADD `vat_id` text;--> statement-breakpoint
ALTER TABLE `properties` ADD `own_vat_entity` integer;--> statement-breakpoint
ALTER TABLE `properties` ADD `code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `properties_code_unique` ON `properties` (`code`);--> statement-breakpoint
ALTER TABLE `settings` ADD `tax_number` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `vat_id` text;--> statement-breakpoint
ALTER TABLE `tenancies` ADD `code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tenancies_code_unique` ON `tenancies` (`code`);