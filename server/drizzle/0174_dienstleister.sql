CREATE TABLE `contractors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`trade` text,
	`contact_person` text,
	`address` text,
	`phone` text,
	`emergency_phone` text,
	`email` text,
	`customer_number` text,
	`note` text,
	CONSTRAINT "contractors_name_valid" CHECK(length(trim("name")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE `damages` ADD `contractor` text;