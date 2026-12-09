ALTER TABLE `users` ADD `weekly_access_test_until` integer;
--> statement-breakpoint
ALTER TABLE `users` ADD `weekly_access_live_until` integer;
--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `stripe_mode` text DEFAULT 'test' NOT NULL;
