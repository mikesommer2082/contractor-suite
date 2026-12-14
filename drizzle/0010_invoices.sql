CREATE TABLE `invoice_changes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`invoice_id` int NOT NULL,
	`position` int NOT NULL,
	`kind` enum('change_order','addition') NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text,
	`change_date` date,
	`approved_by` varchar(200),
	CONSTRAINT `invoice_changes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invoice_lines` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`invoice_id` int NOT NULL,
	`change_position` int,
	`position` int NOT NULL,
	`kind` enum('item','custom','section','assembly') NOT NULL,
	`item_id` int,
	`assembly_id` int,
	`description` varchar(300) NOT NULL,
	`unit` varchar(30),
	`qty_x1000` int NOT NULL DEFAULT 0,
	`material_cents` int NOT NULL DEFAULT 0,
	`cost_cents` int,
	`labor_cents` int NOT NULL DEFAULT 0,
	`labor_hours_x10000` int,
	CONSTRAINT `invoice_lines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`number` int NOT NULL,
	`customer_id` int,
	`estimate_id` int,
	`project_name` varchar(200),
	`project_address` varchar(300),
	`project_details` text,
	`invoice_date` date NOT NULL,
	`due_date` date,
	`status` enum('draft','sent','paid','void') NOT NULL DEFAULT 'draft',
	`tax_bp` int NOT NULL DEFAULT 0,
	`labor_rate_cents` int,
	`amount_paid_cents` int NOT NULL DEFAULT 0,
	`terms` text,
	`notes` varchar(2000),
	`public_token` varchar(64) NOT NULL,
	`sent_at` datetime,
	`paid_at` datetime,
	`created_by` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_company_number_uq` UNIQUE(`company_id`,`number`),
	CONSTRAINT `invoices_token_uq` UNIQUE(`public_token`)
);
--> statement-breakpoint
ALTER TABLE `company_settings` ADD `invoice_terms` varchar(2000);--> statement-breakpoint
ALTER TABLE `company_settings` ADD `invoice_due_days` int DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE `invoice_changes` ADD CONSTRAINT `invoice_changes_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_changes` ADD CONSTRAINT `invoice_changes_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_invoice_id_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoice_lines` ADD CONSTRAINT `invoice_lines_assembly_id_assemblies_id_fk` FOREIGN KEY (`assembly_id`) REFERENCES `assemblies`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_customer_id_customers_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_estimate_id_estimates_id_fk` FOREIGN KEY (`estimate_id`) REFERENCES `estimates`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `invoice_changes_invoice_idx` ON `invoice_changes` (`invoice_id`,`position`);--> statement-breakpoint
CREATE INDEX `invoice_lines_invoice_idx` ON `invoice_lines` (`invoice_id`,`change_position`,`position`);--> statement-breakpoint
CREATE INDEX `invoices_customer_idx` ON `invoices` (`customer_id`);