PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_deposit_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`purpose` text,
	`payment_id` text,
	`note` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "deposit_entries_amount_positive" CHECK("amount_cents" > 0),
	CONSTRAINT "deposit_entries_kind_known" CHECK("kind" IN ('received', 'interest', 'applied', 'refunded', 'handedOver')),
	CONSTRAINT "deposit_entries_purpose_known" CHECK("purpose" IN ('rent', 'settlement', 'damage', 'other')),
	CONSTRAINT "deposit_entries_purpose_valid" CHECK(("kind" = 'applied') = ("purpose" IS NOT NULL)),
	CONSTRAINT "deposit_entries_payment_valid" CHECK("payment_id" IS NULL OR "kind" = 'applied'),
	CONSTRAINT "deposit_entries_date_valid" CHECK("date" IS NULL OR "date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_deposit_entries`("id", "tenancy_id", "date", "kind", "amount_cents", "purpose", "payment_id", "note") SELECT "id", "tenancy_id", "date", "kind", "amount_cents", "purpose", "payment_id", "note" FROM `deposit_entries`;--> statement-breakpoint
DROP TABLE `deposit_entries`;--> statement-breakpoint
ALTER TABLE `__new_deposit_entries` RENAME TO `deposit_entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `deposit_entries_tenancy_idx` ON `deposit_entries` (`tenancy_id`);--> statement-breakpoint
CREATE INDEX `deposit_entries_payment_idx` ON `deposit_entries` (`payment_id`);