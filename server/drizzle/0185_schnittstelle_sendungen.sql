CREATE TABLE `api_sendings` (
	`key_id` text NOT NULL,
	`sending_id` text NOT NULL,
	`kind` text NOT NULL,
	`fingerprint` text NOT NULL,
	`record_id` text NOT NULL,
	`answer` text NOT NULL,
	`at` text NOT NULL,
	PRIMARY KEY(`key_id`, `sending_id`),
	CONSTRAINT "api_sendings_kind_known" CHECK("kind" IN ('reading', 'receipt')),
	CONSTRAINT "api_sendings_sending_id_valid" CHECK(length("sending_id") BETWEEN 1 AND 100),
	CONSTRAINT "api_sendings_answer_valid" CHECK(json_valid("answer") AND json_type("answer") = 'object')
);
