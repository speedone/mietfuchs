CREATE TABLE `loan_files` (
	`loan_id` text NOT NULL,
	`file` text NOT NULL,
	`year` integer,
	PRIMARY KEY(`loan_id`, `file`),
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "loan_files_file_valid" CHECK(length("file") > 0),
	CONSTRAINT "loan_files_year_valid" CHECK("year" IS NULL OR (typeof("year") = 'integer' AND "year" BETWEEN 1950 AND 2200))
);
--> statement-breakpoint
CREATE INDEX `loan_files_file_idx` ON `loan_files` (`file`);--> statement-breakpoint
CREATE TABLE `loan_parts` (
	`id` text PRIMARY KEY NOT NULL,
	`split_id` text NOT NULL,
	`property_id` text NOT NULL,
	`unit_id` text,
	`amount_cents` integer,
	FOREIGN KEY (`split_id`) REFERENCES `loan_splits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "loan_parts_amount_valid" CHECK("amount_cents" IS NULL OR (typeof("amount_cents") = 'integer' AND "amount_cents" > 0 AND "amount_cents" <= 100000000000))
);
--> statement-breakpoint
CREATE INDEX `loan_parts_split_idx` ON `loan_parts` (`split_id`);--> statement-breakpoint
CREATE INDEX `loan_parts_property_idx` ON `loan_parts` (`property_id`);--> statement-breakpoint
CREATE INDEX `loan_parts_unit_idx` ON `loan_parts` (`unit_id`);--> statement-breakpoint
CREATE TABLE `loan_repayments` (
	`id` text PRIMARY KEY NOT NULL,
	`loan_id` text NOT NULL,
	`kind` text NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`new_loan_id` text,
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`new_loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "loan_repayments_new_loan_valid" CHECK("new_loan_id" IS NULL OR ("kind" = 'payoff' AND "new_loan_id" <> "loan_id")),
	CONSTRAINT "loan_repayments_kind_known" CHECK("kind" IN ('extra', 'grant', 'payoff')),
	CONSTRAINT "loan_repayments_date_valid" CHECK("date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "loan_repayments_amount_valid" CHECK("amount_cents" IS NULL OR (typeof("amount_cents") = 'integer' AND "amount_cents" > 0 AND "amount_cents" <= 100000000000))
);
--> statement-breakpoint
CREATE INDEX `loan_repayments_loan_idx` ON `loan_repayments` (`loan_id`);--> statement-breakpoint
CREATE INDEX `loan_repayments_new_loan_idx` ON `loan_repayments` (`new_loan_id`);--> statement-breakpoint
CREATE TABLE `loan_splits` (
	`id` text PRIMARY KEY NOT NULL,
	`loan_id` text NOT NULL,
	`valid_from` text,
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "loan_splits_valid_from_valid" CHECK("valid_from" IS NULL OR "valid_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `loan_splits_loan_from_idx` ON `loan_splits` (`loan_id`,`valid_from`);--> statement-breakpoint
CREATE TABLE `loan_terms` (
	`id` text PRIMARY KEY NOT NULL,
	`loan_id` text NOT NULL,
	`valid_from` text,
	`rate_milli` integer,
	`payment_cents` integer,
	`repayment_kind` text,
	`fixed_until` text,
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "loan_terms_valid_from_valid" CHECK("valid_from" IS NULL OR "valid_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "loan_terms_rate_valid" CHECK("rate_milli" IS NULL OR (typeof("rate_milli") = 'integer' AND "rate_milli" BETWEEN 0 AND 100000)),
	CONSTRAINT "loan_terms_payment_valid" CHECK("payment_cents" IS NULL OR (typeof("payment_cents") = 'integer' AND "payment_cents" >= 0 AND "payment_cents" <= 100000000000)),
	CONSTRAINT "loan_terms_repayment_kind_known" CHECK("repayment_kind" IN ('annuity', 'linear', 'bullet')),
	CONSTRAINT "loan_terms_fixed_until_valid" CHECK("fixed_until" IS NULL OR "fixed_until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `loan_terms_loan_from_idx` ON `loan_terms` (`loan_id`,`valid_from`);--> statement-breakpoint
CREATE TABLE `loan_years` (
	`loan_id` text NOT NULL,
	`year` integer NOT NULL,
	`interest_cents` integer,
	`principal_cents` integer,
	`balance_cents` integer,
	PRIMARY KEY(`loan_id`, `year`),
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "loan_years_year_valid" CHECK(typeof("year") = 'integer' AND "year" BETWEEN 1950 AND 2200),
	CONSTRAINT "loan_years_interest_valid" CHECK("interest_cents" IS NULL OR (typeof("interest_cents") = 'integer' AND "interest_cents" >= 0 AND "interest_cents" <= 100000000000)),
	CONSTRAINT "loan_years_principal_valid" CHECK("principal_cents" IS NULL OR (typeof("principal_cents") = 'integer' AND "principal_cents" >= 0 AND "principal_cents" <= 100000000000)),
	CONSTRAINT "loan_years_balance_valid" CHECK("balance_cents" IS NULL OR (typeof("balance_cents") = 'integer' AND "balance_cents" >= 0 AND "balance_cents" <= 100000000000)),
	CONSTRAINT "loan_years_values_complete" CHECK("interest_cents" IS NOT NULL OR "principal_cents" IS NOT NULL OR "balance_cents" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE `loans` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`lender` text,
	`iban` text,
	`amount_cents` integer,
	`paid_out_on` text,
	`first_payment_on` text,
	`ends_on` text,
	`note` text,
	CONSTRAINT "loans_label_valid" CHECK(length(trim("label")) BETWEEN 1 AND 120),
	CONSTRAINT "loans_lender_valid" CHECK("lender" IS NULL OR length(trim("lender")) BETWEEN 1 AND 120),
	CONSTRAINT "loans_amount_valid" CHECK("amount_cents" IS NULL OR (typeof("amount_cents") = 'integer' AND "amount_cents" > 0 AND "amount_cents" <= 100000000000)),
	CONSTRAINT "loans_paid_out_on_valid" CHECK("paid_out_on" IS NULL OR "paid_out_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "loans_first_payment_on_valid" CHECK("first_payment_on" IS NULL OR "first_payment_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "loans_first_payment_after_payout" CHECK("paid_out_on" IS NULL OR "first_payment_on" IS NULL OR "first_payment_on" >= "paid_out_on"),
	CONSTRAINT "loans_ends_on_valid" CHECK("ends_on" IS NULL OR "ends_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "loans_term_valid" CHECK("paid_out_on" IS NULL OR "ends_on" IS NULL OR "ends_on" >= "paid_out_on"),
	CONSTRAINT "loans_note_valid" CHECK("note" IS NULL OR length("note") <= 2000)
);
