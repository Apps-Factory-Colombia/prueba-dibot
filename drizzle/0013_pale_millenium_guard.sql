ALTER TABLE `registration_leads` ADD `password_hash` text;--> statement-breakpoint
ALTER TABLE `registration_leads` ADD `accepted_terms` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `registration_leads` ADD `draft_json` text;