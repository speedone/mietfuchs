PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cost_item_amounts` (
	`cost_item_id` text NOT NULL,
	`tenancy_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`vat_cents` integer,
	PRIMARY KEY(`cost_item_id`, `tenancy_id`),
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cost_item_amounts_not_negative" CHECK("amount_cents" >= 0),
	CONSTRAINT "cost_item_amounts_vat_valid" CHECK("vat_cents" IS NULL OR "vat_cents" BETWEEN 0 AND "amount_cents")
);
--> statement-breakpoint
INSERT INTO `__new_cost_item_amounts`("cost_item_id", "tenancy_id", "amount_cents", "vat_cents") SELECT "cost_item_id", "tenancy_id", "amount_cents", "vat_cents" FROM `cost_item_amounts`;--> statement-breakpoint
DROP TABLE `cost_item_amounts`;--> statement-breakpoint
ALTER TABLE `__new_cost_item_amounts` RENAME TO `cost_item_amounts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;