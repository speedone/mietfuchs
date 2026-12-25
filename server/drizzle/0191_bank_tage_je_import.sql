CREATE TABLE `bank_open_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`import_id` text,
	`same_as_import_id` text,
	`file_sha256` text NOT NULL,
	`file_name` text NOT NULL,
	`line_key` text NOT NULL,
	`booking_date` text NOT NULL,
	`amount_cents` integer,
	`line_count` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`import_id`) REFERENCES `bank_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`same_as_import_id`) REFERENCES `bank_imports`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "bank_open_lines_line_count_positive" CHECK("line_count" > 0),
	CONSTRAINT "bank_open_lines_booking_date_valid" CHECK("booking_date" IS NULL OR "booking_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `bank_open_lines_account_date_idx` ON `bank_open_lines` (`account_id`,`booking_date`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_bank_days` (
	`account_id` text NOT NULL,
	`date` text NOT NULL,
	`import_id` text NOT NULL,
	`entry_count` integer NOT NULL,
	`credit_cents` integer NOT NULL,
	`debit_cents` integer NOT NULL,
	PRIMARY KEY(`account_id`, `date`, `import_id`),
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`import_id`) REFERENCES `bank_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bank_days_entry_count_not_negative" CHECK("entry_count" >= 0),
	CONSTRAINT "bank_days_credit_not_negative" CHECK("credit_cents" >= 0),
	CONSTRAINT "bank_days_debit_not_negative" CHECK("debit_cents" >= 0),
	CONSTRAINT "bank_days_date_valid" CHECK("date" IS NULL OR "date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
INSERT INTO `__new_bank_days`("account_id", "date", "import_id", "entry_count", "credit_cents", "debit_cents") SELECT "account_id", "date", "import_id", "entry_count", "credit_cents", "debit_cents" FROM `bank_days`;--> statement-breakpoint
DROP TABLE `bank_days`;--> statement-breakpoint
ALTER TABLE `__new_bank_days` RENAME TO `bank_days`;--> statement-breakpoint
PRAGMA foreign_keys=ON;