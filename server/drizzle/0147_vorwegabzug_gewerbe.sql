CREATE TABLE `cost_item_commercial_share` (
	`cost_item_id` text PRIMARY KEY NOT NULL,
	`mode` text NOT NULL,
	`amount_cents` integer,
	`basis_points` integer,
	FOREIGN KEY (`cost_item_id`) REFERENCES `cost_items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "cost_item_commercial_share_mode_known" CHECK("cost_item_commercial_share"."mode" IN ('amount', 'percent')),
	CONSTRAINT "cost_item_commercial_share_complete" CHECK(("cost_item_commercial_share"."mode" = 'amount' AND "cost_item_commercial_share"."amount_cents" IS NOT NULL AND "cost_item_commercial_share"."amount_cents" <> 0 AND "cost_item_commercial_share"."basis_points" IS NULL) OR ("cost_item_commercial_share"."mode" = 'percent' AND "cost_item_commercial_share"."basis_points" BETWEEN 1 AND 10000 AND "cost_item_commercial_share"."amount_cents" IS NULL))
);
