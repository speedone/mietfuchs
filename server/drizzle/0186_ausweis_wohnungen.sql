CREATE TABLE `equipment_units` (
	`equipment_id` text NOT NULL,
	`unit_id` text NOT NULL,
	PRIMARY KEY(`equipment_id`, `unit_id`),
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `equipment` ADD `units_limited` integer DEFAULT false NOT NULL;