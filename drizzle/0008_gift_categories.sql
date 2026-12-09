CREATE TABLE `gift_categories` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `icon` text DEFAULT 'gift' NOT NULL, `tone` text DEFAULT 'sky' NOT NULL, `position` integer DEFAULT 0 NOT NULL, `active` integer DEFAULT 1 NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX `gift_categories_name_unique` ON `gift_categories` (`name`);
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('viajes', 'Viajes', 'plane', 'sky', 1, 1);
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('ropa', 'Ropa', 'shirt', 'rose', 2, 1);
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('joyas', 'Joyas', 'gem', 'lilac', 3, 1);
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('bolsas', 'Bolsas', 'bag', 'gold', 4, 1);
--> statement-breakpoint
ALTER TABLE `gift_catalog` ADD `category_id` text;
--> statement-breakpoint
UPDATE `gift_catalog` SET `category_id` = lower(`category`) WHERE `category_id` IS NULL;
