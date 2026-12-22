CREATE TABLE `report_views` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`report` text NOT NULL,
	`settings` text NOT NULL,
	CONSTRAINT "report_views_name_valid" CHECK(length(trim("name")) BETWEEN 1 AND 80),
	CONSTRAINT "report_views_report_valid" CHECK(length("report") BETWEEN 1 AND 60),
	CONSTRAINT "report_views_settings_valid" CHECK(json_valid("settings") AND json_type("settings") = 'object' AND length("settings") <= 100000)
);
