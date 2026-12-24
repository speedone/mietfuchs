CREATE TABLE `filed_letters` (
	`document_id` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "filed_letters_content_valid" CHECK(json_valid("content") AND json_type("content") = 'object')
);
--> statement-breakpoint
CREATE TABLE `free_letter_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`audience` text NOT NULL,
	`name` text NOT NULL,
	`subject` text NOT NULL,
	`salutation` text NOT NULL,
	`body` text NOT NULL,
	`greeting` text NOT NULL,
	CONSTRAINT "free_letter_templates_audience_known" CHECK("audience" IN ('tenant', 'contractor')),
	CONSTRAINT "free_letter_templates_name_valid" CHECK(length(trim("name")) BETWEEN 1 AND 80)
);
