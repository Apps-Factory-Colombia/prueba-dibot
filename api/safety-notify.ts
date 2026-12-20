/**
 * Avisos al responsable de seguridad cuando llega una denuncia de seguridad infantil.
 * Envía correo por AgentMail (API HTTP) y, como alternativa, por EMAIL_API_URL.
 * El gateway de Dibot no pasa variables personalizadas, así que scripts/publish.ts
 * inyecta la configuración en el bundle privado del servidor con estas constantes.
 * Nunca registra claves ni el contenido completo de la denuncia en los logs.
 */
import { emailConfigured, sendEmail } from './email'

declare const __SUGAR_AGENTMAIL_KEY__: string | undefined
declare const __SUGAR_AGENTMAIL_INBOX__: string | undefined
declare const __SUGAR_SAFETY_CONTACT__: string | undefined

const bundledAgentMailKey = typeof __SUGAR_AGENTMAIL_KEY__ === 'string' ? __SUGAR_AGENTMAIL_KEY__ : ''
const bundledAgentMailInbox = typeof __SUGAR_AGENTMAIL_INBOX__ === 'string' ? __SUGAR_AGENTMAIL_INBOX__ : ''
const bundledSafetyContact = typeof __SUGAR_SAFETY_CONTACT__ === 'string' ? __SUGAR_SAFETY_CONTACT__ : ''

/** Correo del responsable de seguridad infantil (también publicado en /child-safety). */
export const defaultSafetyContactEmail = 'appsfactorycolombia@gmail.com'

export function safetyContactEmails(): string[] {
  const raw = process.env.SAFETY_CONTACT_EMAIL?.trim() || bundledSafetyContact.trim() || defaultSafetyContactEmail
  return raw.split(/[,;\s]+/).map((value) => value.trim().toLowerCase()).filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)).slice(0, 5)
}

function agentMailConfig() {
  const apiKey = process.env.AGENTMAIL_API_KEY?.trim() || bundledAgentMailKey.trim()
  const inbox = process.env.AGENTMAIL_INBOX_ID?.trim() || bundledAgentMailInbox.trim() || 'dibot@agentmail.to'
  return apiKey ? { apiKey, inbox } : null
}

export function safetyNotificationsConfigured(): boolean {
  return Boolean(emailConfigured() || agentMailConfig() || (process.env.EMAIL_API_URL?.trim() && process.env.EMAIL_API_KEY?.trim()))
}

export type SafetyNotificationResult = 'sent' | 'failed' | 'not_configured'

async function sendWithAgentMail(to: string[], subject: string, text: string): Promise<boolean | null> {
  const config = agentMailConfig()
  if (!config) return null
  const response = await fetch(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(config.inbox)}/messages/send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ to, subject, text }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) console.error('[safety] AgentMail respondió', response.status)
  return response.ok
}

async function sendWithEmailApi(to: string[], subject: string, text: string): Promise<boolean | null> {
  const endpoint = process.env.EMAIL_API_URL?.trim()
  const apiKey = process.env.EMAIL_API_KEY?.trim()
  if (!endpoint || !apiKey) return null
  const results = await Promise.all(to.map(async (recipient) => {
    const response = await fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ to: recipient, subject, text }), signal: AbortSignal.timeout(15_000) })
    return response.ok
  }))
  return results.every(Boolean)
}

export async function sendSafetyEmail(subject: string, text: string): Promise<SafetyNotificationResult> {
  const to = safetyContactEmails()
  if (!to.length) return 'not_configured'
  try {
    if (emailConfigured()) {
      const results = await Promise.all(to.map((recipient) => sendEmail(recipient, { subject, heading: subject, paragraphs: text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean) })))
      if (results.every((result) => result === 'sent')) return 'sent'
    }
    const agentMail = await sendWithAgentMail(to, subject, text)
    if (agentMail === true) return 'sent'
    const fallback = await sendWithEmailApi(to, subject, text)
    if (fallback === true) return 'sent'
    return agentMail === null && fallback === null ? 'not_configured' : 'failed'
  } catch (error) {
    console.error('[safety] No se pudo enviar el aviso:', error instanceof Error ? error.name : 'error')
    return 'failed'
  }
}
