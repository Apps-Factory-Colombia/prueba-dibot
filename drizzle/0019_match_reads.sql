CREATE TABLE IF NOT EXISTS `match_reads` (
	`match_id` text NOT NULL,
	`user_id` text NOT NULL,
	`last_read_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `match_reads_pair_unique` ON `match_reads` (`match_id`,`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `match_reads_user_idx` ON `match_reads` (`user_id`);
