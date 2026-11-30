PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bank_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`import_id` text NOT NULL,
	`booking_date` text NOT NULL,
	`value_date` text,
	`amount_cents` integer NOT NULL,
	`counterparty_name` text,
	`counterparty_iban` text,
	`ultimate_party_name` text,
	`purpose` text NOT NULL,
	`bank_reference` text,
	`end_to_end_id` text,
	`reversal` integer DEFAULT false NOT NULL,
	`fingerprint` text NOT NULL,
	`batch_reference` text,
	`batch_part` integer,
	`batch_parts` integer,
	`batch_total_cents` integer,
	`set_aside` text,
	`answer_tenancy_id` text,
	`answer_as` text,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`import_id`) REFERENCES `bank_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bank_transactions_amount_valid" CHECK("amount_cents" <> 0),
	CONSTRAINT "bank_transactions_set_aside_known" CHECK("set_aside" IN ('transfer', 'notRental', 'other')),
	CONSTRAINT "bank_transactions_answer_as_known" CHECK("answer_as" IN ('rent', 'deposit')),
	CONSTRAINT "bank_transactions_answer_complete" CHECK(("answer_as" IS NULL) = ("answer_tenancy_id" IS NULL)),
	CONSTRAINT "bank_transactions_booking_date_valid" CHECK("booking_date" IS NULL OR "booking_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "bank_transactions_value_date_valid" CHECK("value_date" IS NULL OR "value_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_bank_transactions`("id", "account_id", "import_id", "booking_date", "value_date", "amount_cents", "counterparty_name", "counterparty_iban", "ultimate_party_name", "purpose", "bank_reference", "end_to_end_id", "reversal", "fingerprint", "batch_reference", "batch_part", "batch_parts", "batch_total_cents", "set_aside", "answer_tenancy_id", "answer_as") SELECT "id", "account_id", "import_id", "booking_date", "value_date", "amount_cents", "counterparty_name", "counterparty_iban", "ultimate_party_name", "purpose", "bank_reference", "end_to_end_id", "reversal", "fingerprint", "batch_reference", "batch_part", "batch_parts", "batch_total_cents", "set_aside", "answer_tenancy_id", "answer_as" FROM `bank_transactions`;--> statement-breakpoint
DROP TABLE `bank_transactions`;--> statement-breakpoint
ALTER TABLE `__new_bank_transactions` RENAME TO `bank_transactions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `bank_transactions_account_date_idx` ON `bank_transactions` (`account_id`,`booking_date`);--> statement-breakpoint
CREATE INDEX `bank_transactions_fingerprint_idx` ON `bank_transactions` (`fingerprint`);--> statement-breakpoint
CREATE TABLE `__new_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`note` text,
	`kind` text DEFAULT 'rent' NOT NULL,
	`designated_month` text,
	`designated_settlement` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "payments_kind_known" CHECK("kind" IN ('rent', 'settlement')),
	CONSTRAINT "payments_designated_month_valid" CHECK("designated_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("designated_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "payments_designated_settlement_valid" CHECK("designated_settlement" IS NULL OR ("kind" = 'settlement' AND ("designated_settlement" GLOB 'objekt:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]' OR "designated_settlement" GLOB 'anlage:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]')))
);
--> statement-breakpoint
INSERT INTO `__new_payments`("id", "tenancy_id", "date", "amount_cents", "note", "kind", "designated_month", "designated_settlement") SELECT "id", "tenancy_id", "date", "amount_cents", "note", "kind", "designated_month", "designated_settlement" FROM `payments`;--> statement-breakpoint
DROP TABLE `payments`;--> statement-breakpoint
ALTER TABLE `__new_payments` RENAME TO `payments`;