CREATE TABLE `unit_features` (
	`unit_id` text NOT NULL,
	`feature` text NOT NULL,
	PRIMARY KEY(`unit_id`, `feature`),
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "unit_features_feature_valid" CHECK(trim("feature") <> '')
);
