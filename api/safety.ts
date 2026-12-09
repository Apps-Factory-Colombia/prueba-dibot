import { and, asc, count, desc, eq, gt, inArray, or } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { db } from './db/client'
import { blocks, matches, messages, safetyReportEvents, safetyReports, userPhotos, users } from './db/schema'
import { requireAuth, requireRole } from './auth/session'
import { json, readJson } from './server'
import { storage } from './storage'
import { safetyContactEmails, safetyNotificationsConfigured, sendSafetyEmail } from './safety-notify'

/**
 * Denuncias de seguridad: formulario "Reportar un problema", denuncias de perfiles,
 * chats y mensajes, revisión administrativa y avisos de seguridad infantil.
 */

type ReasonDefinition = { label: string; childSafety: boolean }

export const safetyReasons: Record<string, ReasonDefinition> = {
  child_sexual_abuse: { label: 'Explotación o abuso sexual infantil (EASI)', childSafety: true },
  underage: { label: 'Posible persona menor de 18 años', childSafety: true },
  sexual_content: { label: 'Contenido sexual o desnudez', childSafety: false },
  harassment: { label: 'Acoso, amenazas o intimidación', childSafety: false },
  solicitation: { label: 'Ofrece o pide dinero o servicios sexuales', childSafety: false },
  fake_profile: { label: 'Perfil falso o suplantación', childSafety: false },
  scam: { label: 'Estafa o fraude', childSafety: false },
  violence: { label: 'Violencia, odio o contenido peligroso', childSafety: false },
  technical: { label: 'Problema técnico de la app', childSafety: false },
  other: { label: 'Otro motivo', childSafety: false },
}

const reportStatuses = new Set(['open', 'in_review', 'resolved', 'dismissed'])
const statusLabels: Record<string, string> = { open: 'Recibida', in_review: 'En revisión', resolved: 'Resuelta', dismissed: 'Cerrada sin infracción' }
const maxReportsPerDay = 20
const photoUrlTtlSeconds = 60 * 60

type SafetyReportRow = typeof safetyReports.$inferSelect
type UserRow = typeof users.$inferSelect
type Evidence = {
  target?: { id: string; name: string; age: number; city: string; email: string; role: string } | null
  message?: { id: string; body: string; kind: string; senderId: string; createdAt: string | null } | null
  reporter?: { name: string; email: string } | null
}

function fail(status: number, error: string): never { throw json({ error }, { status }) }
function isoDate(value: Date | null | undefined): string | null { return value ? value.toISOString() : null }
export function safetyReference(id: string): string { return `SR-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}` }

function cleanText(value: unknown, max: number): string {
  return String(value ?? '').replaceAll(String.fromCharCode(0), '').trim().slice(0, max)
}

function parseEvidence(value: string | null): Evidence {
  if (!value) return {}
  try { return JSON.parse(value) as Evidence } catch { return {} }
}

async function findUser(id: string): Promise<UserRow | null> {
  return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0] ?? null
}

async function reportingUser(request: Request): Promise<UserRow> {
  const session = await requireAuth(request)
  if (session.userId === 'admin') fail(400, 'El administrador no puede enviar denuncias desde aquí.')
  const user = await findUser(session.userId)
  if (!user) fail(404, 'Usuario no encontrado.')
  return user
}

async function addEvent(reportId: string, actor: string, action: string, note: string | null = null) {
  await db.insert(safetyReportEvents).values({ id: randomUUID(), reportId, actor, action, note, createdAt: new Date() })
}

function appBaseUrl(): string {
  const value = process.env.APP_BASE_URL?.trim() || 'https://sugar-daddy.dibot.co/'
  return value.endsWith('/') ? value : `${value}/`
}

/** Envía el aviso al responsable y guarda el resultado en la denuncia. */
async function notifyChildSafetyReport(report: SafetyReportRow): Promise<string> {
  const evidence = parseEvidence(report.evidence)
  const reason = safetyReasons[report.reason]?.label ?? report.reason
  const testPrefix = report.isTest ? '[PRUEBA] ' : ''
  const subject = `${testPrefix}URGENTE · Denuncia de seguridad infantil en Sugar (${safetyReference(report.id)})`
  const lines = [
    'Se recibió una denuncia de seguridad infantil en Sugar. Revísala de inmediato en el panel administrativo.',
    '',
    `Referencia: ${safetyReference(report.id)}`,
    `Motivo: ${reason}`,
    `Origen: ${report.context === 'chat' ? 'Chat' : report.context === 'profile' ? 'Perfil' : 'Formulario Reportar un problema'}`,
    `Fecha: ${report.createdAt.toISOString()}`,
    evidence.target ? `Cuenta denunciada: ${evidence.target.name}, ${evidence.target.age} años, ${evidence.target.city} (ID ${evidence.target.id})` : 'Cuenta denunciada: no indicada',
    evidence.message ? 'Incluye un mensaje del chat como evidencia (consúltalo en el panel).' : '',
    '',
    `Descripción del denunciante: ${(report.description ?? '').slice(0, 600)}`,
    '',
    `Panel: ${appBaseUrl()}admin  →  pestaña Denuncias`,
    '',
    'Recordatorio: no descargues ni reenvíes material sexual que involucre a menores. Conserva la evidencia en el sistema y, cuando corresponda, repórtalo a las autoridades competentes.',
  ].filter((line, index, all) => line !== '' || all[index - 1] !== '')
  const result = await sendSafetyEmail(subject, lines.join('\n'))
  const now = new Date()
  await db.update(safetyReports).set({ notificationStatus: result, notifiedAt: result === 'sent' ? now : report.notifiedAt, updatedAt: now }).where(eq(safetyReports.id, report.id))
  await addEvent(report.id, 'system', result === 'sent' ? 'notification_sent' : 'notification_failed', result === 'sent' ? `Aviso enviado a ${safetyContactEmails().join(', ')}` : `Aviso no enviado (${result})`)
  return result
}

type CreateBody = { reason?: string; description?: string; detail?: string; targetUserId?: string; matchId?: string; messageId?: string; context?: string; alsoBlock?: boolean }

async function createReport(request: Request, legacy = false) {
  const reporter = await reportingUser(request)
  const body = await readJson<CreateBody>(request)
  const reason = cleanText(body.reason, 40)
  const definition = safetyReasons[reason]
  if (!definition) fail(400, 'Elige un motivo válido para la denuncia.')
  const description = cleanText(body.description ?? body.detail, 2000)
  if (!legacy && description.length < 10) fail(400, 'Describe lo ocurrido con al menos 10 caracteres.')

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const recent = await db.select({ value: count() }).from(safetyReports).where(and(eq(safetyReports.reporterId, reporter.id), gt(safetyReports.createdAt, since)))
  if (Number(recent[0]?.value ?? 0) >= maxReportsPerDay) fail(429, 'Enviaste muchas denuncias hoy. Si es una emergencia, contacta a las autoridades o escribe al correo de seguridad.')

  let target: UserRow | null = null
  const targetUserId = cleanText(body.targetUserId, 80)
  if (targetUserId) {
    if (targetUserId === reporter.id) fail(400, 'No puedes denunciar tu propia cuenta.')
    target = await findUser(targetUserId)
    if (!target) fail(404, 'Ese perfil no existe.')
  }

  let matchId: string | null = null
  let message: typeof messages.$inferSelect | null = null
  const requestedMatchId = cleanText(body.matchId, 80)
  if (requestedMatchId) {
    const match = (await db.select().from(matches).where(and(eq(matches.id, requestedMatchId), or(eq(matches.userAId, reporter.id), eq(matches.userBId, reporter.id)))).limit(1))[0]
    if (!match) fail(404, 'No encontramos esa conversación.')
    matchId = match.id
    const otherId = match.userAId === reporter.id ? match.userBId : match.userAId
    if (target && target.id !== otherId) fail(400, 'La conversación no corresponde a ese perfil.')
    if (!target) target = await findUser(otherId)
    const messageId = cleanText(body.messageId, 80)
    if (messageId) {
      message = (await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.matchId, match.id))).limit(1))[0] ?? null
      if (!message) fail(404, 'No encontramos ese mensaje.')
      if (message.senderId === reporter.id) fail(400, 'Solo puedes denunciar mensajes de la otra persona.')
    }
  }

  const context = matchId ? 'chat' : target ? 'profile' : 'general'
  const evidence: Evidence = {
    target: target ? { id: target.id, name: target.name, age: target.age, city: target.city, email: target.email, role: target.role } : null,
    message: message ? { id: message.id, body: message.body.slice(0, 2000), kind: message.kind, senderId: message.senderId, createdAt: isoDate(message.createdAt) } : null,
    reporter: { name: reporter.name, email: reporter.email },
  }
  const now = new Date()
  const id = randomUUID()
  const row = {
    id,
    reporterId: reporter.id,
    targetUserId: target?.id ?? null,
    matchId,
    messageId: message?.id ?? null,
    context,
    reason,
    description: description || null,
    evidence: JSON.stringify(evidence),
    isChildSafety: definition.childSafety,
    priority: definition.childSafety ? 'urgent' : 'normal',
    status: 'open',
    notificationStatus: definition.childSafety ? 'pending' : 'not_required',
    isTest: reporter.isTestAccount,
    createdAt: now,
    updatedAt: now,
  }
  await db.insert(safetyReports).values(row)
  await addEvent(id, 'user', 'created', `Denuncia enviada desde ${context === 'chat' ? 'un chat' : context === 'profile' ? 'un perfil' : 'Reportar un problema'}`)

  let blocked = false
  if (target && body.alsoBlock === true) {
    await db.insert(blocks).values({ id: randomUUID(), blockerId: reporter.id, blockedId: target.id, createdAt: now }).onConflictDoNothing()
    blocked = true
    await addEvent(id, 'user', 'blocked_target', 'El denunciante bloqueó a la cuenta denunciada')
  }

  let notification = 'not_required'
  if (definition.childSafety) {
    const saved = (await db.select().from(safetyReports).where(eq(safetyReports.id, id)).limit(1))[0]
    notification = saved ? await notifyChildSafetyReport(saved) : 'failed'
  }

  return json({ data: { id, reference: safetyReference(id), status: 'open', statusLabel: statusLabels.open, childSafety: definition.childSafety, priority: row.priority, blocked, notification, createdAt: now.toISOString(), reported: true } }, { status: 201 })
}

async function listOwnReports(request: Request) {
  const reporter = await reportingUser(request)
  const rows = await db.select().from(safetyReports).where(eq(safetyReports.reporterId, reporter.id)).orderBy(desc(safetyReports.createdAt)).limit(20)
  return json({ data: rows.map((row) => ({
    id: row.id,
    reference: safetyReference(row.id),
    reason: row.reason,
    reasonLabel: safetyReasons[row.reason]?.label ?? row.reason,
    context: row.context,
    targetName: parseEvidence(row.evidence).target?.name ?? null,
    status: row.status,
    statusLabel: statusLabels[row.status] ?? row.status,
    createdAt: isoDate(row.createdAt),
    resolvedAt: isoDate(row.resolvedAt),
  })) })
}

function adminSummary(row: SafetyReportRow) {
  const evidence = parseEvidence(row.evidence)
  return {
    id: row.id,
    reference: safetyReference(row.id),
    reason: row.reason,
    reasonLabel: safetyReasons[row.reason]?.label ?? row.reason,
    description: row.description,
    context: row.context,
    status: row.status,
    statusLabel: statusLabels[row.status] ?? row.status,
    priority: row.priority,
    isChildSafety: row.isChildSafety,
    isTest: row.isTest,
    notificationStatus: row.notificationStatus,
    hasMessage: Boolean(row.messageId),
    target: evidence.target ? { id: evidence.target.id, name: evidence.target.name, age: evidence.target.age, city: evidence.target.city } : null,
    reporter: evidence.reporter?.name ?? null,
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
    resolvedAt: isoDate(row.resolvedAt),
  }
}

export async function safetyReportCounts() {
  const rows = await db.select({ status: safetyReports.status, urgent: safetyReports.isChildSafety, value: count() }).from(safetyReports).groupBy(safetyReports.status, safetyReports.isChildSafety)
  const counts = { open: 0, in_review: 0, resolved: 0, dismissed: 0, urgentActive: 0, active: 0 }
  for (const row of rows) {
    const value = Number(row.value ?? 0)
    if (row.status in counts) counts[row.status as 'open' | 'in_review' | 'resolved' | 'dismissed'] += value
    if (row.status === 'open' || row.status === 'in_review') {
      counts.active += value
      if (row.urgent) counts.urgentActive += value
    }
  }
  return counts
}

async function adminList(request: Request, url: URL) {
  await requireRole(request, 'admin')
  const status = url.searchParams.get('status') ?? 'active'
  const urgentOnly = url.searchParams.get('priority') === 'urgent'
  const filters = []
  if (status === 'active') filters.push(inArray(safetyReports.status, ['open', 'in_review']))
  else if (reportStatuses.has(status)) filters.push(eq(safetyReports.status, status))
  if (urgentOnly) filters.push(eq(safetyReports.isChildSafety, true))
  const rows = await db.select().from(safetyReports).where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(safetyReports.isChildSafety), desc(safetyReports.createdAt)).limit(200)
  return json({ data: rows.map(adminSummary), counts: await safetyReportCounts(), notificationsConfigured: safetyNotificationsConfigured(), contactEmails: safetyContactEmails() })
}

async function photoUrl(fileKey: string): Promise<string> {
  return /^https?:\/\//i.test(fileKey) || fileKey.startsWith('/profiles/') ? fileKey : await storage.getUrl(fileKey, photoUrlTtlSeconds)
}

async function loadReport(id: string): Promise<SafetyReportRow> {
  const row = (await db.select().from(safetyReports).where(eq(safetyReports.id, id)).limit(1))[0]
  if (!row) fail(404, 'Denuncia no encontrada.')
  return row
}

async function adminDetail(request: Request, id: string) {
  await requireRole(request, 'admin')
  const row = await loadReport(id)
  const evidence = parseEvidence(row.evidence)
  const [reporter, target, events] = await Promise.all([
    findUser(row.reporterId),
    row.targetUserId ? findUser(row.targetUserId) : Promise.resolve(null),
    db.select().from(safetyReportEvents).where(eq(safetyReportEvents.reportId, row.id)).orderBy(asc(safetyReportEvents.createdAt)),
  ])
  const targetPhotos = target ? await Promise.all((await db.select().from(userPhotos).where(eq(userPhotos.userId, target.id)).orderBy(asc(userPhotos.position))).map(async (photo) => ({ id: photo.id, url: await photoUrl(photo.fileKey), moderationStatus: photo.moderationStatus }))) : []
  let conversation: Array<{ id: string; body: string; kind: string; fromTarget: boolean; createdAt: string | null; reported: boolean }> = []
  let messageStillExists = false
  if (row.matchId) {
    const rows = await db.select().from(messages).where(eq(messages.matchId, row.matchId)).orderBy(desc(messages.createdAt)).limit(40)
    conversation = rows.reverse().map((message) => ({ id: message.id, body: message.kind === 'gift' ? 'Regalo simbólico' : message.body, kind: message.kind, fromTarget: message.senderId !== row.reporterId, createdAt: isoDate(message.createdAt), reported: message.id === row.messageId }))
    messageStillExists = Boolean(row.messageId && rows.some((message) => message.id === row.messageId))
  }
  const otherOpen = target ? await db.select({ value: count() }).from(safetyReports).where(and(eq(safetyReports.targetUserId, target.id), inArray(safetyReports.status, ['open', 'in_review']))) : []
  return json({ data: {
    ...adminSummary(row),
    resolution: row.resolution,
    actionTaken: row.actionTaken ? row.actionTaken.split(',') : [],
    notifiedAt: isoDate(row.notifiedAt),
    reviewedAt: isoDate(row.reviewedAt),
    reportedMessage: evidence.message ?? null,
    messageStillExists,
    conversation,
    reporterAccount: reporter ? { id: reporter.id, name: reporter.name, email: reporter.email, status: reporter.status } : evidence.reporter ? { id: row.reporterId, name: evidence.reporter.name, email: evidence.reporter.email, status: 'deleted' } : null,
    targetAccount: target ? { id: target.id, name: target.name, age: target.age, city: target.city, email: target.email, role: target.role, status: target.status, isTestAccount: target.isTestAccount, photos: targetPhotos, openReports: Number(otherOpen[0]?.value ?? 0) } : evidence.target ? { ...evidence.target, status: 'deleted', isTestAccount: false, photos: [], openReports: 0 } : null,
    events: events.map((event) => ({ id: event.id, actor: event.actor, action: event.action, note: event.note, createdAt: isoDate(event.createdAt) })),
  } })
}

async function adminSetStatus(request: Request, id: string) {
  await requireRole(request, 'admin')
  const row = await loadReport(id)
  const body = await readJson<{ status?: string; note?: string }>(request)
  const status = cleanText(body.status, 20)
  if (!reportStatuses.has(status)) fail(400, 'Estado no válido.')
  const note = cleanText(body.note, 1000)
  if ((status === 'resolved' || status === 'dismissed') && note.length < 5) fail(400, 'Escribe la resolución (mínimo 5 caracteres).')
  const now = new Date()
  await db.update(safetyReports).set({
    status,
    resolution: status === 'resolved' || status === 'dismissed' ? note : row.resolution,
    reviewedAt: row.reviewedAt ?? (status === 'open' ? null : now),
    resolvedAt: status === 'resolved' || status === 'dismissed' ? now : null,
    updatedAt: now,
  }).where(eq(safetyReports.id, id))
  await addEvent(id, 'admin', `status_${status}`, note || null)
  return await adminDetail(request, id)
}

async function adminAction(request: Request, id: string) {
  await requireRole(request, 'admin')
  const row = await loadReport(id)
  const body = await readJson<{ action?: string; note?: string }>(request)
  const action = cleanText(body.action, 40)
  const note = cleanText(body.note, 1000) || null
  const now = new Date()
  let label = ''
  if (action === 'suspend_target' || action === 'reactivate_target') {
    if (!row.targetUserId) fail(400, 'Esta denuncia no tiene una cuenta denunciada.')
    const target = await findUser(row.targetUserId)
    if (!target) fail(404, 'La cuenta denunciada ya no existe.')
    const status = action === 'suspend_target' ? 'suspended' : 'active'
    await db.update(users).set({ status, updatedAt: now }).where(eq(users.id, target.id))
    label = action === 'suspend_target' ? 'Cuenta denunciada suspendida' : 'Cuenta denunciada reactivada'
  } else if (action === 'remove_message') {
    if (!row.messageId) fail(400, 'Esta denuncia no incluye un mensaje.')
    await db.delete(messages).where(eq(messages.id, row.messageId))
    label = 'Mensaje denunciado eliminado del chat'
  } else if (action === 'remove_target_photos') {
    if (!row.targetUserId) fail(400, 'Esta denuncia no tiene una cuenta denunciada.')
    const photos = await db.select().from(userPhotos).where(eq(userPhotos.userId, row.targetUserId))
    for (const photo of photos) {
      if (!photo.fileKey.startsWith('/profiles/') && !/^https?:\/\//i.test(photo.fileKey)) await storage.delete(photo.fileKey).catch(() => undefined)
    }
    await db.delete(userPhotos).where(eq(userPhotos.userId, row.targetUserId))
    await db.update(users).set({ status: 'suspended', updatedAt: now }).where(eq(users.id, row.targetUserId))
    label = `${photos.length} fotos eliminadas y cuenta suspendida`
  } else if (action === 'block_for_reporter') {
    if (!row.targetUserId) fail(400, 'Esta denuncia no tiene una cuenta denunciada.')
    await db.insert(blocks).values({ id: randomUUID(), blockerId: row.reporterId, blockedId: row.targetUserId, createdAt: now }).onConflictDoNothing()
    label = 'Contacto bloqueado entre denunciante y cuenta denunciada'
  } else fail(400, 'Acción no válida.')
  const actions = new Set((row.actionTaken ?? '').split(',').filter(Boolean))
  actions.add(action)
  await db.update(safetyReports).set({
    actionTaken: [...actions].join(','),
    status: row.status === 'open' ? 'in_review' : row.status,
    reviewedAt: row.reviewedAt ?? now,
    updatedAt: now,
  }).where(eq(safetyReports.id, id))
  await addEvent(id, 'admin', action, note ? `${label}. ${note}` : label)
  return await adminDetail(request, id)
}

async function adminResendNotification(request: Request, id: string) {
  await requireRole(request, 'admin')
  const row = await loadReport(id)
  if (!row.isChildSafety) fail(400, 'Solo las denuncias de seguridad infantil generan aviso al responsable.')
  await notifyChildSafetyReport(row)
  return await adminDetail(request, id)
}

/** Reportes recibidos por un usuario (ficha de usuario en el admin). */
export async function safetyReportsAgainst(userId: string) {
  const rows = await db.select().from(safetyReports).where(eq(safetyReports.targetUserId, userId)).orderBy(desc(safetyReports.createdAt)).limit(50)
  return rows.map((row) => ({ id: row.id, reason: row.reason, detail: row.description, status: row.status, createdAt: isoDate(row.createdAt) }))
}

export async function safetyReportsMadeCount(userId: string): Promise<number> {
  const rows = await db.select({ value: count() }).from(safetyReports).where(eq(safetyReports.reporterId, userId))
  return Number(rows[0]?.value ?? 0)
}

/** Compatibilidad con el panel anterior (/api/admin/reports). */
async function legacyAdminReports(request: Request) {
  await requireRole(request, 'admin')
  const rows = await db.select().from(safetyReports).where(inArray(safetyReports.status, ['open', 'in_review'])).orderBy(desc(safetyReports.createdAt)).limit(100)
  const targetIds = [...new Set(rows.map((row) => row.targetUserId).filter((value): value is string => Boolean(value)))]
  const targets = targetIds.length ? await db.select().from(users).where(inArray(users.id, targetIds)) : []
  const byId = new Map(targets.map((target) => [target.id, target]))
  return json({ data: rows.map((row) => {
    const target = row.targetUserId ? byId.get(row.targetUserId) : undefined
    return { id: row.id, reason: row.reason, detail: row.description, createdAt: isoDate(row.createdAt), target: target ? { id: target.id, name: target.name, age: target.age, city: target.city, email: target.email, status: target.status } : null }
  }) })
}

/** Enruta las peticiones de denuncias. Devuelve null si la ruta no es de este módulo. */
export async function handleSafetyRequest(request: Request, url: URL): Promise<Response | null> {
  const { pathname } = url
  const method = request.method
  if (pathname === '/api/safety-reports' && method === 'POST') return await createReport(request)
  if (pathname === '/api/safety-reports' && method === 'GET') return await listOwnReports(request)
  if (pathname === '/api/safety-reports/reasons' && method === 'GET') return json({ data: Object.entries(safetyReasons).map(([value, definition]) => ({ value, ...definition })) })
  if (pathname === '/api/reports' && method === 'POST') return await createReport(request, true)
  if (pathname === '/api/admin/safety-reports' && method === 'GET') return await adminList(request, url)
  if (pathname === '/api/admin/reports' && method === 'GET') return await legacyAdminReports(request)
  const legacyResolve = pathname.match(/^\/api\/admin\/reports\/([^/]+)\/resolve$/)
  if (legacyResolve && method === 'POST') {
    await requireRole(request, 'admin')
    await loadReport(legacyResolve[1])
    const now = new Date()
    await db.update(safetyReports).set({ status: 'resolved', resolution: 'Marcada como resuelta', resolvedAt: now, updatedAt: now }).where(eq(safetyReports.id, legacyResolve[1]))
    await addEvent(legacyResolve[1], 'admin', 'status_resolved', 'Marcada como resuelta')
    return json({ data: { id: legacyResolve[1], status: 'resolved' } })
  }
  const detail = pathname.match(/^\/api\/admin\/safety-reports\/([^/]+)$/)
  if (detail && method === 'GET') return await adminDetail(request, detail[1])
  const statusPath = pathname.match(/^\/api\/admin\/safety-reports\/([^/]+)\/status$/)
  if (statusPath && method === 'POST') return await adminSetStatus(request, statusPath[1])
  const actionPath = pathname.match(/^\/api\/admin\/safety-reports\/([^/]+)\/actions$/)
  if (actionPath && method === 'POST') return await adminAction(request, actionPath[1])
  const notifyPath = pathname.match(/^\/api\/admin\/safety-reports\/([^/]+)\/notify$/)
  if (notifyPath && method === 'POST') return await adminResendNotification(request, notifyPath[1])
  return null
}

