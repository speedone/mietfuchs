CREATE TABLE `custom_reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text,
	`unit_id` text,
	`equipment_id` text,
	`title` text NOT NULL,
	`due_on` text NOT NULL,
	`anchor_day` integer NOT NULL,
	`repeat_months` integer,
	`note` text,
	`done_on` text,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "custom_reminders_title_valid" CHECK(length(trim("title")) BETWEEN 1 AND 120),
	CONSTRAINT "custom_reminders_due_on_valid" CHECK("due_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "custom_reminders_anchor_day_valid" CHECK(typeof("anchor_day") = 'integer' AND "anchor_day" BETWEEN 1 AND 31),
	CONSTRAINT "custom_reminders_repeat_valid" CHECK("repeat_months" IS NULL OR (typeof("repeat_months") = 'integer' AND "repeat_months" BETWEEN 1 AND 120)),
	CONSTRAINT "custom_reminders_note_valid" CHECK("note" IS NULL OR length("note") <= 2000),
	CONSTRAINT "custom_reminders_done_on_valid" CHECK("done_on" IS NULL OR "done_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "custom_reminders_scope_valid" CHECK("property_id" IS NOT NULL OR ("unit_id" IS NULL AND "equipment_id" IS NULL)),
	CONSTRAINT "custom_reminders_done_valid" CHECK("done_on" IS NULL OR "repeat_months" IS NULL)
);
--> statement-breakpoint
CREATE INDEX `custom_reminders_property_idx` ON `custom_reminders` (`property_id`);--> statement-breakpoint
CREATE INDEX `custom_reminders_unit_idx` ON `custom_reminders` (`unit_id`);--> statement-breakpoint
CREATE INDEX `custom_reminders_equipment_idx` ON `custom_reminders` (`equipment_id`);--> statement-breakpoint
CREATE TABLE `equipment_duty_settings` (
	`equipment_id` text NOT NULL,
	`duty_key` text NOT NULL,
	`interval_months` integer,
	`due_override` text,
	`disabled_reason` text,
	`last_done_on` text,
	`last_due_month` text,
	`optimization_needed` integer,
	PRIMARY KEY(`equipment_id`, `duty_key`),
	FOREIGN KEY (`equipment_id`) REFERENCES `equipment`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "equipment_duty_settings_key_valid" CHECK(length("duty_key") BETWEEN 1 AND 80),
	CONSTRAINT "equipment_duty_settings_interval_valid" CHECK("interval_months" IS NULL OR (typeof("interval_months") = 'integer' AND "interval_months" BETWEEN 1 AND 240)),
	CONSTRAINT "equipment_duty_settings_due_override_valid" CHECK("due_override" IS NULL OR "due_override" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "equipment_duty_settings_last_done_on_valid" CHECK("last_done_on" IS NULL OR "last_done_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "equipment_duty_settings_reason_valid" CHECK("disabled_reason" IS NULL OR length(trim("disabled_reason")) BETWEEN 1 AND 200),
	CONSTRAINT "equipment_duty_settings_due_month_valid" CHECK("last_due_month" IS NULL OR ("last_due_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("last_due_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12)),
	CONSTRAINT "equipment_duty_settings_optimization_known" CHECK("optimization_needed" IS NULL OR "optimization_needed" IN (0, 1))
);
