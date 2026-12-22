CREATE TABLE `rent_increase_round_letters` (
	`increase_id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	FOREIGN KEY (`increase_id`) REFERENCES `rent_increases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`round_id`) REFERENCES `rent_increase_rounds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rent_increase_round_letters_round_idx` ON `rent_increase_round_letters` (`round_id`);--> statement-breakpoint
CREATE TABLE `rent_increase_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_on` text NOT NULL,
	CONSTRAINT "rent_increase_rounds_name_filled" CHECK(trim("name") <> ''),
	CONSTRAINT "rent_increase_rounds_created_on_valid" CHECK("created_on" IS NULL OR "created_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
