import { tursoClient } from './client'
import { safetySchemaStatements } from './safety-schema'

/**
 * Aplica de forma idempotente los cambios de las migraciones 0016, 0017 y 0018 al arrancar.
 * Así el despliegue no depende de que alguien corra db:push antes de abrir la app.
 * No borra ni reescribe datos existentes.
 */
async function columnNames(table: string): Promise<Set<string>> {
  const info = await tursoClient.execute(`pragma table_info("${table}")`)
  return new Set(info.rows.map((row) => String(row.name)))
}

async function applyRuntimeSchema() {
  const matchColumns = await columnNames('matches')
  if (!matchColumns.has('status')) await tursoClient.execute("ALTER TABLE `matches` ADD `status` text DEFAULT 'mutual' NOT NULL")
  if (!matchColumns.has('requested_by')) await tursoClient.execute('ALTER TABLE `matches` ADD `requested_by` text')
  if (!matchColumns.has('responded_at')) await tursoClient.execute('ALTER TABLE `matches` ADD `responded_at` integer')
  await tursoClient.execute('CREATE TABLE IF NOT EXISTS `user_notifications` (`id` text PRIMARY KEY NOT NULL, `user_id` text NOT NULL, `kind` text NOT NULL, `actor_id` text, `match_id` text, `title` text NOT NULL, `body` text NOT NULL, `read_at` integer, `created_at` integer NOT NULL)')
  await tursoClient.execute('CREATE INDEX IF NOT EXISTS `user_notifications_user_idx` ON `user_notifications` (`user_id`,`created_at`)')
  await tursoClient.execute('CREATE TABLE IF NOT EXISTS `push_tokens` (`id` text PRIMARY KEY NOT NULL, `user_id` text NOT NULL, `token` text NOT NULL, `platform` text NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL)')
  await tursoClient.execute('CREATE UNIQUE INDEX IF NOT EXISTS `push_tokens_token_unique` ON `push_tokens` (`token`)')
  await tursoClient.execute('CREATE INDEX IF NOT EXISTS `push_tokens_user_idx` ON `push_tokens` (`user_id`)')
  // 0017: denuncias de seguridad. Se crean si faltan y se copian los reportes antiguos (sin borrar nada).
  // 0018: premium de prueba para cuentas QA y lecturas del administrador por hilo.
  const userColumns = await columnNames('users')
  if (!userColumns.has('qa_premium')) await tursoClient.execute('ALTER TABLE `users` ADD `qa_premium` integer DEFAULT false NOT NULL')
  await tursoClient.execute('CREATE TABLE IF NOT EXISTS `admin_thread_reads` (`thread_key` text PRIMARY KEY NOT NULL, `last_read_at` integer NOT NULL, `updated_at` integer NOT NULL)')
  // 0019: lecturas por chat para contar mensajes no leídos de cada conversación.
  await tursoClient.execute('CREATE TABLE IF NOT EXISTS `match_reads` (`match_id` text NOT NULL, `user_id` text NOT NULL, `last_read_at` integer NOT NULL)')
  await tursoClient.execute('CREATE UNIQUE INDEX IF NOT EXISTS `match_reads_pair_unique` ON `match_reads` (`match_id`,`user_id`)')
  await tursoClient.execute('CREATE INDEX IF NOT EXISTS `match_reads_user_idx` ON `match_reads` (`user_id`)')
  for (const statement of safetySchemaStatements) await tursoClient.execute(statement)
  // Los perfiles demo sembrados son de prueba: no deben contarse como usuarios reales en el admin.
  await tursoClient.execute("UPDATE `users` SET `is_test_account` = 1 WHERE `email` LIKE '%.demo@example.com' AND `is_test_account` = 0")
}

let pending: Promise<void> | null = null

export function ensureRuntimeSchema(): Promise<void> {
  pending ??= applyRuntimeSchema().catch((error) => {
    console.error('[db] No se pudo aplicar el esquema en tiempo de ejecución:', error instanceof Error ? error.message : String(error))
    pending = null
  })
  return pending
}
