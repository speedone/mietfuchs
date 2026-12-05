CREATE TABLE `work_equipment` (
	`work_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	PRIMARY KEY(`work_id`, `equipment_id`),
	FOREIGN KEY (`work_id`) REFERENCES `works`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `work_equipment_equipment_idx` ON `work_equipment` (`equipment_id`);