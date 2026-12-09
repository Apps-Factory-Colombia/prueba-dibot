// Recarga el gateway de Dibot en Dokploy (application.reload) cuando las APIs de preview se cuelgan.
// Afecta a todas las apps unos segundos: úsalo solo con aprobación.
import { readFile } from 'node:fs/promises'

const env: Record<string, string> = {}
for (const raw of (await readFile(process.env.DIBOT_ENV_FILE || 'D:/Apps Factory/Dibot Agente/dibot/.env', 'utf8')).split(/\r?\n/)) {
  const index = raw.indexOf('=')
  if (index > 0 && !raw.trim().startsWith('#')) env[raw.slice(0, index).trim()] = raw.slice(index + 1).trim().replace(/^(["'])(.*)\1$/, '$2')
}
const response = await fetch(`${env.DOKPLOY_API_URL.replace(/\/+$/, '')}/application.reload`, {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/json', 'x-api-key': env.DOKPLOY_API_KEY },
  body: JSON.stringify({ applicationId: env.DIBOT_PREVIEW_DOKPLOY_APPLICATION_ID, appName: 'dibot-api-prod-uvxyvr' }),
})
console.log('application.reload', response.status, (await response.text()).slice(0, 200))
