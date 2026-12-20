PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`tenancy_id` text NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`note` text,
	`kind` text DEFAULT 'rent' NOT NULL,
	`designated_month` text,
	`designated_settlement` text,
	`designated_component` text,
	`designated_claim` text,
	FOREIGN KEY (`tenancy_id`) REFERENCES `tenancies`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "payments_kind_known" CHECK("kind" IN ('rent', 'settlement', 'tenantClaim')),
	CONSTRAINT "payments_designated_month_valid" CHECK("designated_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("designated_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12),
	CONSTRAINT "payments_designated_settlement_valid" CHECK("designated_settlement" IS NULL OR ("kind" = 'settlement' AND ("designated_settlement" GLOB 'objekt:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]' OR "designated_settlement" GLOB 'anlage:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]'))),
	CONSTRAINT "payments_designated_claim_valid" CHECK("designated_claim" IS NULL OR ("kind" = 'tenantClaim' AND ("designated_claim" GLOB 'kleinreparatur:?*' OR "designated_claim" GLOB 'forderung:?*'))),
	CONSTRAINT "payments_claim_fields_valid" CHECK("kind" <> 'tenantClaim' OR ("designated_month" IS NULL AND "designated_component" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_payments`("id", "tenancy_id", "date", "amount_cents", "note", "kind", "designated_month", "designated_settlement", "designated_component", "designated_claim") SELECT "id", "tenancy_id", "date", "amount_cents", "note", "kind", "designated_month", "designated_settlement", "designated_component", "designated_claim" FROM `payments`;--> statement-breakpoint
DROP TABLE `payments`;--> statement-breakpoint
ALTER TABLE `__new_payments` RENAME TO `payments`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
-- Angehängt (#1035, Datenanweisung, siehe „Datenanweisungen“ in README.md): Jede als bezahlt eingetragene Kleinreparatur
-- wird eine Zahlung der Art „Forderung“ (`tenantClaim`) mit Tag und Betrag wie gespeichert, bestimmt für die Reparatur.
-- Die Spalten an der Zuordnung entfallen erst in 0157, damit sie hier noch lesbar sind. Die Kennung ist fest je Position
-- (eine Zahlung je Zuordnung).
INSERT INTO `payments`("id", "tenancy_id", "date", "amount_cents", "note", "kind", "designated_claim") SELECT 'kleinreparatur-' || "cost_item_id", "tenancy_id", "paid_on", "paid_cents", 'Erstattung Kleinreparatur', 'tenantClaim', 'kleinreparatur:' || "cost_item_id" FROM `cost_item_small_repair` WHERE "paid_on" IS NOT NULL AND "paid_cents" IS NOT NULL;
