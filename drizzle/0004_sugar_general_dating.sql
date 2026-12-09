UPDATE `users` SET `role` = 'man' WHERE `role` = 'sugar-daddy';--> statement-breakpoint
UPDATE `users` SET `role` = 'woman' WHERE `role` = 'sugar-baby';--> statement-breakpoint
UPDATE `users` SET `profile_identity` = 'man' WHERE `profile_identity` IS NULL AND `role` = 'man';--> statement-breakpoint
UPDATE `users` SET `profile_identity` = 'woman' WHERE `profile_identity` IS NULL AND `role` = 'woman';--> statement-breakpoint
UPDATE `users` SET `status` = 'active' WHERE `status` = 'pending_payment';--> statement-breakpoint
UPDATE `users` SET `occupation` = NULL, `salary` = NULL, `economic_activity` = NULL;--> statement-breakpoint
UPDATE `app_meta` SET `app_name` = 'Sugar' WHERE `id` = 'app';--> statement-breakpoint
ALTER TABLE `users` ADD `terms_accepted_at` integer;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `occupation`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `salary`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `economic_activity`;--> statement-breakpoint
DROP TABLE `registration_leads`;
