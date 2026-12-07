CREATE TABLE `property_rent_letter_texts` (
	`property_id` text NOT NULL,
	`block` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`property_id`, `block`),
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "property_rent_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'closing', 'greeting'))
);
--> statement-breakpoint
CREATE TABLE `rent_letter_texts` (
	`block` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	CONSTRAINT "rent_letter_texts_block_known" CHECK("block" IN ('subject', 'salutation', 'intro', 'closing', 'greeting'))
);
