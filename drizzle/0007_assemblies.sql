CREATE TABLE `assemblies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`name` varchar(200) NOT NULL,
	`unit` varchar(30) NOT NULL DEFAULT 'ea',
	`labor_cents` int NOT NULL DEFAULT 0,
	`labor_hours_x100` int,
	`notes` varchar(1000),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `assemblies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `assembly_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`company_id` int NOT NULL,
	`assembly_id` int NOT NULL,
	`item_id` int NOT NULL,
	`position` int NOT NULL,
	`qty_x1000` int NOT NULL,
	CONSTRAINT `assembly_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `estimate_lines` MODIFY COLUMN `kind` enum('item','custom','section','assembly') NOT NULL;--> statement-breakpoint
ALTER TABLE `estimate_lines` ADD `assembly_id` int;--> statement-breakpoint
ALTER TABLE `assemblies` ADD CONSTRAINT `assemblies_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assembly_items` ADD CONSTRAINT `assembly_items_company_id_companies_id_fk` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assembly_items` ADD CONSTRAINT `assembly_items_assembly_id_assemblies_id_fk` FOREIGN KEY (`assembly_id`) REFERENCES `assemblies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `assembly_items` ADD CONSTRAINT `assembly_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `assemblies_company_idx` ON `assemblies` (`company_id`,`name`);--> statement-breakpoint
CREATE INDEX `assembly_items_assembly_idx` ON `assembly_items` (`assembly_id`,`position`);--> statement-breakpoint
ALTER TABLE `estimate_lines` ADD CONSTRAINT `estimate_lines_assembly_id_assemblies_id_fk` FOREIGN KEY (`assembly_id`) REFERENCES `assemblies`(`id`) ON DELETE set null ON UPDATE no action;