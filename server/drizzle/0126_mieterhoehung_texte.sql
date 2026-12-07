CREATE TABLE `property_rent_letter_texts` (
	`property_id` text NOT NULL,
	`kind` text NOT NULL,
	`block` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`property_id`, `kind`, `block`),
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_rent_letter_texts_kind_known" CHECK("kind" IN ('comparison', 'index')),
	CONSTRAINT "property_rent_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'closing', 'greeting'))
);
--> statement-breakpoint
CREATE TABLE `rent_letter_texts` (
	`kind` text NOT NULL,
	`block` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`kind`, `block`),
	CONSTRAINT "rent_letter_texts_kind_known" CHECK("kind" IN ('comparison', 'index')),
	CONSTRAINT "rent_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'closing', 'greeting'))
);
