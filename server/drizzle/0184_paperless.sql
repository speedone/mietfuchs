CREATE TABLE `fetched_documents` (
	`source` text NOT NULL,
	`document_id` integer NOT NULL,
	`added` text NOT NULL,
	`title` text NOT NULL,
	`upload` text,
	`sha256` text NOT NULL,
	`fetched_at` text NOT NULL,
	`outcome` text NOT NULL,
	`note` text,
	`tagged` integer NOT NULL,
	PRIMARY KEY(`source`, `document_id`, `added`),
	CONSTRAINT "fetched_documents_outcome_known" CHECK("outcome" IN ('taken', 'matched', 'refused'))
);
