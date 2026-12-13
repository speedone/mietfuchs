CREATE TABLE `letter_adjust_rules` (
	`id` integer PRIMARY KEY NOT NULL,
	`raise` integer,
	`lower` integer,
	`raise_min_cents` integer,
	`lower_min_cents` integer,
	`step_cents` integer,
	CONSTRAINT "letter_adjust_rules_id_valid" CHECK("letter_adjust_rules"."id" = 1),
	CONSTRAINT "letter_adjust_rules_flags_valid" CHECK(("raise" IS NULL OR "raise" IN (0, 1)) AND ("lower" IS NULL OR "lower" IN (0, 1))),
	CONSTRAINT "letter_adjust_rules_min_valid" CHECK(("raise_min_cents" IS NULL OR (typeof("raise_min_cents") = 'integer' AND "raise_min_cents" BETWEEN 0 AND 100000)) AND ("lower_min_cents" IS NULL OR (typeof("lower_min_cents") = 'integer' AND "lower_min_cents" BETWEEN 0 AND 100000))),
	CONSTRAINT "letter_adjust_rules_step_valid" CHECK("step_cents" IS NULL OR "step_cents" IN (100, 500, 1000, 2000, 5000))
);
--> statement-breakpoint
CREATE TABLE `property_letter_adjust_rules` (
	`property_id` text PRIMARY KEY NOT NULL,
	`raise` integer,
	`lower` integer,
	`raise_min_cents` integer,
	`lower_min_cents` integer,
	`step_cents` integer,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_letter_adjust_rules_flags_valid" CHECK(("raise" IS NULL OR "raise" IN (0, 1)) AND ("lower" IS NULL OR "lower" IN (0, 1))),
	CONSTRAINT "property_letter_adjust_rules_min_valid" CHECK(("raise_min_cents" IS NULL OR (typeof("raise_min_cents") = 'integer' AND "raise_min_cents" BETWEEN 0 AND 100000)) AND ("lower_min_cents" IS NULL OR (typeof("lower_min_cents") = 'integer' AND "lower_min_cents" BETWEEN 0 AND 100000))),
	CONSTRAINT "property_letter_adjust_rules_step_valid" CHECK("step_cents" IS NULL OR "step_cents" IN (100, 500, 1000, 2000, 5000))
);
