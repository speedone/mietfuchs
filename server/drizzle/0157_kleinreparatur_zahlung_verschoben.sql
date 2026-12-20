PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cost_item_small_repair` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`repaired_on` text NOT NULL,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cost_item_small_repair_repaired_on_valid" CHECK("repaired_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_cost_item_small_repair`("cost_item_id", "tenancy_id", "repaired_on") SELECT "cost_item_id", "tenancy_id", "repaired_on" FROM `cost_item_small_repair`;--> statement-breakpoint
DROP TABLE `cost_item_small_repair`;--> statement-breakpoint
ALTER TABLE `__new_cost_item_small_repair` RENAME TO `cost_item_small_repair`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `cost_item_small_repair_tenancy_idx` ON `cost_item_small_repair` (`tenancy_id`);