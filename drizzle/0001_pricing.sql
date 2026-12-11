CREATE TABLE `company_settings` (
	`company_id` int NOT NULL,
	`zip` varchar(10),
	`monthly_lookup_limit` int NOT NULL DEFAULT 2000,
	CONSTRAINT `company_settings_company_id` PRIMARY KEY(`company_id`)
);
--> statement-breakpoint
CREATE TABLE `company_stores` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`retailer` enum('homedepot','lowes','menards') NOT NULL,
	`store_number` varchar(20),
	`store_name` varchar(200),
	`enabled` boolean NOT NULL DEFAULT true,
	CONSTRAINT `company_stores_id` PRIMARY KEY(`id`),
	CONSTRAINT `company_stores_uq` UNIQUE(`company_id`,`retailer`)
);
--> statement-breakpoint
CREATE TABLE `item_store_links` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`item_id` int NOT NULL,
	`retailer` enum('homedepot','lowes','menards') NOT NULL,
	`url` varchar(1000) NOT NULL,
	`product_id` varchar(40),
	`price_cents` int,
	`regular_price_cents` int,
	`in_stock` boolean,
	`store_number` varchar(20),
	`priced_at` datetime,
	`last_error` varchar(300),
	CONSTRAINT `item_store_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `item_store_links_uq` UNIQUE(`item_id`,`retailer`)
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`name` varchar(200) NOT NULL,
	`unit` varchar(30) NOT NULL DEFAULT 'ea',
	`category_id` int,
	`markup_bp_override` int,
	`labor_cents` int NOT NULL DEFAULT 0,
	`cost_source` enum('lowest','homedepot','lowes','menards','manual') NOT NULL DEFAULT 'lowest',
	`manual_cost_cents` int,
	`notes` varchar(1000),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `lookups` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`user_id` int,
	`job_id` int NOT NULL,
	`run_id` int,
	`item_id` int,
	`retailer` enum('homedepot','lowes','menards') NOT NULL,
	`product_id` varchar(40) NOT NULL,
	`store_number` varchar(20),
	`status` enum('queued','ok','failed') NOT NULL DEFAULT 'queued',
	`price_cents` int,
	`error` varchar(300),
	`billed_at` datetime,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`completed_at` datetime,
	CONSTRAINT `lookups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `refresh_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`user_id` int,
	`status` enum('running','done','failed') NOT NULL DEFAULT 'running',
	`lookup_count` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`finished_at` datetime,
	CONSTRAINT `refresh_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `refresh_runs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`job_id` int NOT NULL,
	`retailer` enum('homedepot','lowes','menards') NOT NULL,
	`apify_run_id` varchar(40),
	`dataset_id` varchar(40),
	`status` enum('starting','running','collected','failed') NOT NULL DEFAULT 'starting',
	`cost_micros` int,
	`error` varchar(500),
	`started_at` timestamp NOT NULL DEFAULT (now()),
	`last_checked_at` datetime,
	`finished_at` datetime,
	CONSTRAINT `refresh_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `refresh_runs_apify_uq` UNIQUE(`apify_run_id`)
);
--> statement-breakpoint
ALTER TABLE `company_settings` ADD CONSTRAINT `company_settings_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_stores` ADD CONSTRAINT `company_stores_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_store_links` ADD CONSTRAINT `item_store_links_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `item_store_links` ADD CONSTRAINT `item_store_links_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `items` ADD CONSTRAINT `items_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lookups` ADD CONSTRAINT `lookups_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lookups` ADD CONSTRAINT `lookups_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lookups` ADD CONSTRAINT `lookups_job_id_refresh_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `refresh_jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lookups` ADD CONSTRAINT `lookups_run_id_refresh_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `refresh_runs`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lookups` ADD CONSTRAINT `lookups_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_jobs` ADD CONSTRAINT `refresh_jobs_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_jobs` ADD CONSTRAINT `refresh_jobs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_runs` ADD CONSTRAINT `refresh_runs_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_runs` ADD CONSTRAINT `refresh_runs_job_id_refresh_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `refresh_jobs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `item_store_links_company_idx` ON `item_store_links` (`company_id`);--> statement-breakpoint
CREATE INDEX `items_company_idx` ON `items` (`company_id`,`name`);--> statement-breakpoint
CREATE INDEX `lookups_company_month_idx` ON `lookups` (`company_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `lookups_run_idx` ON `lookups` (`run_id`);--> statement-breakpoint
CREATE INDEX `refresh_jobs_company_idx` ON `refresh_jobs` (`company_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `refresh_runs_status_idx` ON `refresh_runs` (`status`);