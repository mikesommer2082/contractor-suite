CREATE TABLE `customers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`name` varchar(200) NOT NULL,
	`phone` varchar(40),
	`cell_phone` varchar(40),
	`email` varchar(254),
	`address` varchar(300),
	`notes` varchar(1000),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `customers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `estimate_lines` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`estimate_id` int NOT NULL,
	`position` int NOT NULL,
	`kind` enum('item','custom','section') NOT NULL,
	`item_id` int,
	`description` varchar(300) NOT NULL,
	`unit` varchar(30),
	`qty_x1000` int NOT NULL DEFAULT 0,
	`material_cents` int NOT NULL DEFAULT 0,
	`cost_cents` int,
	`labor_cents` int NOT NULL DEFAULT 0,
	`labor_hours_x100` int,
	CONSTRAINT `estimate_lines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `estimates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`number` int NOT NULL,
	`customer_id` int,
	`job_name` varchar(200),
	`job_address` varchar(300),
	`estimate_date` date NOT NULL,
	`status` enum('draft','sent','accepted','declined') NOT NULL DEFAULT 'draft',
	`tax_bp` int NOT NULL DEFAULT 0,
	`labor_rate_cents` int,
	`notes` varchar(2000),
	`created_by` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `estimates_id` PRIMARY KEY(`id`),
	CONSTRAINT `estimates_company_number_uq` UNIQUE(`company_id`,`number`)
);
--> statement-breakpoint
ALTER TABLE `company_settings` ADD `address` varchar(300);--> statement-breakpoint
ALTER TABLE `company_settings` ADD `phone` varchar(40);--> statement-breakpoint
ALTER TABLE `company_settings` ADD `email` varchar(254);--> statement-breakpoint
ALTER TABLE `company_settings` ADD `default_tax_bp` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `company_settings` ADD `default_labor_rate_cents` int;--> statement-breakpoint
ALTER TABLE `company_settings` ADD `estimate_terms` varchar(2000);--> statement-breakpoint
ALTER TABLE `customers` ADD CONSTRAINT `customers_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimate_lines` ADD CONSTRAINT `estimate_lines_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimate_lines` ADD CONSTRAINT `estimate_lines_estimate_id_estimates_id_fk` FOREIGN KEY (`estimate_id`) REFERENCES `estimates`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimate_lines` ADD CONSTRAINT `estimate_lines_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimates` ADD CONSTRAINT `estimates_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimates` ADD CONSTRAINT `estimates_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `estimates` ADD CONSTRAINT `estimates_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customers_company_name_idx` ON `customers` (`company_id`,`name`);--> statement-breakpoint
CREATE INDEX `estimate_lines_estimate_idx` ON `estimate_lines` (`estimate_id`,`position`);--> statement-breakpoint
CREATE INDEX `estimates_customer_idx` ON `estimates` (`customer_id`);