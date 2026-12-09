/**
 * Sentencias idempotentes de la migración 0017 (denuncias de seguridad).
 * Se ejecutan al arrancar la API para que producción no dependa de `db:push`.
 */
export const safetySchemaStatements = [
  "CREATE TABLE IF NOT EXISTS `safety_reports` (`id` text PRIMARY KEY NOT NULL, `reporter_id` text NOT NULL, `target_user_id` text, `match_id` text, `message_id` text, `context` text DEFAULT 'general' NOT NULL, `reason` text NOT NULL, `description` text, `evidence` text, `is_child_safety` integer DEFAULT false NOT NULL, `priority` text DEFAULT 'normal' NOT NULL, `status` text DEFAULT 'open' NOT NULL, `resolution` text, `action_taken` text, `notification_status` text, `notified_at` integer, `reviewed_at` integer, `resolved_at` integer, `is_test` integer DEFAULT false NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL)",
  'CREATE INDEX IF NOT EXISTS `safety_reports_status_idx` ON `safety_reports` (`status`,`created_at`)',
  'CREATE INDEX IF NOT EXISTS `safety_reports_reporter_idx` ON `safety_reports` (`reporter_id`,`created_at`)',
  'CREATE INDEX IF NOT EXISTS `safety_reports_target_idx` ON `safety_reports` (`target_user_id`)',
  'CREATE TABLE IF NOT EXISTS `safety_report_events` (`id` text PRIMARY KEY NOT NULL, `report_id` text NOT NULL, `actor` text NOT NULL, `action` text NOT NULL, `note` text, `created_at` integer NOT NULL)',
  'CREATE INDEX IF NOT EXISTS `safety_report_events_report_idx` ON `safety_report_events` (`report_id`,`created_at`)',
  "INSERT OR IGNORE INTO `safety_reports` (`id`, `reporter_id`, `target_user_id`, `context`, `reason`, `description`, `is_child_safety`, `priority`, `status`, `resolved_at`, `created_at`, `updated_at`) SELECT `id`, `reporter_id`, `target_user_id`, 'profile', `reason`, `detail`, CASE WHEN `reason` = 'underage' THEN 1 ELSE 0 END, CASE WHEN `reason` = 'underage' THEN 'urgent' ELSE 'normal' END, `status`, CASE WHEN `status` = 'resolved' THEN `created_at` ELSE NULL END, `created_at`, `created_at` FROM `reports`",
]
