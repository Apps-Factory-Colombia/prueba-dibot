import { and, eq, or } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { db, tursoClient } from './db/client'
import { adminThreadReads, blocks, matches, messages, supportMessages, swipes, users } from './db/schema'
import { requireRole } from './auth/session'
import { json, readJson } from './server'
import { storage } from './storage'

/**
 * Bandeja del administrador dividida en dos buzones:
 * - Soporte técnico: mensajes directos de usuarios a "Soporte Sugar".
 * - Perfiles de prueba: conversaciones de las cuentas QA, que el administrador opera
 *   "actuando como" el perfil (responder y escribir a cualquier usuario).
 * Las lecturas se guardan por hilo en `admin_thread_reads`.
 */

type UserRow = typeof users.$inferSelect
type MatchRow = typeof matches.$inferSelect
type NotificationInput = { kind: string; actorId?: string | null; matchId?: string | null; title: string; body: string; store?: boolean }
type GiftItem = { id: string; category: string; categoryId: string | null; label: string; description: string; icon: string; tone: string }
type Deps = {
  notifyUser: (userId: string, notification: NotificationInput) => Promise<void>
  acceptChatRequest: (match: MatchRow, user: UserRow) => Promise<void>
  giftCatalog: () => Promise<GiftItem[]>
  sendGift: (qa: UserRow, match: MatchRow, giftId: string) => Promise<{ id: string; body: string; kind: string; mine: boolean; createdAt: string }>
}

let deps: Deps | null = null
export function configureAdminMessaging(value: Deps) { deps = value }

const photoTtlSeconds = 60 * 60
type Row = Record<string, unknown>

function fail(status: number, error: string): never { throw json({ error }, { status }) }
function num(value: unknown): number { return Number(value ?? 0) || 0 }
function str(value: unknown): string { return value == null ? '' : String(value) }
function iso(value: unknown): string | null { const n = Number(value); return value == null || !Number.isFinite(n) || n <= 0 ? null : new Date(n).toISOString() }
function searchArg(q: string) { return `%${q.toLowerCase().replace(/[%_]/g, '')}%` }

// Las URLs firmadas duran 1 h; se reutilizan 50 min para no repetir la consulta a R2 en cada refresco.
const photoUrlCache = new Map<string, { url: string; expiresAt: number }>()

async function photoUrl(fileKey: string | null | undefined): Promise<string | null> {
  if (!fileKey) return null
  if (/^https?:\/\//i.test(fileKey) || fileKey.startsWith('/profiles/')) return fileKey
  const cached = photoUrlCache.get(fileKey)
  if (cached && cached.expiresAt > Date.now()) return cached.url
  try {
    const url = await storage.getUrl(fileKey, photoTtlSeconds)
    if (photoUrlCache.size > 2000) photoUrlCache.clear()
    photoUrlCache.set(fileKey, { url, expiresAt: Date.now() + 50 * 60 * 1000 })
    return url
  } catch { return null }
}

/** Primera foto publicable de cada usuario: una consulta y las firmas en paralelo. */
async function firstPhotos(userIds: string[]): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>()
  if (!userIds.length) return result
  const placeholders = userIds.map(() => '?').join(',')
  const rows = (await tursoClient.execute({ sql: `SELECT user_id, file_key FROM user_photos WHERE user_id IN (${placeholders}) AND moderation_status <> 'rejected' ORDER BY position ASC`, args: userIds })).rows as unknown as Row[]
  const firstKey = new Map<string, string>()
  for (const row of rows) if (!firstKey.has(str(row.user_id))) firstKey.set(str(row.user_id), str(row.file_key))
  await Promise.all([...firstKey.entries()].map(async ([id, key]) => { result.set(id, await photoUrl(key)) }))
  return result
}

async function markRead(threadKey: string) {
  const now = new Date()
  await db.insert(adminThreadReads).values({ threadKey, lastReadAt: now, updatedAt: now }).onConflictDoUpdate({ target: adminThreadReads.threadKey, set: { lastReadAt: now, updatedAt: now } })
}

async function findUser(id: string): Promise<UserRow | null> {
  return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0] ?? null
}

function personSummary(row: Row, photo: string | null) {
  return { id: str(row.id), name: str(row.name), email: str(row.email), city: str(row.city), role: str(row.role), age: num(row.age), status: str(row.status), isTestAccount: num(row.is_test_account) === 1, qaPremium: num(row.qa_premium) === 1, photo }
}

/* ------------------------------- Soporte técnico ------------------------------- */

/** Conversaciones de soporte agregadas por usuario (último mensaje, total y no leídos) en una sola pasada. */
const supportCte = `WITH agg AS (
    SELECT s.user_id, MAX(s.created_at) AS last_at, COUNT(*) AS total,
      SUM(CASE WHEN s.sender_role = 'user' AND s.created_at > COALESCE(r.last_read_at, ur.last_read_at, 0) THEN 1 ELSE 0 END) AS unread
    FROM support_messages s
    LEFT JOIN admin_thread_reads r ON r.thread_key = 'support:' || s.user_id
    LEFT JOIN admin_user_reads ur ON ur.user_id = s.user_id
    GROUP BY s.user_id
  ), last AS (
    SELECT user_id, body, sender_role FROM (SELECT user_id, body, sender_role, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS rn FROM support_messages) WHERE rn = 1
  )`

async function supportSummary() {
  const row = (await tursoClient.execute(`${supportCte}
    SELECT COALESCE(SUM(agg.unread), 0) AS unread, COALESCE(SUM(CASE WHEN agg.unread > 0 THEN 1 ELSE 0 END), 0) AS unread_conversations, COALESCE(SUM(CASE WHEN last.sender_role = 'user' THEN 1 ELSE 0 END), 0) AS unanswered
    FROM agg JOIN last ON last.user_id = agg.user_id JOIN users u ON u.id = agg.user_id`)).rows[0] as unknown as Row | undefined
  return { unread: num(row?.unread), unreadConversations: num(row?.unread_conversations), unanswered: num(row?.unanswered) }
}

async function supportConversations(url: URL) {
  const filter = url.searchParams.get('filter') ?? 'all'
  const q = (url.searchParams.get('q') ?? '').trim()
  const where = filter === 'unread' ? 'AND agg.unread > 0' : filter === 'unanswered' ? "AND last.sender_role = 'user'" : ''
  const rows = (await tursoClient.execute({ sql: `${supportCte}
    SELECT u.id, u.name, u.email, u.city, u.role, u.age, u.status, u.is_test_account, u.qa_premium, agg.last_at, agg.total, agg.unread, last.body AS last_body, last.sender_role AS last_role
    FROM agg JOIN last ON last.user_id = agg.user_id JOIN users u ON u.id = agg.user_id
    WHERE (? = '' OR lower(u.name || ' ' || u.email || ' ' || u.city) LIKE ?) ${where}
    ORDER BY agg.unread > 0 DESC, agg.last_at DESC LIMIT 300`, args: [q, searchArg(q)] })).rows as unknown as Row[]
  const [photos, summary] = await Promise.all([firstPhotos(rows.map((row) => str(row.id))), supportSummary()])
  return json({
    data: rows.map((row) => ({ user: personSummary(row, photos.get(str(row.id)) ?? null), lastMessage: { body: str(row.last_body).slice(0, 140), fromUser: str(row.last_role) === 'user', createdAt: iso(row.last_at) }, total: num(row.total), unread: num(row.unread), unanswered: str(row.last_role) === 'user' })),
    summary,
  })
}

async function supportThread(userId: string) {
  const user = await findUser(userId)
  if (!user) fail(404, 'Usuario no encontrado.')
  const rows = await db.select().from(supportMessages).where(eq(supportMessages.userId, userId)).orderBy(supportMessages.createdAt)
  await markRead(`support:${userId}`)
  const photos = await firstPhotos([userId])
  return json({ data: {
    user: personSummary({ id: user.id, name: user.name, email: user.email, city: user.city, role: user.role, age: user.age, status: user.status, is_test_account: user.isTestAccount ? 1 : 0, qa_premium: user.qaPremium ? 1 : 0 }, photos.get(userId) ?? null),
    messages: rows.slice(-300).map((message) => ({ id: message.id, body: message.body, fromAdmin: message.senderRole === 'admin', createdAt: message.createdAt.toISOString() })),
  } })
}

async function supportReply(request: Request, userId: string) {
  if (!await findUser(userId)) fail(404, 'Usuario no encontrado.')
  const body = await readJson<{ body?: string }>(request)
  const text = String(body.body ?? '').trim()
  if (!text) fail(400, 'Escribe un mensaje.')
  if (text.length > 1000) fail(400, 'El mensaje es demasiado largo.')
  const message = { id: randomUUID(), userId, senderRole: 'admin', body: text, createdAt: new Date() }
  await db.insert(supportMessages).values(message)
  await markRead(`support:${userId}`)
  await deps?.notifyUser(userId, { kind: 'support', title: 'Soporte Sugar te respondió', body: text.slice(0, 120), store: false })
  return json({ data: { id: message.id, body: message.body, fromAdmin: true, createdAt: message.createdAt.toISOString() } }, { status: 201 })
}

/* ------------------------------ Perfiles de prueba ------------------------------ */

/** Estadísticas de mensajes por perfil QA (no leídos, última actividad, conversaciones) en una sola pasada. */
const qaStatsCte = `WITH conv AS (
    SELECT mt.id AS match_id, mt.user_a_id AS qa_id FROM matches mt JOIN users qa ON qa.id = mt.user_a_id AND qa.is_test_account = 1
    UNION ALL
    SELECT mt.id AS match_id, mt.user_b_id AS qa_id FROM matches mt JOIN users qa ON qa.id = mt.user_b_id AND qa.is_test_account = 1
  ), stats AS (
    SELECT c.qa_id, COUNT(DISTINCT c.match_id) AS conversations, MAX(m.created_at) AS last_at,
      SUM(CASE WHEN m.id IS NOT NULL AND m.sender_id <> c.qa_id AND m.created_at > COALESCE(r.last_read_at, ur.last_read_at, 0) THEN 1 ELSE 0 END) AS unread
    FROM conv c
    LEFT JOIN messages m ON m.match_id = c.match_id
    LEFT JOIN admin_thread_reads r ON r.thread_key = 'match:' || c.match_id
    LEFT JOIN admin_user_reads ur ON ur.user_id = c.qa_id
    GROUP BY c.qa_id
  )`

async function qaSummary() {
  const row = (await tursoClient.execute(`${qaStatsCte} SELECT COALESCE(SUM(unread), 0) AS unread, COALESCE(SUM(CASE WHEN unread > 0 THEN 1 ELSE 0 END), 0) AS profiles FROM stats`)).rows[0] as unknown as Row | undefined
  return { unread: num(row?.unread), profilesWithUnread: num(row?.profiles) }
}

async function qaProfiles(url: URL) {
  const role = url.searchParams.get('role') ?? 'all'
  const q = (url.searchParams.get('q') ?? '').trim()
  const onlyUnread = url.searchParams.get('filter') === 'unread'
  const rows = (await tursoClient.execute({ sql: `${qaStatsCte}
    SELECT u.id, u.name, u.email, u.city, u.role, u.age, u.status, u.is_test_account, u.qa_premium, u.created_at,
      COALESCE(stats.unread, 0) AS unread, stats.last_at, COALESCE(stats.conversations, 0) AS conversations
    FROM users u LEFT JOIN stats ON stats.qa_id = u.id
    WHERE u.is_test_account = 1 AND (? = 'all' OR u.role = ?) AND (? = '' OR lower(u.name || ' ' || u.email || ' ' || u.city) LIKE ?) ${onlyUnread ? 'AND COALESCE(stats.unread, 0) > 0' : ''}
    ORDER BY COALESCE(stats.unread, 0) > 0 DESC, COALESCE(stats.last_at, 0) DESC, u.created_at DESC LIMIT 300`, args: [role, role, q, searchArg(q)] })).rows as unknown as Row[]
  const [counts, photos, summary] = await Promise.all([
    tursoClient.execute(`SELECT role, COUNT(*) AS total, SUM(qa_premium) AS premium FROM users WHERE is_test_account = 1 GROUP BY role`).then((result) => result.rows as unknown as Row[]),
    firstPhotos(rows.map((row) => str(row.id))),
    qaSummary(),
  ])
  const roleCounts = { all: 0, man: 0, woman: 0, premium: 0 }
  for (const row of counts) {
    const total = num(row.total)
    roleCounts.all += total
    roleCounts.premium += num(row.premium)
    if (str(row.role) === 'man' || str(row.role) === 'woman') roleCounts[str(row.role) as 'man' | 'woman'] = total
  }
  return json({
    data: rows.map((row) => ({ ...personSummary(row, photos.get(str(row.id)) ?? null), unread: num(row.unread), conversations: num(row.conversations), lastActivityAt: iso(row.last_at) })),
    roleCounts,
    summary,
  })
}

async function requireQaUser(id: string): Promise<UserRow> {
  const user = await findUser(id)
  if (!user) fail(404, 'Perfil no encontrado.')
  if (!user.isTestAccount) fail(403, 'Solo se puede actuar como cuentas de prueba.')
  return user
}

async function qaConversations(qaId: string) {
  const qa = await requireQaUser(qaId)
  const rows = (await tursoClient.execute({ sql: `WITH mine AS (
      SELECT id, status, requested_by, created_at, CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS other_id FROM matches WHERE user_a_id = ? OR user_b_id = ?
    ), ranked AS (
      SELECT m.match_id, m.body, m.kind, m.sender_id, m.created_at, ROW_NUMBER() OVER (PARTITION BY m.match_id ORDER BY m.created_at DESC) AS rn
      FROM messages m JOIN mine ON mine.id = m.match_id
    ), unread AS (
      SELECT m.match_id, COUNT(*) AS unread FROM messages m JOIN mine ON mine.id = m.match_id
      LEFT JOIN admin_thread_reads r ON r.thread_key = 'match:' || m.match_id LEFT JOIN admin_user_reads ur ON ur.user_id = ?
      WHERE m.sender_id <> ? AND m.created_at > COALESCE(r.last_read_at, ur.last_read_at, 0) GROUP BY m.match_id
    )
    SELECT mine.id AS match_id, mine.status, mine.requested_by, mine.created_at AS match_created, o.id, o.name, o.email, o.city, o.role, o.age, o.status AS user_status, o.is_test_account, o.qa_premium,
      ranked.body AS last_body, ranked.kind AS last_kind, ranked.sender_id AS last_sender, ranked.created_at AS last_at, COALESCE(unread.unread, 0) AS unread
    FROM mine JOIN users o ON o.id = mine.other_id
    LEFT JOIN ranked ON ranked.match_id = mine.id AND ranked.rn = 1
    LEFT JOIN unread ON unread.match_id = mine.id
    ORDER BY COALESCE(unread.unread, 0) > 0 DESC, COALESCE(ranked.created_at, mine.created_at) DESC LIMIT 300`, args: [qa.id, qa.id, qa.id, qa.id, qa.id] })).rows as unknown as Row[]
  const photos = await firstPhotos([qa.id, ...rows.map((row) => str(row.id))])
  return json({ data: {
    profile: personSummary({ id: qa.id, name: qa.name, email: qa.email, city: qa.city, role: qa.role, age: qa.age, status: qa.status, is_test_account: 1, qa_premium: qa.qaPremium ? 1 : 0 }, photos.get(qa.id) ?? null),
    conversations: rows.map((row) => ({
      matchId: str(row.match_id),
      status: str(row.status),
      direction: str(row.status) === 'request' ? (str(row.requested_by) === qa.id ? 'outgoing' : 'incoming') : null,
      other: personSummary({ ...row, status: row.user_status }, photos.get(str(row.id)) ?? null),
      lastMessage: row.last_at ? { body: str(row.last_kind) === 'gift' ? 'Regalo' : str(row.last_body).slice(0, 140), mine: str(row.last_sender) === qa.id, createdAt: iso(row.last_at) } : null,
      unread: num(row.unread),
      createdAt: iso(row.match_created),
    })),
  } })
}

async function qaMatch(qa: UserRow, matchId: string): Promise<MatchRow> {
  const match = (await db.select().from(matches).where(and(eq(matches.id, matchId), or(eq(matches.userAId, qa.id), eq(matches.userBId, qa.id)))).limit(1))[0]
  if (!match) fail(404, 'Conversación no encontrada para este perfil.')
  return match
}

/** El administrador puede seguir escribiendo desde un perfil de prueba aunque la otra persona no haya respondido. */
function threadState(match: MatchRow, qaId: string) {
  if (match.status === 'declined') return { canSend: false, reason: 'La otra persona rechazó la solicitud.' }
  if (match.status === 'request') return { canSend: true, reason: match.requestedBy === qaId ? 'Al escribir de nuevo, la conversación se abre como chat directo.' : 'Responder acepta la solicitud y crea el match.' }
  return { canSend: true, reason: null }
}

/** Convierte una solicitud en conversación activa (si la recibió el perfil, cuenta como aceptarla). */
async function openConversation(match: MatchRow, qa: UserRow): Promise<MatchRow> {
  if (match.status !== 'request') return match
  if (match.requestedBy !== qa.id) await deps?.acceptChatRequest(match, qa)
  else await db.update(matches).set({ status: 'mutual', respondedAt: new Date() }).where(eq(matches.id, match.id))
  return { ...match, status: 'mutual' }
}

function giftState(qa: UserRow, match: MatchRow, other: UserRow | null) {
  if (qa.role !== 'man') return { canGift: false, giftReason: 'Solo los perfiles de hombre envían regalos.' }
  if (!(qa.isTestAccount && qa.qaPremium)) return { canGift: false, giftReason: 'Activa Premium de prueba en este perfil para enviar regalos.' }
  if (!other || other.role !== 'woman' || other.status !== 'active') return { canGift: false, giftReason: 'Esta persona no puede recibir regalos ahora.' }
  if (match.status === 'declined') return { canGift: false, giftReason: 'La otra persona rechazó la conversación.' }
  return { canGift: true, giftReason: null }
}

async function qaThread(qaId: string, matchId: string) {
  const qa = await requireQaUser(qaId)
  const match = await qaMatch(qa, matchId)
  const otherId = match.userAId === qa.id ? match.userBId : match.userAId
  const other = await findUser(otherId)
  const rows = await db.select().from(messages).where(eq(messages.matchId, match.id)).orderBy(messages.createdAt)
  await markRead(`match:${match.id}`)
  const photos = await firstPhotos([otherId])
  return json({ data: {
    matchId: match.id,
    status: match.status,
    direction: match.status === 'request' ? (match.requestedBy === qa.id ? 'outgoing' : 'incoming') : null,
    other: other ? personSummary({ id: other.id, name: other.name, email: other.email, city: other.city, role: other.role, age: other.age, status: other.status, is_test_account: other.isTestAccount ? 1 : 0, qa_premium: other.qaPremium ? 1 : 0 }, photos.get(otherId) ?? null) : null,
    messages: rows.slice(-300).map((message) => ({ id: message.id, body: message.kind === 'gift' ? message.body.replace(/^Te envió un regalo: /, 'Regalo: ') : message.body, kind: message.kind, mine: message.senderId === qa.id, createdAt: message.createdAt.toISOString() })),
    ...threadState(match, qa.id),
    ...giftState(qa, match, other),
  } })
}

function messageText(value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) fail(400, 'Escribe un mensaje.')
  if (text.length > 1000) fail(400, 'El mensaje es demasiado largo.')
  return text
}

async function qaSend(request: Request, qaId: string, matchId: string) {
  const qa = await requireQaUser(qaId)
  let match = await qaMatch(qa, matchId)
  const state = threadState(match, qa.id)
  if (!state.canSend) fail(409, state.reason ?? 'No se puede escribir en esta conversación.')
  const body = await readJson<{ body?: string }>(request)
  const text = messageText(body.body)
  match = await openConversation(match, qa)
  const message = { id: randomUUID(), matchId: match.id, senderId: qa.id, body: text, createdAt: new Date() }
  await db.insert(messages).values(message)
  await markRead(`match:${match.id}`)
  const otherId = match.userAId === qa.id ? match.userBId : match.userAId
  await deps?.notifyUser(otherId, { kind: 'message', actorId: qa.id, matchId: match.id, title: `Nuevo mensaje de ${qa.name}`, body: text.slice(0, 120), store: false })
  return json({ data: { id: message.id, body: text, kind: 'text', mine: true, createdAt: message.createdAt.toISOString(), status: match.status } }, { status: 201 })
}

async function qaGift(request: Request, qaId: string, matchId: string) {
  const qa = await requireQaUser(qaId)
  let match = await qaMatch(qa, matchId)
  if (match.status === 'declined') fail(409, 'La otra persona rechazó la conversación.')
  const body = await readJson<{ giftId?: string }>(request)
  const giftId = String(body.giftId ?? '').trim()
  if (!giftId) fail(400, 'Elige un regalo.')
  if (!deps) fail(503, 'Regalos no disponibles.')
  if (qa.role !== 'man') fail(403, 'Solo los perfiles de hombre pueden enviar regalos.')
  if (!qa.qaPremium) fail(402, 'Activa Premium de prueba en este perfil para enviar regalos.')
  match = await openConversation(match, qa)
  const message = await deps.sendGift(qa, match, giftId)
  await markRead(`match:${match.id}`)
  return json({ data: message }, { status: 201 })
}

/** Personas a las que un perfil de prueba puede escribir: el otro rol, activas o pendientes de pago, y sin bloqueo. */
async function qaContacts(qaId: string, url: URL) {
  const qa = await requireQaUser(qaId)
  const scope = url.searchParams.get('scope') ?? 'real'
  const q = (url.searchParams.get('q') ?? '').trim()
  const targetRole = qa.role === 'man' ? 'woman' : 'man'
  const testFilter = scope === 'real' ? 'AND u.is_test_account = 0' : scope === 'test' ? 'AND u.is_test_account = 1' : ''
  const rows = (await tursoClient.execute({ sql: `SELECT u.id, u.name, u.email, u.city, u.role, u.age, u.status, u.is_test_account, u.qa_premium, u.created_at,
      (SELECT mt.id FROM matches mt WHERE (mt.user_a_id = u.id AND mt.user_b_id = ?) OR (mt.user_b_id = u.id AND mt.user_a_id = ?) LIMIT 1) AS match_id
    FROM users u
    WHERE u.role = ? AND u.status IN ('active', 'pending_payment') AND u.id <> ? ${testFilter}
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?) OR (b.blocker_id = ? AND b.blocked_id = u.id))
      AND (? = '' OR lower(u.name || ' ' || u.email || ' ' || u.city) LIKE ?)
    ORDER BY u.created_at DESC LIMIT 1000`, args: [qa.id, qa.id, targetRole, qa.id, qa.id, qa.id, q, searchArg(q)] })).rows as unknown as Row[]
  const photos = await firstPhotos(rows.map((row) => str(row.id)))
  return json({ data: rows.map((row) => ({ ...personSummary(row, photos.get(str(row.id)) ?? null), matchId: row.match_id ? str(row.match_id) : null })) })
}

/** El perfil de prueba inicia contacto: solicitud de chat (o match directo si la otra persona ya le dio me gusta). */
async function qaStart(request: Request, qaId: string) {
  const qa = await requireQaUser(qaId)
  if (qa.status !== 'active') fail(409, 'Activa este perfil de prueba antes de escribir.')
  const body = await readJson<{ targetUserId?: string; body?: string }>(request)
  const target = await findUser(String(body.targetUserId ?? ''))
  const text = messageText(body.body)
  if (!target || target.id === qa.id || target.status === 'suspended') fail(404, 'Ese perfil no está disponible.')
  if (target.role === qa.role) fail(400, 'Solo puedes escribir a perfiles del otro tipo.')
  const blocked = (await db.select({ id: blocks.id }).from(blocks).where(or(and(eq(blocks.blockerId, qa.id), eq(blocks.blockedId, target.id)), and(eq(blocks.blockerId, target.id), eq(blocks.blockedId, qa.id)))).limit(1))[0]
  if (blocked) fail(409, 'Hay un bloqueo entre estas cuentas.')
  const [userAId, userBId] = qa.id < target.id ? [qa.id, target.id] : [target.id, qa.id]
  const existing = (await db.select().from(matches).where(and(eq(matches.userAId, userAId), eq(matches.userBId, userBId))).limit(1))[0]
  if (existing) {
    const state = threadState(existing, qa.id)
    if (!state.canSend) fail(409, state.reason ?? 'No se puede escribir en esta conversación.')
    const forwarded = new Request(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify({ body: text }) })
    const response = await qaSend(forwarded, qa.id, existing.id)
    const payload = await response.json() as { data: unknown }
    return json({ data: { matchId: existing.id, message: payload.data, created: false } }, { status: 201 })
  }
  const now = new Date()
  await db.insert(swipes).values({ id: randomUUID(), userId: qa.id, targetUserId: target.id, action: 'like', createdAt: now }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like', createdAt: now } })
  // El perfil de prueba abre un chat directo: no hace falta que la otra persona haya escrito o dado me gusta.
  const status = 'mutual'
  const match = (await db.insert(matches).values({ id: randomUUID(), userAId, userBId, status, requestedBy: qa.id, respondedAt: now, createdAt: now }).returning())[0]
  const message = { id: randomUUID(), matchId: match.id, senderId: qa.id, body: text, createdAt: now }
  await db.insert(messages).values(message)
  await markRead(`match:${match.id}`)
  await deps?.notifyUser(target.id, { kind: 'message', actorId: qa.id, matchId: match.id, title: `Nuevo mensaje de ${qa.name}`, body: text.slice(0, 120), store: false })
  return json({ data: { matchId: match.id, status, created: true, message: { id: message.id, body: text, kind: 'text', mine: true, createdAt: now.toISOString() } } }, { status: 201 })
}

async function setQaPremium(request: Request, qaId: string) {
  await requireQaUser(qaId)
  const body = await readJson<{ qaPremium?: boolean }>(request)
  const enabled = body.qaPremium === true
  await db.update(users).set({ qaPremium: enabled, ...(enabled ? { status: 'active' } : {}), updatedAt: new Date() }).where(eq(users.id, qaId))
  return json({ data: { id: qaId, qaPremium: enabled } })
}

async function setQaPremiumForAll(request: Request) {
  const body = await readJson<{ qaPremium?: boolean; role?: string }>(request)
  const enabled = body.qaPremium === true
  const role = body.role === 'man' || body.role === 'woman' ? body.role : null
  const filter = role ? and(eq(users.isTestAccount, true), eq(users.role, role)) : eq(users.isTestAccount, true)
  await db.update(users).set({ qaPremium: enabled, ...(enabled ? { status: 'active' } : {}), updatedAt: new Date() }).where(filter)
  return json({ data: { qaPremium: enabled, role } })
}

/** Usuarios reales por rol (pestaña QA → Reales). */
async function realUsers(url: URL) {
  const role = url.searchParams.get('role') ?? 'all'
  const q = (url.searchParams.get('q') ?? '').trim()
  const rows = (await tursoClient.execute({ sql: `SELECT id, name, email, city, role, age, status, is_test_account, qa_premium FROM users u
    WHERE u.is_test_account = 0 AND u.role IN ('man', 'woman') AND (? = 'all' OR u.role = ?) AND (? = '' OR lower(u.name || ' ' || u.email || ' ' || u.city) LIKE ?)
    ORDER BY u.created_at DESC LIMIT 1000`, args: [role, role, q, searchArg(q)] })).rows as unknown as Row[]
  const counts = (await tursoClient.execute(`SELECT role, COUNT(*) AS total FROM users WHERE is_test_account = 0 AND role IN ('man', 'woman') GROUP BY role`)).rows as unknown as Row[]
  const roleCounts = { all: 0, man: 0, woman: 0 }
  for (const row of counts) { roleCounts.all += num(row.total); roleCounts[str(row.role) as 'man' | 'woman'] = num(row.total) }
  const photos = await firstPhotos(rows.map((row) => str(row.id)))
  return json({ data: rows.map((row) => personSummary(row, photos.get(str(row.id)) ?? null)), roleCounts })
}

/** Pasa una cuenta real a perfil de prueba (o al revés) para operarla desde el panel. */
async function setTestAccount(request: Request, userId: string) {
  const user = await findUser(userId)
  if (!user || (user.role !== 'man' && user.role !== 'woman')) fail(404, 'Usuario no encontrado.')
  const body = await readJson<{ isTestAccount?: boolean }>(request)
  const enabled = body.isTestAccount === true
  await db.update(users).set({ isTestAccount: enabled, ...(enabled ? {} : { qaPremium: false }), updatedAt: new Date() }).where(eq(users.id, userId))
  return json({ data: { id: userId, isTestAccount: enabled } })
}

async function markAllRead(request: Request) {
  const body = await readJson<{ scope?: string }>(request)
  const now = Date.now()
  if (body.scope === 'support') {
    await tursoClient.execute({ sql: `INSERT INTO admin_thread_reads (thread_key, last_read_at, updated_at) SELECT DISTINCT 'support:' || user_id, ?, ? FROM support_messages WHERE 1 ON CONFLICT(thread_key) DO UPDATE SET last_read_at = excluded.last_read_at, updated_at = excluded.updated_at`, args: [now, now] })
  } else if (body.scope === 'qa') {
    await tursoClient.execute({ sql: `INSERT INTO admin_thread_reads (thread_key, last_read_at, updated_at) SELECT 'match:' || mt.id, ?, ? FROM matches mt JOIN users a ON a.id = mt.user_a_id JOIN users b ON b.id = mt.user_b_id WHERE a.is_test_account = 1 OR b.is_test_account = 1 ON CONFLICT(thread_key) DO UPDATE SET last_read_at = excluded.last_read_at, updated_at = excluded.updated_at`, args: [now, now] })
  } else fail(400, 'Indica support o qa.')
  return json({ data: { ok: true } })
}

export async function adminMessagingSummary() {
  const [support, qa] = await Promise.all([supportSummary(), qaSummary()])
  return { support, qa }
}

/** Enruta /api/admin/messaging/*, /api/admin/support/* y /api/admin/qa/*. Devuelve null si no corresponde. */
export async function handleAdminMessaging(request: Request, url: URL): Promise<Response | null> {
  const { pathname } = url
  if (!pathname.startsWith('/api/admin/messaging') && !pathname.startsWith('/api/admin/support') && !pathname.startsWith('/api/admin/qa')) return null
  await requireRole(request, 'admin')
  const method = request.method
  if (pathname === '/api/admin/messaging/summary' && method === 'GET') return json({ data: await adminMessagingSummary() })
  if (pathname === '/api/admin/messaging/read-all' && method === 'POST') return await markAllRead(request)
  if (pathname === '/api/admin/support/conversations' && method === 'GET') return await supportConversations(url)
  const supportPath = pathname.match(/^\/api\/admin\/support\/conversations\/([^/]+)(\/messages)?$/)
  if (supportPath && !supportPath[2] && method === 'GET') return await supportThread(supportPath[1])
  if (supportPath && supportPath[2] && method === 'POST') return await supportReply(request, supportPath[1])
  if (pathname === '/api/admin/qa/profiles' && method === 'GET') return await qaProfiles(url)
  if (pathname === '/api/admin/qa/premium-all' && method === 'POST') return await setQaPremiumForAll(request)
  if (pathname === '/api/admin/qa/real-users' && method === 'GET') return await realUsers(url)
  if (pathname === '/api/admin/qa/gifts' && method === 'GET') return json({ data: deps ? await deps.giftCatalog() : [] })
  const testAccountPath = pathname.match(/^\/api\/admin\/qa\/users\/([^/]+)\/test-account$/)
  if (testAccountPath && method === 'PATCH') return await setTestAccount(request, testAccountPath[1])
  const giftPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/conversations\/([^/]+)\/gifts$/)
  if (giftPath && method === 'POST') return await qaGift(request, giftPath[1], giftPath[2])
  const premiumPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/premium$/)
  if (premiumPath && method === 'PATCH') return await setQaPremium(request, premiumPath[1])
  const conversationsPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/conversations$/)
  if (conversationsPath && method === 'GET') return await qaConversations(conversationsPath[1])
  const threadPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/conversations\/([^/]+)(\/messages)?$/)
  if (threadPath && !threadPath[3] && method === 'GET') return await qaThread(threadPath[1], threadPath[2])
  if (threadPath && threadPath[3] && method === 'POST') return await qaSend(request, threadPath[1], threadPath[2])
  const contactsPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/contacts$/)
  if (contactsPath && method === 'GET') return await qaContacts(contactsPath[1], url)
  const startPath = pathname.match(/^\/api\/admin\/qa\/profiles\/([^/]+)\/start$/)
  if (startPath && method === 'POST') return await qaStart(request, startPath[1])
  return null
}
