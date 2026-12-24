CREATE TABLE `demand_letter_texts` (
	`kind` text NOT NULL,
	`block` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`kind`, `block`),
	CONSTRAINT "demand_letter_texts_kind_known" CHECK("kind" IN ('rentReminder', 'settlementReminder', 'claimStatement', 'claimReminder')),
	CONSTRAINT "demand_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'purpose', 'closing', 'greeting'))
);
--> statement-breakpoint
CREATE TABLE `property_demand_letter_texts` (
	`property_id` text NOT NULL,
	`kind` text NOT NULL,
	`block` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`property_id`, `kind`, `block`),
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_demand_letter_texts_kind_known" CHECK("kind" IN ('rentReminder', 'settlementReminder', 'claimStatement', 'claimReminder')),
	CONSTRAINT "property_demand_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'purpose', 'closing', 'greeting'))
);
