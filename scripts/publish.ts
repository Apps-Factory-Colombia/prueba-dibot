// Publica dist/ en https://sugar-daddy.dibot.co como un nuevo preview run de Dibot.
// Empaqueta la API para el gateway, sube los archivos al bucket R2 de Dibot junto con
// el runtime privado del último run completado (misma Turso, sesión, admin y R2) y
// registra el run como completado. Para revertir basta marcar el run nuevo como failed.
// Nunca imprime secretos. Uso: bun run build && bun scripts/publish.ts [--test-mode] [--url https://sugar.dibot.co/] [--dry-run]
import { randomUUID } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { build } from 'esbuild'
import postgres from 'postgres'
import { parse as parseEnv } from 'dotenv'

const appId = 'sugar-daddy'
const testMode = process.argv.includes('--test-mode')
const urlArgIndex = process.argv.indexOf('--url')
const urlOption = urlArgIndex >= 0 ? process.argv[urlArgIndex + 1] : process.argv.find((arg) => arg.startsWith('--url='))?.slice('--url='.length)
const appUrl = new URL(urlOption || 'https://sugar-daddy.dibot.co/').toString()
if (!appUrl.startsWith('https://') || !new URL(appUrl).hostname.endsWith('.dibot.co') || new URL(appUrl).pathname !== '/') {
  throw new Error('El destino debe ser una URL HTTPS raíz de un subdominio dibot.co.')
}
const dryRun = process.argv.includes('--dry-run')
const dibotEnvFile = process.env.DIBOT_ENV_FILE || 'D:/Apps Factory/Dibot Agente/dibot/.env'

const dibot: Record<string, string> = {}
for (const raw of (await readFile(dibotEnvFile, 'utf8')).split(/\r?\n/)) {
  const line = raw.trim()
  const index = line.indexOf('=')
  if (!line || line.startsWith('#') || index < 0) continue
  dibot[line.slice(0, index).trim()] = line.slice(index + 1).trim().replace(/^(["'])(.*)\1$/, '$2')
}
if (!(await stat('dist/index.html').catch(() => null))?.isFile()) throw new Error('Falta dist/index.html. Ejecuta bun run build.')

// Firebase (push): el gateway no pasa variables personalizadas, así que la cuenta de servicio
// se inyecta en el bundle privado del servidor (no se sirve al público). Prioriza .env.live.
const firebaseEnv = { ...parseEnv(await readFile('.env', 'utf8').catch(() => '')), ...parseEnv(await readFile('.env.live', 'utf8').catch(() => '')) }
const firebaseServiceAccountB64 = firebaseEnv.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim() ?? ''
console.log(firebaseServiceAccountB64 ? 'Firebase: cuenta de servicio incluida en el servidor.' : 'Firebase: sin cuenta de servicio (push desactivado).')
// Denuncias de seguridad infantil: correo del responsable y proveedor de envío definidos en .env/.env.live de Sugar.
const agentMailKey = (firebaseEnv.AGENTMAIL_API_KEY ?? '').trim()
const agentMailInbox = (firebaseEnv.AGENTMAIL_INBOX_ID ?? '').trim()
const safetyContact = (firebaseEnv.SAFETY_CONTACT_EMAIL ?? '').trim()
// Correos transaccionales (bienvenida, pagos, match, mensajes y regalos) con Resend.
const resendKey = (firebaseEnv.RESEND_API_KEY ?? '').trim()
const resendFrom = (firebaseEnv.RESEND_FROM ?? '').trim()
console.log(resendKey ? `Resend: correos configurados${resendFrom ? '' : ' (falta RESEND_FROM: se usará onboarding@resend.dev, solo para pruebas)'}.` : 'Resend: falta RESEND_API_KEY en .env.live (no se enviarán correos).')
console.log(agentMailKey ? 'Seguridad infantil: avisos por correo configurados.' : 'Seguridad infantil: falta AGENTMAIL_API_KEY en .env.live (los avisos quedarán solo en el panel).')

// Todo va embebido: el gateway no resuelve paquetes npm desde el bundle (ResolveMessage:
// Cannot find package 'drizzle-orm', 2026-11-04). Turso usa el cliente HTTP, sin binarios
// nativos. Solo sharp queda fuera y se carga de forma diferida. Algunas dependencias
// embebidas necesitan require().
await build({
  entryPoints: ['api/index.ts'],
  outdir: 'dist/server/api',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  packages: 'bundle',
  external: ['sharp'],
  define: {
    __SUGAR_FIREBASE_SA_B64__: JSON.stringify(firebaseServiceAccountB64),
    __SUGAR_AGENTMAIL_KEY__: JSON.stringify(agentMailKey),
    __SUGAR_AGENTMAIL_INBOX__: JSON.stringify(agentMailInbox),
    __SUGAR_SAFETY_CONTACT__: JSON.stringify(safetyContact),
    __SUGAR_RESEND_KEY__: JSON.stringify(resendKey),
    __SUGAR_RESEND_FROM__: JSON.stringify(resendFrom),
  },
  plugins: [{
    name: 'libsql-http',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@libsql\/client$/ }, (args) => pluginBuild.resolve('@libsql/client/http', { kind: args.kind, resolveDir: args.resolveDir }))
    },
  }],
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  minify: true,
  sourcemap: false,
  logLevel: 'warning',
})

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
}

async function filesIn(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? filesIn(path) : Promise.resolve(entry.isFile() ? [path] : [])
  }))
  return nested.flat()
}

const runId = randomUUID()
const prefix = `previews/${runId}`
const assets = (await filesIn('dist')).map((file) => relative('dist', file).replaceAll('\\', '/'))
  .filter((file) => file !== 'esbuild-metafile.json' && !file.endsWith('.map') && file !== 'test-crop.png')
console.log(`Archivos a subir: ${assets.length} -> ${prefix}`)
if (dryRun) {
  assets.forEach((asset) => console.log(`  ${asset}`))
  process.exit(0)
}

const bucket = dibot.R2_BUCKET || 'dibot'
const s3 = new S3Client({
  endpoint: dibot.ENDPOINT_S3,
  region: 'auto',
  forcePathStyle: true,
  credentials: { accessKeyId: dibot.R2_ACCESS_KEY_ID, secretAccessKey: dibot.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
})

const sql = postgres(dibot.LINK_BD_DIBOT, { max: 1 })
try {
  const [link] = await sql`SELECT app_id, app_name, source_user_id, repository_url FROM dibot_app_links WHERE app_id = ${appId}`
  if (!link) throw new Error(`No existe la app ${appId} en Dibot.`)
  const [previous] = await sql`SELECT id FROM dibot_preview_runs WHERE app_id = ${appId} AND status = 'completed' ORDER BY created_at DESC LIMIT 1`
  if (!previous) throw new Error('No hay un run completado del que copiar el runtime.')
  const runtime = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `previews/${previous.id}/__preview-runtime.json` }))
  // Stripe: keep a key only when its prefix matches the selected mode. Prefer
  // the app .env when it contains a key for that mode; never print credentials.
  let liveEnvText = ''
  if (!testMode) {
    try {
      liveEnvText = await readFile('.env.live', 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  const siteEnv = {
    ...parseEnv(await readFile('.env', 'utf8')),
    // Optional production-only settings override local/test values for Sugar.
    ...(testMode ? {} : parseEnv(liveEnvText)),
  }
  const runtimeJson = JSON.parse(await runtime.Body!.transformToString()) as Record<string, unknown>
  const previousBaseUrl = String(runtimeJson.appBaseUrl ?? '')
  if (previousBaseUrl && !new URL(previousBaseUrl).hostname.endsWith('.dibot.co')) throw new Error('El runtime previo no usa un host Dibot válido.')
  runtimeJson.appBaseUrl = appUrl
  const adminEmail = siteEnv.ADMIN_EMAIL?.trim().toLowerCase()
  const adminPasswordHash = siteEnv.ADMIN_PASSWORD_HASH?.trim()
  if (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) throw new Error('ADMIN_EMAIL debe ser un correo válido.')
  if (Boolean(adminEmail) !== Boolean(adminPasswordHash)) throw new Error('Configura ADMIN_EMAIL y ADMIN_PASSWORD_HASH juntos en .env.')
  if (adminEmail && adminPasswordHash) {
    runtimeJson.adminEmail = adminEmail
    runtimeJson.adminPasswordHash = adminPasswordHash
    delete runtimeJson.adminPassword
  }
  const currentSecret = typeof runtimeJson.stripeSecretKey === 'string' ? runtimeJson.stripeSecretKey : ''
  const currentWebhook = typeof runtimeJson.stripeWebhookSecret === 'string' ? runtimeJson.stripeWebhookSecret : ''
  const keyMode = (value: string) => value.startsWith('sk_live_') ? 'live' : value.startsWith('sk_test_') ? 'test' : null
  const sourceSecret = siteEnv.STRIPE_SECRET_KEY ?? ''
  const sourceMode = keyMode(sourceSecret)
  const currentMode = keyMode(currentSecret)
  const configuredMode = (siteEnv.STRIPE_MODE ?? String(runtimeJson.stripeMode ?? '')).trim().toLowerCase()
  if (configuredMode && !['test', 'live'].includes(configuredMode)) throw new Error('STRIPE_MODE debe ser test o live.')
  const mode = configuredMode || (sourceMode === 'live' || currentMode === 'live' ? 'live' : 'test')
  const secret = sourceMode === mode ? sourceSecret : currentMode === mode ? currentSecret : ''
  if (!secret) throw new Error(`No hay una clave Stripe ${mode} disponible en el runtime o en .env.`)
  const sourceWebhook = siteEnv.STRIPE_WEBHOOK_SECRET ?? ''
  const useSourceKey = sourceMode === mode
  const webhook = useSourceKey ? sourceWebhook : currentWebhook
  if (!webhook.startsWith('whsec_')) throw new Error(`No hay un webhook secret de Stripe ${mode} disponible en el runtime o en .env.`)
  runtimeJson.stripeSecretKey = secret
  runtimeJson.stripeWebhookSecret = webhook
  runtimeJson.stripeMode = mode
  const runtimeBody = JSON.stringify(runtimeJson)

  let cursor = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (cursor < assets.length) {
      const asset = assets[cursor++]
      await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: `${prefix}/${asset}`,
        Body: await readFile(join('dist', asset)),
        ContentType: contentTypes[extname(asset).toLowerCase()] ?? 'application/octet-stream',
        CacheControl: asset === 'index.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      }))
    }
  }))
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${prefix}/__preview-runtime.json`, Body: runtimeBody, ContentType: 'application/json; charset=utf-8', CacheControl: 'no-store' }))
  console.log(`Subidos ${assets.length} archivos + runtime privado (copiado del run ${previous.id}).`)

  const now = new Date()
  await sql.begin(async (tx) => {
    await tx`INSERT INTO dibot_preview_runs
      (id, user_id, app_id, app_name, mode, user_prompt, status, current_step, repository_url, repository_private, preview_url, created_at, updated_at, completed_at)
      VALUES (${runId}, ${link.source_user_id}, ${appId}, ${link.app_name}, 'update',
        ${`Sugar: build ${testMode ? 'test' : 'live'} en ${appUrl} (Turso, regalos y pagos Stripe).`}, 'completed', ${`Publicado en R2 (${assets.length} archivos + API)`},
        ${link.repository_url}, false, ${appUrl}, ${now}, ${now}, ${now})`
    const [updatedLink] = await tx`UPDATE dibot_app_links SET deployment_url = ${appUrl} WHERE app_id = ${appId} RETURNING app_id`
    if (!updatedLink) throw new Error(`No se pudo enlazar ${appUrl} con ${appId}.`)
  })
  console.log(`Run ${runId} registrado como completado. Abre ${appUrl}`)
} finally {
  await sql.end()
}
