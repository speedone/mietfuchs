CREATE TABLE `claim_numbers` (
	`tenancy_id` text NOT NULL,
	`designation` text NOT NULL,
	`number` text NOT NULL,
	PRIMARY KEY(`tenancy_id`, `designation`),
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "claim_numbers_designation_known" CHECK("designation" LIKE 'forderung:_%' OR "designation" LIKE 'kleinreparatur:_%'),
	CONSTRAINT "claim_numbers_number_valid" CHECK(length(trim("number")) BETWEEN 1 AND 40)
);
