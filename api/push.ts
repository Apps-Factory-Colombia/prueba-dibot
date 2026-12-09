import { createSign } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { pushTokens } from './db/schema'
import { db } from './db/client'

/**
 * Envío de notificaciones nativas con Firebase Cloud Messaging (API HTTP v1).
 * Requiere la cuenta de servicio de Firebase en FIREBASE_SERVICE_ACCOUNT_JSON
 * (JSON en una línea) o FIREBASE_SERVICE_ACCOUNT_BASE64. Sin ella, no se envía nada.
 */
type ServiceAccount = { project_id: string; client_email: string; private_key: string }
export type PushPayload = { title: string; body: string; data?: Record<string, string> }

let cachedToken: { value: string; expiresAt: number } | null = null

// El gateway de Dibot solo pasa variables conocidas al runtime. scripts/publish.ts
// inyecta la cuenta de servicio en el bundle privado del servidor con esta constante.
declare const __SUGAR_FIREBASE_SA_B64__: string | undefined
const bundledServiceAccount = typeof __SUGAR_FIREBASE_SA_B64__ === 'string' ? __SUGAR_FIREBASE_SA_B64__ : ''

function serviceAccount(): ServiceAccount | null {
  const base64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim() || bundledServiceAccount
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
    || (base64 ? Buffer.from(base64, 'base64').toString('utf8') : '')
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null
    return { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key.replace(/\\n/g, '\n') }
  } catch {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT_JSON no es un JSON válido.')
    return null
  }
}

export function pushConfigured(): boolean { return Boolean(serviceAccount()) }

function base64Url(value: string | Buffer) {
  return Buffer.from(value).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}

async function accessToken(account: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value
  const now = Math.floor(Date.now() / 1000)
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64Url(JSON.stringify({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  const assertion = `${header}.${claims}.${base64Url(signer.sign(account.private_key))}`
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(10_000),
  })
  const payload = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number }
  if (!response.ok || !payload.access_token) throw new Error(`Google OAuth respondió ${response.status}`)
  cachedToken = { value: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000 }
  return cachedToken.value
}

/** Envía la notificación a todos los dispositivos del usuario. Nunca lanza error. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  const account = serviceAccount()
  if (!account) return 0
  try {
    const tokens = await db.select().from(pushTokens).where(eq(pushTokens.userId, userId))
    if (!tokens.length) return 0
    const bearer = await accessToken(account)
    const invalid: string[] = []
    let sent = 0
    await Promise.all(tokens.map(async (row) => {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
        body: JSON.stringify({ message: {
          token: row.token,
          notification: { title: payload.title, body: payload.body },
          data: payload.data ?? {},
          android: { priority: 'HIGH', notification: { channel_id: 'sugar_default', sound: 'default' } },
          apns: { payload: { aps: { sound: 'default' } } },
        } }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null)
      if (response?.ok) { sent += 1; return }
      if (response && (response.status === 404 || response.status === 400)) {
        const detail = await response.text().catch(() => '')
        if (/UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/i.test(detail)) invalid.push(row.token)
      }
    }))
    if (invalid.length) await db.delete(pushTokens).where(inArray(pushTokens.token, invalid))
    return sent
  } catch (error) {
    console.error('[push] No se pudo enviar la notificación:', error instanceof Error ? error.message : String(error))
    return 0
  }
}
