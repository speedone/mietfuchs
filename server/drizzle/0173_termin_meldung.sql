ALTER TABLE `custom_reminders` ADD `damage_id` text;--> statement-breakpoint
CREATE INDEX `custom_reminders_damage_idx` ON `custom_reminders` (`damage_id`);