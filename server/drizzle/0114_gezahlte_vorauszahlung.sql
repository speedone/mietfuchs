CREATE TABLE `prepayment_paid_choices` (
	`tenancy_id` text NOT NULL,
	`period` text NOT NULL,
	`amount_cents` integer NOT NULL,
	PRIMARY KEY(`tenancy_id`, `period`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "prepayment_paid_choices_period_valid" CHECK("period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("period", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "prepayment_paid_choices_amount_not_negative" CHECK("amount_cents" >= 0)
);
