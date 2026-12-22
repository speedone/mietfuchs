PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_installment_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`subject` text NOT NULL,
	`designation` text,
	`agreed_on` text NOT NULL,
	`created_on` text NOT NULL,
	`total_cents` integer NOT NULL,
	`acceleration` integer DEFAULT false NOT NULL,
	`note` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "installment_plans_subject_known" CHECK("subject" IN ('settlement', 'arrears', 'claim')),
	CONSTRAINT "installment_plans_designation_valid" CHECK(("subject" IN ('settlement', 'claim')) = ("designation" IS NOT NULL AND length("designation") > 0)),
	CONSTRAINT "installment_plans_total_positive" CHECK("total_cents" > 0),
	CONSTRAINT "installment_plans_agreed_on_valid" CHECK("agreed_on" IS NULL OR "agreed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "installment_plans_created_on_valid" CHECK("created_on" IS NULL OR "created_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_installment_plans`("id", "tenancy_id", "subject", "designation", "agreed_on", "created_on", "total_cents", "acceleration", "note") SELECT "id", "tenancy_id", "subject", "designation", "agreed_on", "created_on", "total_cents", "acceleration", "note" FROM `installment_plans`;--> statement-breakpoint
DROP TABLE `installment_plans`;--> statement-breakpoint
ALTER TABLE `__new_installment_plans` RENAME TO `installment_plans`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `installment_plans_tenancy_idx` ON `installment_plans` (`tenancy_id`);