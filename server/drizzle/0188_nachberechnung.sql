CREATE TABLE `supplementary_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`closed_id` text NOT NULL,
	`created_at` text NOT NULL,
	`sent_at` text,
	`settlement` text NOT NULL,
	FOREIGN KEY (`closed_id`) REFERENCES `closed_settlements`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "supplementary_settlements_sent_at_valid" CHECK("sent_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "supplementary_settlements_settlement_is_json" CHECK(json_valid("settlement"))
);
--> statement-breakpoint
CREATE INDEX `supplementary_settlements_closed_idx` ON `supplementary_settlements` (`closed_id`);