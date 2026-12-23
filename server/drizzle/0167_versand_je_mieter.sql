CREATE TABLE `settlement_dispatches` (
	`id` text PRIMARY KEY NOT NULL,
	`closed_id` text,
	`history_id` text,
	`heating_closed_id` text,
	`heating_history_id` text,
	`tenancy_id` text NOT NULL,
	`own_date` integer NOT NULL,
	`sent_at` text,
	`delivery` text,
	FOREIGN KEY (`closed_id`) REFERENCES `closed_settlements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`history_id`) REFERENCES `closed_settlement_history`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`heating_closed_id`) REFERENCES `closed_heating_settlements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`heating_history_id`) REFERENCES `closed_heating_settlement_history`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "settlement_dispatches_closing_valid" CHECK(("closed_id" IS NOT NULL) + ("history_id" IS NOT NULL) + ("heating_closed_id" IS NOT NULL) + ("heating_history_id" IS NOT NULL) = 1),
	CONSTRAINT "settlement_dispatches_sent_at_valid" CHECK("sent_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "settlement_dispatches_own_date_valid" CHECK("own_date" = 1 OR ("sent_at" IS NULL AND "delivery" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settlement_dispatches_closed_idx` ON `settlement_dispatches` (`closed_id`,`tenancy_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `settlement_dispatches_history_idx` ON `settlement_dispatches` (`history_id`,`tenancy_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `settlement_dispatches_heating_closed_idx` ON `settlement_dispatches` (`heating_closed_id`,`tenancy_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `settlement_dispatches_heating_history_idx` ON `settlement_dispatches` (`heating_history_id`,`tenancy_id`);