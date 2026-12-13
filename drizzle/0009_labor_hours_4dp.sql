-- Labor hours move from hundredths to ten-thousandths of an hour (4 decimal places).
ALTER TABLE `items` CHANGE `labor_hours_x100` `labor_hours_x10000` int;--> statement-breakpoint
UPDATE `items` SET `labor_hours_x10000` = `labor_hours_x10000` * 100 WHERE `labor_hours_x10000` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `assemblies` CHANGE `labor_hours_x100` `labor_hours_x10000` int;--> statement-breakpoint
UPDATE `assemblies` SET `labor_hours_x10000` = `labor_hours_x10000` * 100 WHERE `labor_hours_x10000` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `estimate_lines` CHANGE `labor_hours_x100` `labor_hours_x10000` int;--> statement-breakpoint
UPDATE `estimate_lines` SET `labor_hours_x10000` = `labor_hours_x10000` * 100 WHERE `labor_hours_x10000` IS NOT NULL;
