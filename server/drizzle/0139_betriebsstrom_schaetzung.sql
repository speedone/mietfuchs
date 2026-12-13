CREATE TABLE `operating_power_devices` (
	`estimate_id` text NOT NULL,
	`position` integer NOT NULL,
	`label` text NOT NULL,
	`watts` real NOT NULL,
	`hours_per_day` real NOT NULL,
	`days` integer,
	PRIMARY KEY(`estimate_id`, `position`),
	FOREIGN KEY (`estimate_id`) REFERENCES `operating_power_estimates`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "operating_power_devices_watts_positive" CHECK("watts" > 0),
	CONSTRAINT "operating_power_devices_hours_valid" CHECK("hours_per_day" > 0 AND "hours_per_day" <= 24),
	CONSTRAINT "operating_power_devices_days_valid" CHECK("days" BETWEEN 1 AND 366)
);
--> statement-breakpoint
CREATE TABLE `operating_power_estimates` (
	`id` text PRIMARY KEY NOT NULL,
	`plant_id` text NOT NULL,
	`period` text NOT NULL,
	`method` text NOT NULL,
	`general_item_id` text,
	`deduction_id` text,
	`bill_kwh` real,
	`heating_days` integer,
	`measured_kwh` real,
	`own_cents` integer,
	`basis` text,
	FOREIGN KEY (`plant_id`) REFERENCES `heating_plants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`general_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`deduction_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "operating_power_estimates_method_known" CHECK("method" IN ('estimate', 'measured', 'own')),
	CONSTRAINT "operating_power_estimates_period_valid" CHECK("period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("period", 6, 2) AS INTEGER) BETWEEN 1 AND 12)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operating_power_estimates_plant_period` ON `operating_power_estimates` (`plant_id`,`period`);--> statement-breakpoint
CREATE INDEX `operating_power_estimates_deduction_idx` ON `operating_power_estimates` (`deduction_id`);--> statement-breakpoint
CREATE INDEX `operating_power_estimates_general_idx` ON `operating_power_estimates` (`general_item_id`);