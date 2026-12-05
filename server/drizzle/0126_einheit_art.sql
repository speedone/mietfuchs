CREATE TABLE `unit_kind_changes` (
	`unit_id` text NOT NULL,
	`from` text NOT NULL,
	`kind` text NOT NULL,
	PRIMARY KEY(`unit_id`, `from`),
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "unit_kind_changes_kind_known" CHECK("kind" IN ('wohnung', 'gewerbe', 'stellplatz', 'lager')),
	CONSTRAINT "unit_kind_changes_from_valid" CHECK("from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
ALTER TABLE `units` ADD `kind` text;