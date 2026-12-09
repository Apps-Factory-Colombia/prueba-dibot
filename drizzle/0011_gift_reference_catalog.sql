UPDATE `gift_catalog` SET `active` = 0;
--> statement-breakpoint
UPDATE `gift_categories` SET `name` = 'Ropa', `icon` = 'shirt', `tone` = 'rose', `position` = 1, `active` = 1 WHERE `id` = 'ropa';
--> statement-breakpoint
UPDATE `gift_categories` SET `active` = 0 WHERE `id` = 'bolsas';
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('zapatos', 'Zapatos', 'footprints', 'gold', 2, 1);
--> statement-breakpoint
UPDATE `gift_categories` SET `name` = 'Joyas', `icon` = 'gem', `tone` = 'lilac', `position` = 3, `active` = 1 WHERE `id` = 'joyas';
--> statement-breakpoint
UPDATE `gift_categories` SET `name` = 'Viajes nacionales', `icon` = 'plane', `tone` = 'sky', `position` = 4, `active` = 1 WHERE `id` = 'viajes';
--> statement-breakpoint
INSERT INTO `gift_categories` (`id`, `name`, `icon`, `tone`, `position`, `active`) VALUES ('viajes-internacionales', 'Viajes internacionales', 'plane', 'mint', 5, 1);
--> statement-breakpoint
UPDATE `gift_catalog` SET `category` = 'Ropa', `label` = 'Ropa', `description` = 'Valor de referencia: $500 MXN. No se cobra.', `position` = 1, `active` = 1 WHERE `id` = 'ropa-bufanda';
--> statement-breakpoint
UPDATE `gift_catalog` SET `active` = 0 WHERE `category_id` = 'bolsas';
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `category_id`, `label`, `description`, `position`, `active`) VALUES ('zapatos-referencia', 'Zapatos', 'zapatos', 'Zapatos', 'Valor de referencia: $1,000 MXN. No se cobra.', 1, 1);
--> statement-breakpoint
UPDATE `gift_catalog` SET `category` = 'Joyas', `label` = 'Joyas', `description` = 'Valor de referencia: $5,000 MXN. No se cobra.', `position` = 1, `active` = 1 WHERE `id` = 'joyas-pulsera';
--> statement-breakpoint
UPDATE `gift_catalog` SET `category` = 'Viajes nacionales', `category_id` = 'viajes', `label` = 'Viaje nacional', `description` = 'Valor de referencia: $20,000 MXN. No se cobra.', `position` = 1, `active` = 1 WHERE `id` = 'viajes-paseo';
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `category_id`, `label`, `description`, `position`, `active`) VALUES ('viaje-internacional-referencia', 'Viajes internacionales', 'viajes-internacionales', 'Viaje internacional', 'Valor de referencia: $50,000 MXN. No se cobra.', 1, 1);
