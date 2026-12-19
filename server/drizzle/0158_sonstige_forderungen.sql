CREATE TABLE `tenant_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`reason` text NOT NULL,
	`damage_id` text,
	`taxable` integer DEFAULT true NOT NULL,
	`note` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`damage_id`) REFERENCES `damages`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tenant_claims_kind_known" CHECK("kind" IN ('damage', 'key', 'arrears', 'other')),
	CONSTRAINT "tenant_claims_amount_positive" CHECK("amount_cents" > 0),
	CONSTRAINT "tenant_claims_reason_complete" CHECK(length(trim("reason")) > 0),
	CONSTRAINT "tenant_claims_taxable_known" CHECK("taxable" IN (0, 1)),
	CONSTRAINT "tenant_claims_date_valid" CHECK("date" IS NULL OR "date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `tenant_claims_tenancy_idx` ON `tenant_claims` (`tenancy_id`);--> statement-breakpoint
CREATE INDEX `tenant_claims_damage_idx` ON `tenant_claims` (`damage_id`);