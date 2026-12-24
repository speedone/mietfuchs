CREATE TABLE `fetched_documents` (
	`document_id` integer NOT NULL,
	`added` text NOT NULL,
	`title` text NOT NULL,
	`upload` text,
	`sha256` text NOT NULL,
	`fetched_at` text NOT NULL,
	`outcome` text NOT NULL,
	`note` text,
	PRIMARY KEY(`document_id`, `added`),
	CONSTRAINT "fetched_documents_outcome_known" CHECK("outcome" IN ('taken', 'matched', 'refused'))
);
