CREATE TABLE `admin_user_reads` (
	`user_id` text PRIMARY KEY NOT NULL,
	`last_read_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `photo_moderation_events` (
	`id` text PRIMARY KEY NOT NULL,
	`photo_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`provider` text NOT NULL,
	`reason` text,
	`payload` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `photo_moderation_events_photo_idx` ON `photo_moderation_events` (`photo_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `photo_moderation_events_user_idx` ON `photo_moderation_events` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_provider` text;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_reason` text;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_payload` text;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_checked_at` integer;--> statement-breakpoint
ALTER TABLE `user_photos` ADD `moderation_reviewed_at` integer;--> statement-breakpoint
UPDATE `user_photos` SET `moderation_status` = CASE WHEN `approved` = 1 THEN 'approved' ELSE 'pending' END;--> statement-breakpoint
CREATE INDEX `user_photos_moderation_idx` ON `user_photos` (`moderation_status`,`created_at`);
