// Entorno local de QA: API con SQLite temporal, almacenamiento local y claves de PRUEBA de Stripe.
// No toca Turso ni R2 de producción. Uso: preview_start "sugar-qa-api".
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'dotenv'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, '.dibot-runtime', 'qa-local')
mkdirSync(join(dir, 'storage'), { recursive: true })
const siteEnv = parse(readFileSync(join(root, '.env'), 'utf8'))
if (!String(siteEnv.STRIPE_SECRET_KEY ?? '').startsWith('sk_test_')) throw new Error('La clave de .env no es de prueba')
Object.assign(process.env, {
  DIBOT_LOCAL_DEMO: '1',
  NODE_ENV: 'development',
  PORT: '3001',
  TURSO_DATABASE_URL: pathToFileURL(join(dir, 'qa.db')).href,
  TURSO_AUTH_TOKEN: 'local',
  STORAGE_PROVIDER: 'local',
  STORAGE_LOCAL_DIR: join(dir, 'storage'),
  APP_BASE_URL: 'http://localhost:5262',
  AUTH_SESSION_SECRET: 'qa-local-secret-2026',
  ADMIN_EMAIL: 'admin@qa.local',
  ADMIN_PASSWORD: 'AdminQa2026!',
  STRIPE_MODE: 'test',
  STRIPE_SECRET_KEY: siteEnv.STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET: siteEnv.STRIPE_WEBHOOK_SECRET,
})
const client = createClient({ url: process.env.TURSO_DATABASE_URL!, authToken: 'local' })
await migrate(drizzle({ client }), { migrationsFolder: join(root, 'drizzle') })
console.log('[qa-local] migraciones aplicadas en SQLite local')
await import(pathToFileURL(join(root, 'api', 'index.ts')).href)
