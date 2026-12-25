PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bank_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`file_sha256` text NOT NULL,
	`file_name` text NOT NULL,
	`format` text NOT NULL,
	`statement_id` text,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`opening_balance_cents` integer,
	`closing_balance_cents` integer,
	`imported_at` text NOT NULL,
	`skipped_days` text,
	`fingerprint_version` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bank_imports_format_known" CHECK("format" IN ('camt.052', 'camt.053', 'camt.054', 'mt940', 'csv')),
	CONSTRAINT "bank_imports_from_valid" CHECK("from_date" IS NULL OR "from_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "bank_imports_to_valid" CHECK("to_date" IS NULL OR "to_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_bank_imports`("id", "account_id", "file_sha256", "file_name", "format", "statement_id", "from_date", "to_date", "opening_balance_cents", "closing_balance_cents", "imported_at", "fingerprint_version") SELECT "id", "account_id", "file_sha256", "file_name", "format", "statement_id", "from_date", "to_date", "opening_balance_cents", "closing_balance_cents", "imported_at", "fingerprint_version" FROM `bank_imports`;--> statement-breakpoint
DROP TABLE `bank_imports`;--> statement-breakpoint
ALTER TABLE `__new_bank_imports` RENAME TO `bank_imports`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `bank_imports_file_idx` ON `bank_imports` (`account_id`,`file_sha256`,`from_date`,`to_date`);