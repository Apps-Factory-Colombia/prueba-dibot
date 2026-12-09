ALTER TABLE `users` ADD `occupation` text;--> statement-breakpoint
ALTER TABLE `users` ADD `salary` text;--> statement-breakpoint
ALTER TABLE `users` ADD `economic_activity` text;--> statement-breakpoint
CREATE TABLE `registration_leads` (`email_hash` text PRIMARY KEY NOT NULL, `started_at` integer NOT NULL, `last_seen_at` integer NOT NULL);
