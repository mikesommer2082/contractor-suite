ALTER TABLE `categories` ADD `parent_id` int;--> statement-breakpoint
ALTER TABLE `categories` ADD `inherit_markup` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD `position` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_company_parent_name_uq` UNIQUE(`company_id`,`parent_id`,`name`);--> statement-breakpoint
ALTER TABLE `categories` DROP INDEX `categories_company_name_uq`;
