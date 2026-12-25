ALTER TABLE `assessment_lines` ADD `service_from` text;--> statement-breakpoint
ALTER TABLE `assessment_lines` ADD `service_to` text;--> statement-breakpoint
ALTER TABLE `assessments` ADD `by_payment` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `assessments` ADD `paid_on` text;