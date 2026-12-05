CREATE TABLE `cost_item_caretaker` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tenancy_caretaker_fees` (
	`tenancy_id` text NOT NULL,
	`from` text NOT NULL,
	`monthly_cents` integer NOT NULL,
	PRIMARY KEY(`tenancy_id`, `from`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_caretaker_fees_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "tenancy_caretaker_fees_monthly_not_negative" CHECK("monthly_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE `tenancy_caretaker_tasks` (
	`tenancy_id` text NOT NULL,
	`task` text NOT NULL,
	`from` text NOT NULL,
	`until` text,
	PRIMARY KEY(`tenancy_id`, `task`, `from`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tenancy_caretaker_tasks_task_known" CHECK("task" IN ('Gebäudereinigung', 'Straßenreinigung', 'Gartenpflege')),
	CONSTRAINT "tenancy_caretaker_tasks_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("from", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "tenancy_caretaker_tasks_until_valid" CHECK("until" IS NULL OR ("until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("until", 6, 2) AS INTEGER) BETWEEN 1 AND 12 AND "until" >= "from"))
);
