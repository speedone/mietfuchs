PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_tenancy_vat` (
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
	CONSTRAINT "tenancy_vat_end_reason_known" CHECK("end_reason" IN ('usageLeft', 'withdrawn', 'contractEnd', 'misentered')),
	CONSTRAINT "tenancy_vat_opted_area_not_negative" CHECK("opted_area_m2" >= 0),
	CONSTRAINT "tenancy_vat_end_reason_valid" CHECK("end_reason" IS NULL OR "treatment" = 'exempt'),
	CONSTRAINT "tenancy_vat_approval_valid" CHECK("approved_on" IS NULL OR ("end_reason" IS NOT NULL AND "end_reason" IN ('withdrawn', 'misentered'))),
	CONSTRAINT "tenancy_vat_approved_on_valid" CHECK("approved_on" IS NULL OR "approved_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_tenancy_vat`("tenancy_id", "from", "treatment", "on_top", "amounts_basis", "opted_area_m2", "end_reason", "approved_on") SELECT "tenancy_id", "from", "treatment", "on_top", "amounts_basis", "opted_area_m2", "end_reason", "approved_on" FROM `tenancy_vat`;--> statement-breakpoint
DROP TABLE `tenancy_vat`;--> statement-breakpoint
ALTER TABLE `__new_tenancy_vat` RENAME TO `tenancy_vat`;--> statement-breakpoint
PRAGMA foreign_keys=ON;