ALTER TABLE `users` ADD `qa_premium` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `admin_thread_reads` (
	`thread_key` text PRIMARY KEY NOT NULL,
	`last_read_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
