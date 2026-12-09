// Carga dist/server/api/index.js como lo hace el gateway de Dibot, con el runtime privado
// del último run publicado, y recorre login QA, sesión, descubrir, matches y chat.
// Uso: bun scripts/publish.ts --dry-run && node scripts/gateway-check.mjs
import { readFile } from 'node:fs/promises'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import postgres from 'postgres'

const dibot = {}
for (const raw of (await readFile(process.env.DIBOT_ENV_FILE || 'D:/Apps Factory/Dibot Agente/dibot/.env', 'utf8')).split(/\r?\n/)) {
  const index = raw.indexOf('=')
  if (index > 0 && !raw.trim().startsWith('#')) dibot[raw.slice(0, index).trim()] = raw.slice(index + 1).trim().replace(/^(["'])(.*)\1$/, '$2')
}
const sql = postgres(dibot.LINK_BD_DIBOT, { max: 1 })
const [run] = await sql`SELECT id FROM dibot_preview_runs WHERE app_id = 'sugar-daddy' AND status = 'completed' ORDER BY created_at DESC LIMIT 1`
await sql.end()
const s3 = new S3Client({ endpoint: dibot.ENDPOINT_S3, region: 'auto', forcePathStyle: true, credentials: { accessKeyId: dibot.R2_ACCESS_KEY_ID, secretAccessKey: dibot.R2_SECRET_ACCESS_KEY } })
const runtime = JSON.parse(await (await s3.send(new GetObjectCommand({ Bucket: dibot.R2_BUCKET || 'dibot', Key: `previews/${run.id}/__preview-runtime.json` }))).Body.transformToString())

Object.assign(process.env, {
  DIBOT_PREVIEW_BUNDLE: '1', DIBOT_PREVIEW_HANDLER_KEY: 'check', NODE_ENV: 'production',
  APP_BASE_URL: runtime.appBaseUrl, TURSO_DATABASE_URL: runtime.tursoDatabaseUrl, TURSO_AUTH_TOKEN: runtime.tursoAuthToken,
  AUTH_SESSION_SECRET: runtime.authSessionSecret, ADMIN_EMAIL: runtime.adminEmail, ADMIN_PASSWORD_HASH: runtime.adminPasswordHash,
  STORAGE_PROVIDER: runtime.storageProvider, STORAGE_ENDPOINT: runtime.storageEndpoint, ENDPOINT_S3: runtime.storageEndpoint,
  STORAGE_BUCKET: runtime.storageBucket, R2_BUCKET: runtime.storageBucket, R2_ACCESS_KEY_ID: runtime.storageAccessKeyId,
  R2_SECRET_ACCESS_KEY: runtime.storageSecretAccessKey, DIBOT_APP_NAME: runtime.appName,
})
await import('../dist/server/api/index.js')
const handler = globalThis.__dibotPreviewApiHandlers.get('check')
const base = 'https://sugar-daddy.dibot.co'
let cookie = ''
async function call(method, path, body) {
  const headers = { cookie }
  if (body) headers['content-type'] = 'application/json'
  const res = await handler(new Request(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }))
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  const text = await res.text()
  let data
  try { data = JSON.parse(text).data } catch { data = undefined }
  console.log(method, path, res.status, text.slice(0, 110).replace(/https:\/\/[^"]+/g, '<url>'))
  return data
}
await call('GET', '/api/health')
await call('POST', '/api/auth/login', { email: 'qa@sugar.com', password: 'mala-clave' })
await call('POST', '/api/auth/login', { email: 'qa@sugar.com', password: 'qa123456' })
await call('GET', '/api/auth/me')
await call('GET', '/api/discover')
const matches = await call('GET', '/api/matches')
const first = Array.isArray(matches) ? matches[0] : matches?.matches?.[0]
if (first?.id) await call('GET', `/api/matches/${first.id}/messages`)
await call('POST', '/api/auth/logout')
cookie = ''
await call('GET', '/api/auth/me')
process.exit(0)
