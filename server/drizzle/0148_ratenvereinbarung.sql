CREATE TABLE `installment_plan_months` (
	`plan_id` text NOT NULL,
	`month` text NOT NULL,
	`cents` integer NOT NULL,
	PRIMARY KEY(`plan_id`, `month`),
	FOREIGN KEY (`plan_id`) REFERENCES `installment_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "installment_plan_months_cents_positive" CHECK("cents" > 0),
	CONSTRAINT "installment_plan_months_month_valid" CHECK("month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("month", 6, 2) AS INTEGER) BETWEEN 1 AND 12)
);
--> statement-breakpoint
CREATE TABLE `installment_plan_rates` (
	`plan_id` text NOT NULL,
	`position` integer NOT NULL,
	`due_on` text NOT NULL,
	`cents` integer NOT NULL,
	PRIMARY KEY(`plan_id`, `position`),
	FOREIGN KEY (`plan_id`) REFERENCES `installment_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "installment_plan_rates_cents_positive" CHECK("cents" > 0),
	CONSTRAINT "installment_plan_rates_due_on_valid" CHECK("due_on" IS NULL OR "due_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE TABLE `installment_plans` (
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
	CONSTRAINT "installment_plans_subject_known" CHECK("subject" IN ('settlement', 'arrears')),
	CONSTRAINT "installment_plans_designation_valid" CHECK(("subject" = 'settlement') = ("designation" IS NOT NULL AND length("designation") > 0)),
	CONSTRAINT "installment_plans_total_positive" CHECK("total_cents" > 0),
	CONSTRAINT "installment_plans_agreed_on_valid" CHECK("agreed_on" IS NULL OR "agreed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "installment_plans_created_on_valid" CHECK("created_on" IS NULL OR "created_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `installment_plans_tenancy_idx` ON `installment_plans` (`tenancy_id`);