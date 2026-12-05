CREATE TABLE `parking_rents` (
	`tenancy_id` text NOT NULL,
	`from` text NOT NULL,
	`monthly_cents` integer NOT NULL,
	PRIMARY KEY(`tenancy_id`, `from`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "parking_rents_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "parking_rents_monthly_not_negative" CHECK("monthly_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE `tenancy_parking` (
	`tenancy_id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`label` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_parking_mode_known" CHECK("mode" IN ('included', 'separate')),
	CONSTRAINT "tenancy_parking_label_valid" CHECK("label" IS NULL OR (typeof("label") = 'text' AND length("label") BETWEEN 1 AND 100))
);
