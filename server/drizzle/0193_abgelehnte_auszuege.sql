CREATE TABLE `bank_refused_statements` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`file_name` text NOT NULL,
	`inner_file` text,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bank_refused_statements_from_valid" CHECK("from_date" IS NULL OR "from_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "bank_refused_statements_to_valid" CHECK("to_date" IS NULL OR "to_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `bank_refused_statements_account_idx` ON `bank_refused_statements` (`account_id`);