CREATE TABLE `gift_catalog` (`id` text PRIMARY KEY NOT NULL, `category` text NOT NULL, `label` text NOT NULL, `description` text DEFAULT '' NOT NULL, `position` integer DEFAULT 0 NOT NULL, `active` integer DEFAULT 1 NOT NULL);
--> statement-breakpoint
ALTER TABLE `messages` ADD `kind` text DEFAULT 'text' NOT NULL;
--> statement-breakpoint
ALTER TABLE `messages` ADD `gift_id` text;
--> statement-breakpoint
CREATE INDEX `messages_gift_idx` ON `messages` (`kind`,`sender_id`);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('viajes-paseo', 'Viajes', 'Paseo por la ciudad', 'Un recorrido juntos para conocerse', 1, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('viajes-escapada', 'Viajes', 'Escapada de un día', 'Un plan de día completo fuera de la rutina', 2, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('viajes-atardecer', 'Viajes', 'Atardecer en el mirador', 'Ver el atardecer en un lugar especial', 3, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('ropa-bufanda', 'Ropa', 'Bufanda', 'Un detalle cálido para los días frescos', 11, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('ropa-gorra', 'Ropa', 'Gorra', 'Un toque casual para tu estilo', 12, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('ropa-playera', 'Ropa', 'Playera favorita', 'Una prenda cómoda para el día a día', 13, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('joyas-pulsera', 'Joyas', 'Pulsera', 'Un detalle sencillo para llevar contigo', 21, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('joyas-aretes', 'Joyas', 'Aretes sencillos', 'Un accesorio delicado', 22, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('joyas-dije', 'Joyas', 'Llavero con dije', 'Un recuerdo pequeño de su conversación', 23, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('bolsas-mano', 'Bolsas', 'Bolso de mano', 'Un bolso práctico para salir', 31, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('bolsas-tote', 'Bolsas', 'Tote bag', 'Una bolsa amplia para todo', 32, 1);
--> statement-breakpoint
INSERT INTO `gift_catalog` (`id`, `category`, `label`, `description`, `position`, `active`) VALUES ('bolsas-cartera', 'Bolsas', 'Cartera pequeña', 'Un accesorio compacto', 33, 1);
