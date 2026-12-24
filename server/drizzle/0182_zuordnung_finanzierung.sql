CREATE TABLE `cost_item_financing` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	`decision` text NOT NULL,
	`loan_id` text,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cost_item_financing_decision_known" CHECK("decision" IN ('interest', 'other', 'none')),
	CONSTRAINT "cost_item_financing_loan_valid" CHECK(("decision" = 'interest' AND "loan_id" IS NOT NULL) OR "decision" = 'other' OR ("decision" = 'none' AND "loan_id" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `cost_item_financing_loan_idx` ON `cost_item_financing` (`loan_id`);