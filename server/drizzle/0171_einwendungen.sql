CREATE TABLE `settlement_objections` (
	`id` text PRIMARY KEY NOT NULL,
	`closed_id` text,
	`history_id` text,
	`heating_closed_id` text,
	`heating_history_id` text,
	`tenancy_id` text NOT NULL,
	`tenant_name` text NOT NULL,
	`received_on` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	FOREIGN KEY (`closed_id`) REFERENCES `closed_settlements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`history_id`) REFERENCES `closed_settlement_history`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`heating_closed_id`) REFERENCES `closed_heating_settlements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`heating_history_id`) REFERENCES `closed_heating_settlement_history`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "settlement_objections_closing_valid" CHECK(("closed_id" IS NOT NULL) + ("history_id" IS NOT NULL) + ("heating_closed_id" IS NOT NULL) + ("heating_history_id" IS NOT NULL) = 1),
	CONSTRAINT "settlement_objections_received_on_valid" CHECK("received_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "settlement_objections_status_valid" CHECK("status" IN ('open', 'done'))
);
--> statement-breakpoint
CREATE INDEX `settlement_objections_closed_idx` ON `settlement_objections` (`closed_id`);--> statement-breakpoint
CREATE INDEX `settlement_objections_history_idx` ON `settlement_objections` (`history_id`);--> statement-breakpoint
CREATE INDEX `settlement_objections_heating_closed_idx` ON `settlement_objections` (`heating_closed_id`);--> statement-breakpoint
CREATE INDEX `settlement_objections_heating_history_idx` ON `settlement_objections` (`heating_history_id`);