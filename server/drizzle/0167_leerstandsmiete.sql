CREATE TABLE `unit_vacancy_rents` (
	`unit_id` text NOT NULL,
	`from` text NOT NULL,
	`monthly_cents` integer NOT NULL,
	PRIMARY KEY(`unit_id`, `from`),
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "unit_vacancy_rents_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "unit_vacancy_rents_monthly_positive" CHECK("monthly_cents" > 0)
);
