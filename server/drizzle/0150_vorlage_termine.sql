CREATE TABLE `letter_dates` (
	`id` integer PRIMARY KEY NOT NULL,
	`credit_days` integer,
	`debit_days` integer,
	`adjust_from_months` integer,
	CONSTRAINT "letter_dates_id_valid" CHECK("letter_dates"."id" = 1),
	CONSTRAINT "letter_dates_credit_valid" CHECK("credit_days" IS NULL OR (typeof("credit_days") = 'integer' AND "credit_days" BETWEEN 1 AND 365)),
	CONSTRAINT "letter_dates_debit_valid" CHECK("debit_days" IS NULL OR (typeof("debit_days") = 'integer' AND "debit_days" BETWEEN 14 AND 365)),
	CONSTRAINT "letter_dates_months_valid" CHECK("adjust_from_months" IS NULL OR (typeof("adjust_from_months") = 'integer' AND "adjust_from_months" BETWEEN 1 AND 12))
);
--> statement-breakpoint
CREATE TABLE `property_letter_dates` (
	`property_id` text PRIMARY KEY NOT NULL,
	`credit_days` integer,
	`debit_days` integer,
	`adjust_from_months` integer,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_letter_dates_credit_valid" CHECK("credit_days" IS NULL OR (typeof("credit_days") = 'integer' AND "credit_days" BETWEEN 1 AND 365)),
	CONSTRAINT "property_letter_dates_debit_valid" CHECK("debit_days" IS NULL OR (typeof("debit_days") = 'integer' AND "debit_days" BETWEEN 14 AND 365)),
	CONSTRAINT "property_letter_dates_months_valid" CHECK("adjust_from_months" IS NULL OR (typeof("adjust_from_months") = 'integer' AND "adjust_from_months" BETWEEN 1 AND 12))
);
