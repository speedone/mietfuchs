CREATE TABLE `cost_item_device` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	`device_kind` text NOT NULL,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `cost_item_key_agreed` (
	`cost_item_id` text NOT NULL,
	`tenancy_id` text NOT NULL,
	PRIMARY KEY(`cost_item_id`, `tenancy_id`),
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_cost_items` (
	`id` text PRIMARY KEY NOT NULL,
	`property_id` text NOT NULL,
	`period` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`vendor` text,
	`amount_cents` integer NOT NULL,
	`key` text NOT NULL,
	`direct_unit_id` text,
	`meter_type` text,
	`labor_35a_cents` integer,
	`invoice_file` text,
	`external_measure` text,
	`external_total` real,
	`external_total_cents` integer,
	`participants_limited` integer,
	`service_from` text,
	`service_to` text,
	`tax_year` integer,
	`paid_on` text,
	`heating_part` text,
	`heating_plant_id` text,
	`fuel_delivery_id` text,
	`heating_target` text,
	`operating_power` text,
	`operating_power_item_id` text,
	`operating_power_basis` text,
	`operating_power_general_id` text,
	`operating_power_reported` integer,
	`source_id` text,
	`spread_years` integer,
	`room_split` text,
	`includes_water` integer,
	FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`direct_unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`heating_plant_id`) REFERENCES `heating_plants`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`fuel_delivery_id`) REFERENCES `fuel_deliveries`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`operating_power_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`operating_power_general_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_id`) REFERENCES `cost_sources`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "cost_items_period_valid" CHECK("period" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("period", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "cost_items_key_known" CHECK("key" IN ('area', 'persons', 'units', 'direct', 'meter', 'custom', 'external', 'amounts', 'heatingSystem', 'devices')),
	CONSTRAINT "cost_items_meter_type_known" CHECK("meter_type" IN ('kaltwasser', 'warmwasser', 'strom', 'waerme', 'hkv', 'sonstig')),
	CONSTRAINT "cost_items_room_split_known" CHECK("room_split" IN ('area', 'persons')),
	CONSTRAINT "cost_items_external_measure_known" CHECK("external_measure" IN ('mea', 'area', 'units')),
	CONSTRAINT "cost_items_service_complete" CHECK(("service_from" IS NULL) = ("service_to" IS NULL)),
	CONSTRAINT "cost_items_service_from_valid" CHECK("service_from" IS NULL OR "service_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "cost_items_service_to_valid" CHECK("service_to" IS NULL OR "service_to" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "cost_items_service_order_valid" CHECK("service_from" IS NULL OR "service_from" <= "service_to"),
	CONSTRAINT "cost_items_tax_year_valid" CHECK("tax_year" IS NULL OR "tax_year" BETWEEN 1900 AND 2200),
	CONSTRAINT "cost_items_paid_on_valid" CHECK("paid_on" IS NULL OR "paid_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "cost_items_spread_years_valid" CHECK("spread_years" IS NULL OR "spread_years" BETWEEN 2 AND 5),
	CONSTRAINT "cost_items_heating_part_known" CHECK("heating_part" IN ('fuel', 'operating', 'metering')),
	CONSTRAINT "cost_items_heating_part_category_valid" CHECK("heating_part" IS NULL OR "category" = 'Heizung und Warmwasser'),
	CONSTRAINT "cost_items_heating_target_known" CHECK("heating_target" IN ('both', 'heating', 'water')),
	CONSTRAINT "cost_items_heating_target_category_valid" CHECK("heating_target" IS NULL OR "category" = 'Heizung und Warmwasser'),
	CONSTRAINT "cost_items_heating_system_complete" CHECK("key" <> 'heatingSystem' OR ("heating_target" IS NOT NULL AND "heating_part" IS NOT NULL AND "heating_plant_id" IS NOT NULL)),
	CONSTRAINT "cost_items_fuel_delivery_category_valid" CHECK("fuel_delivery_id" IS NULL OR "category" = 'Heizung und Warmwasser'),
	CONSTRAINT "cost_items_operating_power_known" CHECK("operating_power" IN ('included', 'deduction')),
	CONSTRAINT "cost_items_operating_power_included_valid" CHECK("operating_power" IS NOT 'included' OR ("category" = 'Heizung und Warmwasser' AND ("heating_part" IS NULL OR "heating_part" IN ('operating', 'fuel')))),
	CONSTRAINT "cost_items_operating_power_deduction_valid" CHECK("operating_power" IS NOT 'deduction' OR ("category" = 'Beleuchtung/Allgemeinstrom' AND "amount_cents" < 0)),
	CONSTRAINT "cost_items_operating_power_link_valid" CHECK("operating_power_item_id" IS NULL OR "operating_power" IS 'deduction'),
	CONSTRAINT "cost_items_operating_power_basis_valid" CHECK("operating_power_basis" IS NULL OR "operating_power" IS NOT NULL),
	CONSTRAINT "cost_items_operating_power_general_valid" CHECK("operating_power_general_id" IS NULL OR "operating_power" IS 'deduction'),
	CONSTRAINT "cost_items_operating_power_included_positive" CHECK("operating_power" IS NOT 'included' OR "amount_cents" > 0),
	CONSTRAINT "cost_items_operating_power_source_complete" CHECK("operating_power" IS NOT 'deduction' OR "operating_power_general_id" IS NOT NULL),
	CONSTRAINT "cost_items_operating_power_reported_valid" CHECK("operating_power_reported" IS NULL OR ("operating_power_reported" IN (0, 1) AND "operating_power" IS 'deduction' AND "operating_power_item_id" IS NULL)),
	CONSTRAINT "cost_items_external_total_positive" CHECK("external_total" > 0),
	CONSTRAINT "cost_items_external_complete" CHECK(("external_measure" IS NULL) = ("external_total" IS NULL) AND ("external_measure" IS NULL) = ("external_total_cents" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_cost_items`("id", "property_id", "period", "category", "description", "vendor", "amount_cents", "key", "direct_unit_id", "meter_type", "labor_35a_cents", "invoice_file", "external_measure", "external_total", "external_total_cents", "participants_limited", "service_from", "service_to", "tax_year", "paid_on", "heating_part", "heating_plant_id", "fuel_delivery_id", "heating_target", "operating_power", "operating_power_item_id", "operating_power_basis", "operating_power_general_id", "operating_power_reported", "source_id", "spread_years", "room_split", "includes_water") SELECT "id", "property_id", "period", "category", "description", "vendor", "amount_cents", "key", "direct_unit_id", "meter_type", "labor_35a_cents", "invoice_file", "external_measure", "external_total", "external_total_cents", "participants_limited", "service_from", "service_to", "tax_year", "paid_on", "heating_part", "heating_plant_id", "fuel_delivery_id", "heating_target", "operating_power", "operating_power_item_id", "operating_power_basis", "operating_power_general_id", "operating_power_reported", "source_id", "spread_years", "room_split", "includes_water" FROM `cost_items`;--> statement-breakpoint
DROP TABLE `cost_items`;--> statement-breakpoint
ALTER TABLE `__new_cost_items` RENAME TO `cost_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `cost_items_property_period_idx` ON `cost_items` (`property_id`,`period`);--> statement-breakpoint
CREATE INDEX `cost_items_source_idx` ON `cost_items` (`source_id`);