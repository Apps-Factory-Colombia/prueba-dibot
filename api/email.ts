import { and, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { db } from './db/client.js'
import { notificationLogs } from './db/schema.js'

/**
 * Correos transaccionales de Sugar con Resend (https://resend.com).
 * Configuración en .env.live: RESEND_API_KEY y RESEND_FROM ("Sugar <avisos@tu-dominio>").
 * El gateway de Dibot no pasa variables personalizadas, así que scripts/publish.ts las inyecta
 * en el bundle privado del servidor con estas constantes. Nunca se registran claves.
 * Si no hay clave, no se envía nada y el intento queda en notification_logs como not_configured.
 */
declare const __SUGAR_RESEND_KEY__: string | undefined
declare const __SUGAR_RESEND_FROM__: string | undefined
const bundledKey = typeof __SUGAR_RESEND_KEY__ === 'string' ? __SUGAR_RESEND_KEY__ : ''
const bundledFrom = typeof __SUGAR_RESEND_FROM__ === 'string' ? __SUGAR_RESEND_FROM__ : ''

const appUrl = 'https://sugar-daddy.dibot.co'

/**
 * PENDIENTE (2026-12-20): los correos están desactivados hasta verificar un dominio en Resend
 * (resend.dev solo entrega a la cuenta dueña). Para activarlos: verificar el dominio, poner
 * RESEND_API_KEY y RESEND_FROM en .env.live y cambiar esta constante a true.
 */
const EMAILS_ENABLED = false

function resendConfig() {
  if (!EMAILS_ENABLED) return null
  const apiKey = process.env.RESEND_API_KEY?.trim() || bundledKey.trim()
  const from = process.env.RESEND_FROM?.trim() || bundledFrom.trim() || 'Sugar <onboarding@resend.dev>'
  return apiKey ? { apiKey, from } : null
}

export function emailConfigured(): boolean { return Boolean(resendConfig()) }

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}

type EmailContent = { subject: string; heading: string; paragraphs: string[]; cta?: { label: string; url?: string } }

function render({ heading, paragraphs, cta }: EmailContent) {
  const button = cta ? `<p style="margin:28px 0"><a href="${escapeHtml(cta.url ?? appUrl)}" style="background:#c2185b;color:#fff;text-decoration:none;padding:14px 26px;border-radius:999px;font-weight:600;display:inline-block">${escapeHtml(cta.label)}</a></p>` : ''
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f6f1f3;font-family:Arial,Helvetica,sans-serif;color:#2a1d22">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:20px;padding:32px" cellpadding="0" cellspacing="0"><tr><td>
  <p style="margin:0 0 20px;font-size:22px;font-weight:700;color:#c2185b">Sugar</p>
  <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1>
  ${paragraphs.map((text) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${escapeHtml(text)}</p>`).join('')}
  ${button}
  <p style="margin:24px 0 0;font-size:12px;color:#8a7a80">Recibes este correo porque tienes una cuenta en Sugar. Puedes desactivar los avisos en Perfil &gt; Avisos por correo.</p>
  </td></tr></table></td></tr></table></body></html>`
  const text = [heading, '', ...paragraphs, ...(cta ? ['', `${cta.label}: ${cta.url ?? appUrl}`] : [])].join('\n')
  return { html, text }
}

/** Envía un correo. Devuelve 'sent', 'failed' o 'not_configured'. Nunca lanza error. */
export async function sendEmail(to: string, content: EmailContent): Promise<'sent' | 'failed' | 'not_configured'> {
  const config = resendConfig()
  if (!config || !to) return 'not_configured'
  try {
    const { html, text } = render(content)
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: config.from, to: [to], subject: content.subject, html, text }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) console.error('[email] Resend respondió', response.status)
    return response.ok ? 'sent' : 'failed'
  } catch (error) {
    console.error('[email] No se pudo enviar:', error instanceof Error ? error.name : 'error')
    return 'failed'
  }
}

/**
 * Envía como máximo un correo por (usuario, tipo, clave) y lo registra en notification_logs.
 * La clave define la ventana de deduplicación (por ejemplo, una hora o un día).
 */
export async function sendEmailOnce(userId: string, to: string, kind: string, dedupeKey: string, content: EmailContent): Promise<boolean> {
  try {
    const exists = (await db.select({ id: notificationLogs.id }).from(notificationLogs).where(and(eq(notificationLogs.userId, userId), eq(notificationLogs.kind, kind), eq(notificationLogs.weekKey, dedupeKey))).limit(1))[0]
    if (exists) return false
    // Se reserva primero para que dos peticiones simultáneas no envíen el mismo correo.
    const id = randomUUID()
    const inserted = await db.insert(notificationLogs).values({ id, userId, kind, weekKey: dedupeKey, status: 'sending', sentAt: new Date() }).onConflictDoNothing().returning({ id: notificationLogs.id })
    if (!inserted.length) return false
    const status = await sendEmail(to, content)
    await db.update(notificationLogs).set({ status, sentAt: new Date() }).where(eq(notificationLogs.id, id))
    return status === 'sent'
  } catch (error) {
    console.error('[email] Registro de envío falló:', error instanceof Error ? error.message : String(error))
    return false
  }
}

export const emailTemplates = {
  welcome(name: string, needsPayment: boolean): EmailContent {
    return {
      subject: `Bienvenido a Sugar, ${name}`,
      heading: `¡Hola, ${name}! Tu cuenta en Sugar está lista`,
      paragraphs: needsPayment
        ? ['Gracias por registrarte. Completa tu perfil con tus 3 fotos y una buena biografía para destacar.', 'Para ver todos los perfiles, chatear sin límites, enviar regalos y compartir tu WhatsApp, activa Sugar Premium por $199.00 MXN cada 30 días. Cancela cuando quieras.']
        : ['Gracias por registrarte. Completa tu perfil con tus 3 fotos y una buena biografía para destacar.', 'Empieza a descubrir perfiles: cuando alguien te dé me gusta o te escriba, te avisaremos.'],
      cta: { label: needsPayment ? 'Activar Sugar Premium' : 'Abrir Sugar' },
    }
  },
  paymentReminder(name: string, kind: 'weekly_access' | 'premium_gifts'): EmailContent {
    return kind === 'premium_gifts'
      ? { subject: 'Activa Sugar Premium y no te pierdas ninguna conexión', heading: `${name}, hay personas esperando conocerte`, paragraphs: ['Con Sugar Premium ($199.00 MXN cada 30 días) tienes chat y perfiles ilimitados, regalos y puedes compartir y recibir WhatsApp o teléfono.', 'Se renueva automáticamente y puedes cancelar cuando quieras desde Perfil > Administrar plan.'], cta: { label: 'Activar Premium' } }
      : { subject: 'Sigue conversando en Sugar', heading: `${name}, tu siguiente conversación te espera`, paragraphs: ['Con el Paquete semanal ($49.00 MXN cada 7 días) chateas sin límites y ves todos los perfiles.', 'Se renueva automáticamente y puedes cancelar cuando quieras desde Perfil > Administrar plan.'], cta: { label: 'Activar paquete' } }
  },
  paymentConfirmed(name: string, plan: 'weekly_49_mxn' | 'premium_gifts_199_mxn'): EmailContent {
    const premium = plan === 'premium_gifts_199_mxn'
    return { subject: premium ? 'Tu Sugar Premium está activo' : 'Tu Paquete semanal está activo', heading: `¡Listo, ${name}!`, paragraphs: [premium ? 'Recibimos tu pago de $199.00 MXN. Sugar Premium está activo y se renovará cada 30 días.' : 'Recibimos tu pago de $49.00 MXN. Tu Paquete semanal está activo y se renovará cada 7 días.', 'Puedes cancelar la renovación cuando quieras desde Perfil > Administrar plan.'], cta: { label: 'Abrir Sugar' } }
  },
  paymentFailed(name: string): EmailContent {
    return { subject: 'No pudimos renovar tu plan de Sugar', heading: `${name}, revisa tu forma de pago`, paragraphs: ['El último cobro de tu plan no se pudo completar. Actualiza tu tarjeta para no perder tus beneficios.'], cta: { label: 'Administrar plan' } }
  },
  activity(kind: 'match' | 'message' | 'gift' | 'chat_request' | 'like', name: string, actorName: string): EmailContent {
    switch (kind) {
      case 'match': return { subject: `¡Hiciste match con ${actorName}!`, heading: `¡${name}, tienes un nuevo match!`, paragraphs: [`A ${actorName} también le gustas. Escríbele ahora y empieza la conversación.`], cta: { label: 'Ver mi match' } }
      case 'message': return { subject: `${actorName} te envió un mensaje`, heading: `Tienes un mensaje nuevo de ${actorName}`, paragraphs: ['Entra a Sugar para leerlo y responder.'], cta: { label: 'Leer mensaje' } }
      case 'gift': return { subject: `${actorName} te envió un regalo`, heading: `¡${name}, recibiste un regalo!`, paragraphs: [`${actorName} te envió un regalo simbólico en Sugar. Ábrelo desde la sección de regalos.`], cta: { label: 'Ver regalo' } }
      case 'chat_request': return { subject: `${actorName} quiere hablar contigo`, heading: `${actorName} te envió una solicitud de chat`, paragraphs: ['Acéptala o respóndela desde Chats.'], cta: { label: 'Ver solicitud' } }
      default: return { subject: `Le gustas a ${actorName}`, heading: `${name}, le gustas a ${actorName}`, paragraphs: ['Dale me gusta de vuelta en Matches y será match al instante.'], cta: { label: 'Ver quién' } }
    }
  },
}
