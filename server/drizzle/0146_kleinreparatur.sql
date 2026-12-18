CREATE TABLE `cost_item_small_repair` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`repaired_on` text NOT NULL,
	`paid_on` text,
	`paid_cents` integer,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cost_item_small_repair_repaired_on_valid" CHECK("repaired_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "cost_item_small_repair_paid_on_valid" CHECK("paid_on" IS NULL OR "paid_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "cost_item_small_repair_paid_valid" CHECK(("paid_on" IS NULL AND "paid_cents" IS NULL) OR ("paid_on" IS NOT NULL AND "paid_cents" BETWEEN 1 AND 1000000))
);
--> statement-breakpoint
CREATE INDEX `cost_item_small_repair_tenancy_idx` ON `cost_item_small_repair` (`tenancy_id`);--> statement-breakpoint
CREATE TABLE `tenancy_small_repair` (
	`tenancy_id` text PRIMARY KEY NOT NULL,
	`per_repair_cents` integer NOT NULL,
	`year_cents` integer,
	`year_percent_tenths` integer,
	`year_basis` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_small_repair_per_repair_valid" CHECK("per_repair_cents" BETWEEN 1 AND 1000000),
	CONSTRAINT "tenancy_small_repair_year_valid" CHECK("year_cents" IS NULL OR "year_cents" BETWEEN 1 AND 1000000),
	CONSTRAINT "tenancy_small_repair_percent_valid" CHECK("year_percent_tenths" IS NULL OR "year_percent_tenths" BETWEEN 1 AND 1000),
	CONSTRAINT "tenancy_small_repair_basis_known" CHECK("year_basis" IN ('cold', 'gross')),
	CONSTRAINT "tenancy_small_repair_basis_valid" CHECK("year_basis" IS NULL OR "year_percent_tenths" IS NOT NULL)
);
