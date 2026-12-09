CREATE TABLE `blocks` (`id` text PRIMARY KEY NOT NULL, `blocker_id` text NOT NULL, `blocked_id` text NOT NULL, `created_at` integer NOT NULL);--> statement-breakpoint
CREATE UNIQUE INDEX `blocks_pair_unique` ON `blocks` (`blocker_id`,`blocked_id`);--> statement-breakpoint
CREATE INDEX `blocks_blocked_idx` ON `blocks` (`blocked_id`);--> statement-breakpoint
CREATE TABLE `reports` (`id` text PRIMARY KEY NOT NULL, `reporter_id` text NOT NULL, `target_user_id` text NOT NULL, `reason` text NOT NULL, `detail` text, `status` text DEFAULT 'open' NOT NULL, `created_at` integer NOT NULL);--> statement-breakpoint
CREATE INDEX `reports_status_idx` ON `reports` (`status`,`created_at`);--> statement-breakpoint
ALTER TABLE `users` ADD `notifications_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `approved` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `user_photos` SET `approved` = 1;
