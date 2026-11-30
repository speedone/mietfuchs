CREATE TABLE `tenancy_letter_taken_steps` (
	`tenancy_id` text NOT NULL,
	`doc` text NOT NULL,
	`from_month` text NOT NULL,
	`cents` integer NOT NULL,
	`heating_cents` integer,
	PRIMARY KEY(`tenancy_id`, `doc`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_letter_taken_steps_doc_complete" CHECK(length("doc") > 0),
	CONSTRAINT "tenancy_letter_taken_steps_from_valid" CHECK("from_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "tenancy_letter_taken_steps_cents_valid" CHECK(typeof("cents") = 'integer' AND "cents" >= 0 AND ("heating_cents" IS NULL OR (typeof("heating_cents") = 'integer' AND "heating_cents" >= 0 AND "heating_cents" <= "cents")))
);
