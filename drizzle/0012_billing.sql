CREATE TABLE `billing_overages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`month` char(7) NOT NULL,
	`lookups` int NOT NULL,
	`amount_cents` int NOT NULL,
	`stripe_ref` varchar(100),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `billing_overages_id` PRIMARY KEY(`id`),
	CONSTRAINT `billing_overages_company_month` UNIQUE(`company_id`,`month`)
);
--> statement-breakpoint
ALTER TABLE `company_settings` MODIFY COLUMN `monthly_lookup_limit` int NOT NULL DEFAULT 1300;--> statement-breakpoint
ALTER TABLE `companies` ADD `stripe_subscription_id` varchar(100);--> statement-breakpoint
ALTER TABLE `companies` ADD `billing_interval` varchar(10);--> statement-breakpoint
ALTER TABLE `companies` ADD `current_period_end` datetime;--> statement-breakpoint
ALTER TABLE `companies` ADD `trial_ends_at` datetime;--> statement-breakpoint
ALTER TABLE `companies` ADD `past_due_since` datetime;--> statement-breakpoint
ALTER TABLE `billing_overages` ADD CONSTRAINT `billing_overages_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;