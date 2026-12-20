import { and, asc, count, desc, eq, gt, inArray, lt, notInArray, or, sql } from 'drizzle-orm'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import { adminUserReads, appMeta, blocks, giftCatalog, giftCategories, matchReads, matches, messages, notificationLogs, paymentEvents, photoModerationEvents, pushTokens, registrationLeads, safetyReports, subscriptions, supportMessages, swipes, userNotifications, userPhotos, users } from './db/schema'
import { db } from './db/client'
import { ensureRuntimeSchema } from './db/ensure-schema'
import { pushConfigured, sendPushToUser } from './push'
import { hashPassword, verifyPassword } from './auth/password'
import { clearSessionHeaders, getCurrentUser, requireAuth, requireRole, sessionHeaders } from './auth/session'
import { handleStorageRequest, storage } from './storage'
import { mexicanCityValue, searchMexicanCities } from './locations'
import { json, readJson, startApiServer } from './server'
import { runWeeklyNotifications } from './notifications'
import { moderateImage, type PhotoModerationResult } from './moderation'
import { handleSafetyRequest, safetyReportCounts } from './safety'
import { adminMessagingSummary, configureAdminMessaging, handleAdminMessaging } from './admin-messaging'
import { revealsSplitPhone, splitNumberWindowMs, splitPhoneMessageIds, type SenderMessage } from './contact-guard'
import { safetyNotificationsConfigured } from './safety-notify'
import { emailTemplates, sendEmailOnce } from './email'
import { tursoClient } from './db/client'

const allowedRoles = new Set(['man', 'woman'])
const allowedProfileIdentities = new Set(['woman', 'man', 'prefer-not-to-say'])
const photoUrlTtlSeconds = 60 * 60
const minimumProfilePhotos = 3
/** Hombres desde esta edad se registran gratis. Antes era 35: quienes se registraron gratis con 35+ conservan su acceso (plan free_35_plus). */
const freeManAge = 50
const qaPhotoMaxBytes = 15 * 1024 * 1024
const giftCooldownMs = 24 * 60 * 60 * 1000
const registrationDraftLifetimeMs = 30 * 24 * 60 * 60 * 1000
const qaProfileAssets = [
  'female-chef.jpg', 'female-designer.jpg', 'female-entrepreneur.jpg', 'female-gdl.jpg', 'female-hospitality.jpg', 'female-merida.jpg', 'female-photographer.jpg', 'female-puebla.jpg', 'female-student-oaxaca.jpg', 'female-student.jpg', 'female-tourism.jpg',
  'male-architect.jpg', 'male-bank-tijuana.jpg', 'male-cdmx.jpg', 'male-energy-oaxaca.jpg', 'male-finance.jpg', 'male-gdl.jpg', 'male-hotel-merida.jpg', 'male-hotel.jpg', 'male-mty.jpg', 'male-office.jpg', 'male-surgeon-queretaro.jpg', 'male-tech.jpg',
] as const
const imageExtensionTypes: Record<string, string> = {
  apng: 'image/apng', avif: 'image/avif', bmp: 'image/bmp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  jpe: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml',
  svgz: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', webp: 'image/webp',
}

function stripeMode(): string {
  const configuredMode = process.env.STRIPE_MODE?.trim().toLowerCase()
  // Production stays in test mode unless the published Dibot runtime explicitly
  // selects live and supplies a matching live key.
  if (process.env.NODE_ENV === 'production') return configuredMode === 'live' ? 'live' : 'test'
  return configuredMode || 'test'
}

// Live prices are created in the Sugar Stripe account. Keep the product catalog
// stable across Checkout sessions; test mode continues to use inline test prices.
const testStripePriceIds = {
  weekly_49_mxn: 'price_1UaLi0IopLtPDH7NmtGa30jV',
  premium_gifts_199_mxn: 'price_1UaLi0IopLtPDH7NXZWwGzBj',
} as const

const liveStripePriceIds = {
  weekly_49_mxn: 'price_1UaKPYIopLtPDH7NAX57oTkM',
  premium_gifts_199_mxn: 'price_1UaLi1IopLtPDH7NbSqCUFBj',
} as const

function registrationEmailHash(email: string): string {
  const secret = process.env.AUTH_SESSION_SECRET?.trim()
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('Falta AUTH_SESSION_SECRET para proteger el registro pendiente.')
  return createHmac('sha256', secret || 'local-development-only-change-this-secret').update(email).digest('hex')
}

type RegisterBody = { email?: string; password?: string; role?: string; profileIdentity?: string; name?: string; age?: number | string; country?: string; city?: string; bio?: string; acceptedTerms?: boolean; ageConfirmed?: boolean; occupation?: string; salary?: string; economicActivity?: string; notificationsEnabled?: boolean }
type RegistrationDraftData = { step?: number; role?: string; profileIdentity?: string; name?: string; age?: number | string; city?: string; bio?: string; ageConfirmed?: boolean; occupation?: string; salary?: string }
type UserRow = typeof users.$inferSelect

function text(value: unknown, field: string, max = 500): string {
  const result = String(value ?? '').trim()
  if (!result) throw new Error(`${field} es obligatorio.`)
  if (result.length > max) throw new Error(`${field} es demasiado largo.`)
  return result
}

function optionalText(value: unknown, max = 500): string | null {
  const result = String(value ?? '').trim()
  return result ? result.slice(0, max) : null
}

function ageValue(value: unknown): number {
  const age = Number(value)
  if (!Number.isInteger(age) || age < 18 || age > 99) throw new Error('La edad debe estar entre 18 y 99 años.')
  return age
}

function emailValue(value: unknown): string {
  const email = text(value, 'El correo', 160).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Escribe un correo válido.')
  return email
}

function profileImageContentType(file: File): string | null {
  const contentType = file.type.trim().toLowerCase()
  if (contentType.startsWith('image/')) return contentType
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  return imageExtensionTypes[extension] ?? null
}

function isoDate(value: Date | null | undefined): string | null { return value ? value.toISOString() : null }

/** Datos que cualquier otro usuario puede ver. No incluye correo ni datos de cuenta. */
function publicUser(user: UserRow) {
  return { id: user.id, role: user.role, profileIdentity: user.profileIdentity, name: user.name, age: user.age, country: user.country, city: user.city, bio: user.bio }
}

/** Datos visibles solo para el propio usuario. */
function ownUser(user: UserRow) {
  return { ...publicUser(user), email: user.email, status: user.status, plan: user.plan, paidAt: isoDate(user.paidAt), weeklyAccessUntil: isoDate(weeklyAccessUntil(user)), premiumUntil: isoDate(user.premiumUntil), occupation: user.occupation, salary: user.salary, economicActivity: user.economicActivity, notificationsEnabled: user.notificationsEnabled, createdAt: isoDate(user.createdAt), ...(user.isTestAccount ? { qaPremium: user.qaPremium } : {}) }
}

function isActive(user: UserRow): boolean { return user.status === 'active' }

function isFreeAdultMan(user: UserRow): boolean { return user.role === 'man' && (user.age >= freeManAge || user.plan === 'free_35_plus' || user.plan === 'free_50_plus') }
function weeklyAccessUntil(user: UserRow, mode = stripeMode()): Date | null {
  return mode === 'live' ? user.weeklyAccessLiveUntil ?? null : user.weeklyAccessTestUntil ?? null
}
function requiresPayment(user: UserRow): boolean {
  if (isFreeAdultMan(user) || hasQaPremium(user)) return false
  const weeklyUntil = weeklyAccessUntil(user)
  const expiredWeeklyPass = user.role === 'man' && !isFreeAdultMan(user) && Boolean(weeklyUntil && weeklyUntil.getTime() <= Date.now())
  return !isActive(user) || expiredWeeklyPass
}
function hasFreeDiscoveryLimit(user: UserRow): boolean {
  return user.role === 'woman' || (user.role === 'man' && !isFreeAdultMan(user))
}

async function userSwipeCount(userId: string): Promise<number> {
  return Number((await db.select({ value: count() }).from(swipes).where(eq(swipes.userId, userId)))[0]?.value ?? 0)
}

/** Hombres menores de 50 sin plan: al entrar ven la oferta de Sugar Premium ($199). */
async function immediateOffer(user: UserRow): Promise<OfferPayload | null> {
  if (user.role !== 'man' || isFreeAdultMan(user) || await hasWeeklyAccess(user)) return null
  void remindPayment(user, 'premium_gifts')
  return offerResponse('premium_gifts')
}

/** Correo recordatorio de pago, como máximo uno cada 3 días por persona. */
async function remindPayment(user: UserRow, kind: 'weekly_access' | 'premium_gifts') {
  if (!user.notificationsEnabled || user.isTestAccount) return
  const bucket = Math.floor(Date.now() / (3 * 24 * 60 * 60 * 1000))
  await sendEmailOnce(user.id, user.email, 'email_payment_reminder', String(bucket), emailTemplates.paymentReminder(user.name, kind))
}

type OfferPayload = ReturnType<typeof offerResponse>

function offerResponse(kind: 'weekly_access' | 'premium_gifts' = 'weekly_access') {
  return kind === 'premium_gifts'
    ? { regularPriceMxn: 199, launchPriceMxn: 199, currency: 'MXN', message: 'Sugar Premium cuesta $199.00 MXN cada 30 días e incluye chat y perfiles ilimitados, regalos y compartir o recibir WhatsApp y teléfono.', paymentMethods: ['card'], recurring: true, billingPeriod: '30 días' as const, billingInterval: '30days' as const, kind }
    : { regularPriceMxn: 49, launchPriceMxn: 49, currency: 'MXN', message: 'El Paquete semanal cuesta $49.00 MXN por 7 días e incluye chat ilimitado y acceso a todos los perfiles. Se renueva automáticamente cada semana; cancela cuando quieras.', paymentMethods: ['card'], recurring: true, billingPeriod: 'semana' as const, billingInterval: 'week' as const, kind }
}

function paymentRequiredResponse(kind: 'weekly_access' | 'premium_gifts' = 'weekly_access', message?: string) {
  const offer = offerResponse(kind)
  return json({ error: 'PAYMENT_REQUIRED', offer: message ? { ...offer, message } : offer }, { status: 402 })
}

async function hasActivePlan(userId: string, plans: string[], mode = stripeMode()): Promise<boolean> {
  const active = (await db.select({ id: subscriptions.id }).from(subscriptions).where(and(
    eq(subscriptions.userId, userId), eq(subscriptions.provider, 'stripe'), eq(subscriptions.stripeMode, mode), eq(subscriptions.status, 'active'), inArray(subscriptions.plan, plans),
  )).limit(1))[0]
  return Boolean(active)
}

async function hasWeeklyAccess(user: UserRow): Promise<boolean> {
  if (isFreeAdultMan(user) || hasQaPremium(user)) return true
  return await hasPremiumGiftAccess(user) || await hasPaidWeeklyAccess(user)
}

async function hasPaidWeeklyAccess(user: UserRow): Promise<boolean> {
  const until = weeklyAccessUntil(user)
  if (until && until.getTime() > Date.now()) return true
  return hasActivePlan(user.id, ['weekly_49_mxn', 'launch_49_mxn'])
}

/** Cuentas QA con Premium de prueba activado por el administrador: todo sin pagar. */
function hasQaPremium(user: UserRow): boolean { return user.isTestAccount && user.qaPremium }

async function hasPremiumGiftAccess(user: UserRow): Promise<boolean> {
  if (hasQaPremium(user)) return true
  return hasActivePlan(user.id, ['premium_gifts_199_mxn'])
}

async function grantWeeklyAccess(userId: string, paidAt: Date, mode = stripeMode()) {
  const user = await findUser(userId)
  if (!user) return
  const weeklyUntil = new Date(paidAt.getTime() + 7 * 24 * 60 * 60 * 1000)
  await db.update(users).set({ status: 'active', plan: 'weekly_49_mxn', paidAt, weeklyAccessUntil: weeklyUntil, ...(mode === 'live' ? { weeklyAccessLiveUntil: weeklyUntil } : { weeklyAccessTestUntil: weeklyUntil }), updatedAt: paidAt }).where(eq(users.id, userId))
}

async function grantPremiumAccess(userId: string, paidAt: Date, periodEnd: Date | null = null) {
  await db.update(users).set({ status: 'active', plan: 'premium_gifts_199_mxn', paidAt, premiumUntil: periodEnd ?? new Date(paidAt.getTime() + 30 * 24 * 60 * 60 * 1000), updatedAt: paidAt }).where(eq(users.id, userId))
}

function containsPhoneNumber(value: string): boolean {
  if (/(?:\+?\d[\s().-]*){8,15}/.test(value)) return true
  const numberWords = new Set(['cero', 'uno', 'una', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintiun', 'veintiuna', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa', 'cien', 'ciento'])
  const numberConnectors = new Set(['y', 'guion', 'punto'])
  const words = value.toLocaleLowerCase('es-MX').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+/g) ?? []
  let run = 0
  for (const word of words) {
    if (numberWords.has(word)) { run += 1; if (run >= 8) return true }
    else if (run > 0 && numberConnectors.has(word)) continue
    else run = 0
  }
  return false
}

function containsContactInfo(value: string): boolean {
  return containsPhoneNumber(value) || /(?:https?:\/\/)?(?:wa\.me|(?:www\.)?(?:api\.)?whatsapp\.com|chat\.whatsapp\.com)\b/i.test(value)
}

/** Normaliza dígitos raros (𝟑, ３, 3️⃣) para que no sirvan para esconder un teléfono. */
function normalizeDigits(value: string): string {
  return value.normalize('NFKC').replace(/[\uFE0F\u20E3]/g, '')
}

const spokenDigits: Record<string, number> = { cero: 1, uno: 1, una: 1, un: 1, dos: 1, tres: 1, cuatro: 1, cinco: 1, seis: 1, siete: 1, ocho: 1, nueve: 1, diez: 2, once: 2, doce: 2, trece: 2, catorce: 2, quince: 2, veinte: 2, treinta: 2, cuarenta: 2, cincuenta: 2, sesenta: 2, setenta: 2, ochenta: 2, noventa: 2, cien: 3, ciento: 3 }

/** Teléfono escrito mezclando números y palabras ("33 cinco 1 2…") en textos de perfil. */
function containsMixedPhone(value: string): boolean {
  const tokens = normalizeDigits(value).toLocaleLowerCase('es-MX').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/\d+|[a-z]+/g) ?? []
  let digits = 0
  for (const token of tokens) {
    if (/^\d+$/.test(token)) digits += token.length
    else if (token in spokenDigits) digits += spokenDigits[token]
    else if (token.startsWith('veinti') || token.startsWith('dieci')) digits += 2
    else if (['y', 'guion', 'punto', 'mas', 'lada'].includes(token)) continue
    else digits = 0
    if (digits >= 8) return true
  }
  return false
}

/** Redes y mensajería en la biografía (Instagram, Telegram, Snapchat, Facebook, @usuario). */
function containsSocialHandle(value: string): boolean {
  const text = normalizeDigits(value).toLocaleLowerCase('es-MX')
  return /(?:^|[^a-z0-9])(?:ig|insta|instagram|telegram|telegrm|tg|snap|snapchat|facebook|fb|tiktok|onlyfans|whats|whatsapp|wsp|wpp|wasap|watsap)\s*[:=@-]\s*\S+/.test(text)
    || /(?:^|\s)@[a-z0-9._]{3,}/.test(text)
    || /(?:t\.me|instagram\.com|facebook\.com|snapchat\.com|tiktok\.com|onlyfans\.com)\//.test(text)
}

/** Datos de contacto en textos del perfil (biografía, nombre, ocupación). */
function profileTextHasContact(value: string | null | undefined): boolean {
  if (!value) return false
  const normalized = normalizeDigits(value)
  return containsContactInfo(normalized) || containsMixedPhone(normalized) || containsSocialHandle(normalized)
}

const profileContactMessage = 'No puedes poner tu teléfono, WhatsApp o redes sociales en tu perfil. Para compartir tu contacto activa Sugar Premium por $199.00 MXN cada 30 días.'

/** Oculta el contacto en biografías para quien no tiene Premium. */
function maskProfileText(value: string): string {
  if (!profileTextHasContact(value)) return value
  const masked = normalizeDigits(value)
    .replace(/(?:\+?\d[\s().\-/]*){4,}/g, '[contacto oculto] ')
    .replace(/(?:https?:\/\/)?(?:wa\.me|t\.me|(?:www\.)?(?:api\.)?whatsapp\.com|instagram\.com|facebook\.com|snapchat\.com|tiktok\.com|onlyfans\.com)\S*/gi, '[contacto oculto]')
    .replace(/(^|\s)@[a-z0-9._]{3,}/gi, '$1[contacto oculto]')
    .replace(/((?:^|[^a-z0-9])(?:ig|insta|instagram|telegram|tg|snap|snapchat|facebook|fb|tiktok|onlyfans|whats|whatsapp|wsp|wpp|wasap|watsap)\s*[:=@-]\s*)\S+/gi, '$1[contacto oculto]')
  return profileTextHasContact(masked) ? 'Contacto oculto. Sugar Premium permite compartir y ver WhatsApp o teléfono.' : masked
}

const viewerPremiumCache = new Map<string, { value: boolean; expiresAt: number }>()
async function viewerHasPremium(viewer?: UserRow): Promise<boolean> {
  if (!viewer) return false
  const cached = viewerPremiumCache.get(viewer.id)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const value = await hasPremiumGiftAccess(viewer)
  if (viewerPremiumCache.size > 5000) viewerPremiumCache.clear()
  viewerPremiumCache.set(viewer.id, { value, expiresAt: Date.now() + 60_000 })
  return value
}

async function recentMessagesFromSender(matchId: string, senderId: string): Promise<SenderMessage[]> {
  return await db.select({ senderId: messages.senderId, body: messages.body, createdAt: messages.createdAt }).from(messages)
    .where(and(eq(messages.matchId, matchId), eq(messages.senderId, senderId), gt(messages.createdAt, new Date(Date.now() - splitNumberWindowMs))))
    .orderBy(desc(messages.createdAt)).limit(12)
}

function adminUser() { return { id: 'admin', email: process.env.ADMIN_EMAIL?.trim() || 'admin', role: 'admin', profileIdentity: null, name: 'Administrador', age: 0, country: '', city: '', bio: '', status: 'admin', createdAt: null } }

async function findUser(id: string) { return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0] ?? null }
async function findUserByEmail(email: string) { return (await db.select().from(users).where(eq(users.email, email)).limit(1))[0] ?? null }

async function photoUrl(fileKey: string): Promise<string> {
  return /^https?:\/\//i.test(fileKey) || fileKey.startsWith('/profiles/') ? fileKey : await storage.getUrl(fileKey, photoUrlTtlSeconds)
}

/** Las fotos pendientes siguen visibles en perfiles completos; la revisión administrativa se mantiene. */
async function photosFor(userId: string, approvedOnly = false) {
  const filter = approvedOnly
    ? and(eq(userPhotos.userId, userId), eq(userPhotos.moderationStatus, 'approved'))
    : and(eq(userPhotos.userId, userId), sql`${userPhotos.moderationStatus} <> 'rejected'`)
  const photos = await db.select().from(userPhotos).where(filter).orderBy(asc(userPhotos.position))
  return await Promise.all(photos.map(async (photo) => ({ id: photo.id, position: photo.position, approved: photo.approved, moderationStatus: photo.moderationStatus, moderationReason: photo.moderationReason, url: await photoUrl(photo.fileKey) })))
}

/** Convierte el salario escrito por el hombre en un rango mensual. Nunca se envía el monto exacto. */
function salaryRange(value: string | null): string | null {
  if (!value) return null
  const digits = value.replace(/[^0-9]/g, '')
  if (!digits) return null
  const amount = Number(digits)
  const formatMxn = (value: number) => `$${value.toLocaleString('es-MX')} MXN`
  if (amount < 15_000) return `Menos de ${formatMxn(15_000)} al mes`
  if (amount < 30_000) return `De ${formatMxn(15_000)} a ${formatMxn(30_000)} al mes`
  if (amount < 50_000) return `De ${formatMxn(30_000)} a ${formatMxn(50_000)} al mes`
  if (amount < 80_000) return `De ${formatMxn(50_000)} a ${formatMxn(80_000)} al mes`
  if (amount < 120_000) return `De ${formatMxn(80_000)} a ${formatMxn(120_000)} al mes`
  return `Más de ${formatMxn(120_000)} al mes`
}

async function profileWithPhotos(user: UserRow, viewer?: UserRow) {
  // Las mujeres ven el trabajo y el salario de los hombres al explorar y en sus matches.
  // Ella solo recibe el trabajo y un rango de salario; el monto exacto y la actividad económica no salen del servidor.
  const professional = viewer?.role === 'woman' && user.role === 'man' ? { occupation: user.occupation, salaryRange: salaryRange(user.salary) } : {}
  // QA conserva fotos pendientes para poder probar Descubrir; las cuentas reales
  // solo publican fotos aprobadas por la moderación automática.
  const photos = await photosFor(user.id, !user.isTestAccount)
  const base = publicUser(user)
  if (profileTextHasContact(user.bio) && !(await viewerHasPremium(viewer))) base.bio = maskProfileText(user.bio ?? '')
  return { ...base, ...professional, photos, demoProfile: photos.some((photo) => photo.url.startsWith('/profiles/')) }
}

async function ownProfileWithPhotos(user: UserRow) {
  return { ...ownUser(user), photos: await photosFor(user.id), premiumGifts: await hasPremiumGiftAccess(user) }
}

/** Usuarios con los que hay bloqueo en cualquier dirección. */
async function blockedUserIds(userId: string): Promise<string[]> {
  const rows = await db.select().from(blocks).where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)))
  return rows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId))
}

async function currentDbUser(request: Request) {
  const session = await getCurrentUser(request)
  if (!session || session.userId === 'admin') return null
  return await findUser(session.userId)
}

/** Usuario autenticado que puede usar las funciones de citas. */
async function usableUser(request: Request): Promise<UserRow> {
  const session = await requireAuth(request)
  if (session.userId === 'admin') throw json({ error: 'Esta acción no está disponible para el administrador.' }, { status: 400 })
  const user = await findUser(session.userId)
  if (!user) throw json({ error: 'Usuario no encontrado.' }, { status: 404 })
  if (user.status === 'suspended') throw json({ error: 'Tu cuenta está suspendida. Contacta a soporte.' }, { status: 403 })
  return user
}

function orderedPair(a: string, b: string): [string, string] { return a < b ? [a, b] : [b, a] }

async function matchForUser(matchId: string, userId: string) {
  return (await db.select().from(matches).where(and(eq(matches.id, matchId), or(eq(matches.userAId, userId), eq(matches.userBId, userId)))).limit(1))[0] ?? null
}

/**
 * Perfiles para Descubrir. Solo filtra por género (el otro rol), estado activo,
 * bloqueos y fotos publicables. Ya no filtra por ciudad ni por país: todos ven a todos.
 * Con includeDecided = true recicla perfiles ya vistos para que Descubrir nunca quede vacío.
 */
async function activeProfileRows(viewer: UserRow, includeDecided = false, extraExcludedIds: string[] = [], scope: 'real' | 'test' | 'all' = 'all', limit = 80) {
  const targetRole = viewer.role === 'man' ? 'woman' : 'man'
  const [decisions, blockedIds, ownMatches] = await Promise.all([
    includeDecided ? Promise.resolve([] as Array<{ targetUserId: string }>) : db.select({ targetUserId: swipes.targetUserId }).from(swipes).where(eq(swipes.userId, viewer.id)),
    blockedUserIds(viewer.id),
    db.select({ userAId: matches.userAId, userBId: matches.userBId }).from(matches).where(or(eq(matches.userAId, viewer.id), eq(matches.userBId, viewer.id))),
  ])
  // Quien ya es match o tiene una solicitud abierta no vuelve a salir en Descubrir.
  const matchedIds = ownMatches.map((match) => (match.userAId === viewer.id ? match.userBId : match.userAId))
  const excludedIds = [...new Set([...decisions.map(({ targetUserId }) => targetUserId), ...blockedIds, ...matchedIds, ...extraExcludedIds])]
  const filters = [eq(users.status, 'active'), eq(users.role, targetRole), sql`${users.id} <> ${viewer.id}`]
  if (excludedIds.length) filters.push(notInArray(users.id, excludedIds))
  if (scope !== 'all') filters.push(eq(users.isTestAccount, scope === 'test'))
  const rows = await db.select().from(users).where(and(...filters)).orderBy(sql`RANDOM()`).limit(limit)
  if (!rows.length) return []
  // Un solo conteo agrupado en lugar de una consulta por perfil.
  const photoCounts = await db.select({
    userId: userPhotos.userId,
    approved: sql<number>`sum(case when ${userPhotos.moderationStatus} = 'approved' then 1 else 0 end)`,
    visible: sql<number>`sum(case when ${userPhotos.moderationStatus} <> 'rejected' then 1 else 0 end)`,
  }).from(userPhotos).where(inArray(userPhotos.userId, rows.map((row) => row.id))).groupBy(userPhotos.userId)
  const countsByUser = new Map(photoCounts.map((row) => [row.userId, row]))
  // Usuarios reales: solo con 3 fotos aprobadas. Cuentas de prueba: fotos no rechazadas.
  const ready = rows.filter((row) => {
    const counts = countsByUser.get(row.id)
    return Number(row.isTestAccount ? counts?.visible : counts?.approved) >= minimumProfilePhotos
  })
  return await Promise.all(ready.map((row) => profileWithPhotos(row, viewer)))
}

async function register(request: Request) {
  const body = await readJson<RegisterBody>(request)
  const email = emailValue(body.email)
  const password = text(body.password, 'La contraseña', 200)
  if (password.length < 8) throw new Error('Usa una contraseña de al menos 8 caracteres.')
  const role = text(body.role, 'El tipo de perfil')
  if (!allowedRoles.has(role)) throw new Error('El tipo de perfil no es válido.')
  if (body.acceptedTerms !== true) return json({ error: 'Debes aceptar los Términos y la Política de privacidad para crear tu cuenta.' }, { status: 400 })
  const profileIdentity = body.profileIdentity === undefined ? role : text(body.profileIdentity, 'La identificación del perfil', 32)
  if (!allowedProfileIdentities.has(profileIdentity)) throw new Error('La identificación del perfil no es válida.')
  let age: number
  try {
    age = ageValue(body.age)
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'La edad debe estar entre 18 y 99 años.' }, { status: 400 })
  }
  if (body.ageConfirmed !== true) return json({ error: 'Debes confirmar que tienes 18 años o más.' }, { status: 400 })
  const name = text(body.name, 'El nombre', 120)
  const country = 'México'
  const city = mexicanCityValue(body.city)
  const occupation = role === 'man' ? text(body.occupation, 'La ocupación', 160) : optionalText(body.occupation, 160)
  const salary = role === 'man' ? text(body.salary, 'El salario', 120) : optionalText(body.salary, 120)
  const economicActivity = optionalText(body.economicActivity, 500)
  if ([body.bio, name, occupation, economicActivity].some((value) => typeof value === 'string' && profileTextHasContact(value))) return json({ error: profileContactMessage }, { status: 400 })
  if (await findUserByEmail(email)) return json({ error: 'Ese correo ya está registrado. Inicia sesión para continuar.' }, { status: 409 })
  const pendingDraft = (await db.select().from(registrationLeads).where(eq(registrationLeads.emailHash, registrationEmailHash(email))).limit(1))[0]
  if (pendingDraft?.passwordHash && !(await verifyPassword(password, pendingDraft.passwordHash))) return json({ error: 'La contraseña no coincide con el registro pendiente. Inicia sesión para retomarlo.' }, { status: 401 })
  const now = new Date()
  const id = randomUUID()
  const freeAdultMan = role === 'man' && age >= freeManAge
  const activeAtSignup = role === 'woman' || freeAdultMan
  const status = activeAtSignup ? 'active' : 'pending_payment'
  await db.insert(users).values({ id, email, passwordHash: await hashPassword(password), role, profileIdentity, name, age, country, city, bio: optionalText(body.bio, 600) ?? '', occupation, salary, economicActivity, status, plan: freeAdultMan ? 'free_50_plus' : null, termsAcceptedAt: now, createdAt: now, updatedAt: now, paidAt: freeAdultMan ? now : null })
  await db.delete(registrationLeads).where(eq(registrationLeads.emailHash, registrationEmailHash(email))).catch(() => undefined)
  const user = await findUser(id)
  if (!user) throw new Error('No se pudo crear el usuario.')
  void sendEmailOnce(user.id, user.email, 'email_welcome', 'once', emailTemplates.welcome(user.name, role === 'man' && !freeAdultMan))
  return new Response(JSON.stringify({ data: { user: await ownProfileWithPhotos(user), requiresPayment: requiresPayment(user), offer: await immediateOffer(user) } }), { status: 201, headers: new Headers([...sessionHeaders({ userId: user.id, role: user.role, email: user.email, name: user.name }).entries(), ['content-type', 'application/json; charset=utf-8']]) })
}

async function checkEmail(request: Request) {
  const body = await readJson<{ email?: string }>(request)
  const email = emailValue(body.email)
  const exists = Boolean(await findUserByEmail(email))
  let hasDraft = false
  if (!exists) {
    const now = new Date()
    const emailHash = registrationEmailHash(email)
    let pending: { passwordHash: string | null; lastSeenAt: Date } | undefined = (await db.select({ passwordHash: registrationLeads.passwordHash, lastSeenAt: registrationLeads.lastSeenAt }).from(registrationLeads).where(eq(registrationLeads.emailHash, emailHash)).limit(1))[0]
    if (pending?.passwordHash && now.getTime() - pending.lastSeenAt.getTime() > registrationDraftLifetimeMs) {
      await db.delete(registrationLeads).where(eq(registrationLeads.emailHash, emailHash))
      pending = undefined
    }
    hasDraft = Boolean(pending?.passwordHash)
    await db.insert(registrationLeads).values({ emailHash, startedAt: now, lastSeenAt: now }).onConflictDoUpdate({ target: registrationLeads.emailHash, set: { lastSeenAt: now } })
  }
  return json({ data: { available: !exists && !hasDraft, resumeRegistration: !exists && hasDraft } })
}

function sanitizeRegistrationDraft(value: RegistrationDraftData | undefined) {
  if (!value) return null
  const numericStep = Number(value.step ?? 0)
  const age = value.age === undefined || value.age === '' ? null : Number(value.age)
  const role = value.role && allowedRoles.has(value.role) ? value.role : null
  const profileIdentity = value.profileIdentity && allowedProfileIdentities.has(value.profileIdentity) ? value.profileIdentity : null
  const city = value.city?.trim() ? mexicanCityValue(value.city) : null
  return {
    step: Number.isInteger(numericStep) ? Math.max(0, Math.min(4, numericStep)) : 0,
    role,
    profileIdentity,
    name: optionalText(value.name, 120),
    age: age !== null && Number.isInteger(age) && age >= 18 && age <= 99 ? age : null,
    city,
    bio: optionalText(value.bio, 600),
    ageConfirmed: value.ageConfirmed === true,
    occupation: optionalText(value.occupation, 160),
    salary: optionalText(value.salary, 120),
  }
}

async function saveRegistrationDraft(request: Request) {
  const body = await readJson<{ email?: string; password?: string; acceptedTerms?: boolean; draft?: RegistrationDraftData }>(request)
  const email = emailValue(body.email)
  const password = text(body.password, 'La contraseña', 200)
  if (password.length < 8) return json({ error: 'Usa una contraseña de al menos 8 caracteres.' }, { status: 400 })
  if (body.acceptedTerms !== true) return json({ error: 'Debes aceptar los Términos y la Política de privacidad para continuar.' }, { status: 400 })
  if (await findUserByEmail(email)) return json({ error: 'Ese correo ya está registrado. Inicia sesión.' }, { status: 409 })

  const emailHash = registrationEmailHash(email)
  const now = new Date()
  let existing: typeof registrationLeads.$inferSelect | undefined = (await db.select().from(registrationLeads).where(eq(registrationLeads.emailHash, emailHash)).limit(1))[0]
  if (existing?.passwordHash && now.getTime() - existing.lastSeenAt.getTime() > registrationDraftLifetimeMs) {
    await db.delete(registrationLeads).where(eq(registrationLeads.emailHash, emailHash))
    existing = undefined
  }
  if (existing?.passwordHash && !(await verifyPassword(password, existing.passwordHash))) return json({ error: 'La contraseña no coincide con el registro pendiente. Inicia sesión con la contraseña que elegiste.' }, { status: 401 })

  const draft = sanitizeRegistrationDraft(body.draft)
  const passwordHash = existing?.passwordHash ?? await hashPassword(password)
  const draftJson = draft ? JSON.stringify(draft) : existing?.draftJson ?? null
  await db.insert(registrationLeads).values({ emailHash, startedAt: existing?.startedAt ?? now, lastSeenAt: now, passwordHash, acceptedTerms: true, draftJson }).onConflictDoUpdate({
    target: registrationLeads.emailHash,
    set: { lastSeenAt: now, passwordHash, acceptedTerms: true, draftJson },
  })
  return json({ data: { saved: true } })
}

async function login(request: Request, admin = false) {
  const body = await readJson<{ email?: string; password?: string }>(request)
  const email = emailValue(body.email)
  const password = text(body.password, 'La contraseña', 200)
  if (admin) {
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
    const adminHash = process.env.ADMIN_PASSWORD_HASH?.trim()
    const adminPassword = process.env.ADMIN_PASSWORD?.trim()
    if (!adminEmail || adminEmail !== email || (!adminHash && !adminPassword)) return json({ error: 'Credenciales de administrador incorrectas.' }, { status: 401 })
    const valid = adminHash ? await verifyPassword(password, adminHash) : password === adminPassword
    if (!valid) return json({ error: 'Credenciales de administrador incorrectas.' }, { status: 401 })
    return new Response(JSON.stringify({ data: { user: adminUser() } }), { headers: new Headers([...sessionHeaders({ userId: 'admin', role: 'admin', email, name: 'Administrador' }).entries(), ['content-type', 'application/json; charset=utf-8']]) })
  }
  const user = await findUserByEmail(email)
  if (!user) console.error('[auth] login: usuario no encontrado')
  if (!user) {
    let draft: typeof registrationLeads.$inferSelect | undefined = (await db.select().from(registrationLeads).where(eq(registrationLeads.emailHash, registrationEmailHash(email))).limit(1))[0]
    if (draft?.passwordHash && Date.now() - draft.lastSeenAt.getTime() > registrationDraftLifetimeMs) {
      await db.delete(registrationLeads).where(eq(registrationLeads.emailHash, draft.emailHash))
      draft = undefined
    }
    if (draft && !draft.passwordHash && password.length >= 8) {
      // Earlier releases recorded only that signup had started. Adopt the password
      // supplied at resume time so those users can recover their unfinished flow.
      const passwordHash = await hashPassword(password)
      await db.update(registrationLeads).set({ passwordHash, acceptedTerms: true, lastSeenAt: new Date() }).where(eq(registrationLeads.emailHash, draft.emailHash))
      return json({ data: { user: null }, resumeRegistration: true, acceptedTerms: true, draft: null })
    }
    if (draft?.passwordHash && draft.acceptedTerms && await verifyPassword(password, draft.passwordHash)) {
      let draftData: ReturnType<typeof sanitizeRegistrationDraft>
      try { draftData = draft.draftJson ? sanitizeRegistrationDraft(JSON.parse(draft.draftJson) as RegistrationDraftData) : null } catch { draftData = null }
      return json({ data: { user: null }, resumeRegistration: true, acceptedTerms: true, draft: draftData })
    }
    return json({ error: 'Correo o contraseña incorrectos.' }, { status: 401 })
  }
  if (!(await verifyPassword(password, user.passwordHash))) return json({ error: 'Correo o contraseña incorrectos.' }, { status: 401 })
  return new Response(JSON.stringify({ data: { user: await ownProfileWithPhotos(user), requiresPayment: requiresPayment(user), offer: await immediateOffer(user) } }), { headers: new Headers([...sessionHeaders({ userId: user.id, role: user.role, email: user.email, name: user.name }).entries(), ['content-type', 'application/json; charset=utf-8']]) })
}

async function updateProfile(request: Request) {
  const session = await requireAuth(request)
  if (session.userId === 'admin') return json({ data: adminUser() })
  const current = await findUser(session.userId)
  if (!current) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const body = await readJson<Partial<RegisterBody>>(request)
  if (current.role === 'man' && ((body.occupation !== undefined && !optionalText(body.occupation, 160)) || (body.salary !== undefined && !optionalText(body.salary, 120)))) return json({ error: 'Completa tu ocupación y tu salario.' }, { status: 400 })
  const profileIdentity = body.profileIdentity === undefined ? current.profileIdentity : optionalText(body.profileIdentity, 32)
  if (profileIdentity !== null && !allowedProfileIdentities.has(profileIdentity)) return json({ error: 'La identificación del perfil no es válida.' }, { status: 400 })
  // Teléfono, WhatsApp o redes en el perfil: solo con Sugar Premium ($199).
  const profileTexts = [body.bio, body.name, body.occupation, body.economicActivity].filter((value): value is string => typeof value === 'string')
  if (profileTexts.some((value) => profileTextHasContact(value)) && !await hasPremiumGiftAccess(current)) return paymentRequiredResponse('premium_gifts', profileContactMessage)
  await db.update(users).set({ occupation: body.occupation === undefined ? current.occupation : optionalText(body.occupation, 160), salary: body.salary === undefined ? current.salary : optionalText(body.salary, 120), economicActivity: body.economicActivity === undefined ? current.economicActivity : optionalText(body.economicActivity, 500), name: body.name === undefined ? current.name : text(body.name, 'El nombre', 120), age: body.age === undefined ? current.age : ageValue(body.age), country: 'México', city: body.city === undefined ? current.city : mexicanCityValue(body.city), bio: body.bio === undefined ? current.bio : optionalText(body.bio, 600) ?? '', profileIdentity, notificationsEnabled: body.notificationsEnabled === undefined ? current.notificationsEnabled : Boolean(body.notificationsEnabled), updatedAt: new Date() }).where(eq(users.id, current.id))
  const updated = await findUser(current.id)
  return json({ data: updated ? await ownProfileWithPhotos(updated) : null })
}

async function storeModerationEvent(photoId: string, userId: string, decision: PhotoModerationResult, createdAt = new Date()) {
  await db.insert(photoModerationEvents).values({
    id: randomUUID(),
    photoId,
    userId,
    status: decision.status,
    provider: decision.provider,
    reason: decision.reason,
    payload: decision.payload,
    createdAt,
  })
}

function moderationPhotoFields(decision: PhotoModerationResult, now: Date) {
  return {
    approved: decision.status === 'approved',
    moderationStatus: decision.status,
    moderationProvider: decision.provider,
    moderationReason: decision.reason,
    moderationPayload: decision.payload,
    moderationCheckedAt: now,
    moderationReviewedAt: decision.status === 'review' ? null : now,
  }
}

async function replacePhoto(request: Request, positionValue: string) {
  const session = await requireAuth(request)
  if (session.userId === 'admin') return json({ error: 'El administrador no tiene fotos de perfil.' }, { status: 400 })
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const position = Number(positionValue)
  if (!Number.isInteger(position) || position < 0 || position > 2) return json({ error: 'La posición de la foto no es válida.' }, { status: 400 })
  const form = await request.formData()
  const file = form.get('photo')
  if (!(file instanceof File)) return json({ error: 'Selecciona una imagen.' }, { status: 400 })
  const contentType = profileImageContentType(file)
  if (!contentType) return json({ error: 'Solo puedes seleccionar imágenes.' }, { status: 400 })
  const extension = (file.name.includes('.') ? file.name.split('.').at(-1) : contentType.split('/').at(-1))?.replace(/[^a-z0-9]/gi, '') || 'img'
  const key = `profiles/${user.id}/${position}-${randomUUID()}.${extension}`
  let saved: Awaited<ReturnType<typeof storage.upload>> | null = null
  try {
    const body = await file.arrayBuffer()
    const decision = await moderateImage(body, contentType)
    if (decision.status === 'rejected') return json({ error: 'PHOTO_REJECTED', message: decision.reason ?? 'La imagen fue rechazada por contenido no permitido.' }, { status: 422 })
    saved = await storage.upload({ body, fileName: file.name, contentType, visibility: 'private', key, thumbnail: true })
    const oldPhoto = (await db.select().from(userPhotos).where(and(eq(userPhotos.userId, user.id), eq(userPhotos.position, position))).limit(1))[0]
    const now = new Date()
    const photoId = oldPhoto?.id ?? randomUUID()
    if (oldPhoto) await db.update(userPhotos).set({ fileKey: saved.key, ...moderationPhotoFields(decision, now), createdAt: now }).where(eq(userPhotos.id, oldPhoto.id))
    else await db.insert(userPhotos).values({ id: photoId, userId: user.id, fileKey: saved.key, position, ...moderationPhotoFields(decision, now), createdAt: now })
    await storeModerationEvent(photoId, user.id, decision, now)
    if (oldPhoto) await storage.delete(oldPhoto.fileKey).catch(() => undefined)
    return json({ data: { position, approved: decision.status === 'approved', moderationStatus: decision.status, url: await storage.getUrl(saved.key, photoUrlTtlSeconds) } })
  } catch (error) {
    if (saved) await storage.delete(saved.key).catch(() => undefined)
    console.error('[api] Profile photo replacement failed:', error instanceof Error ? error.message : String(error))
    return json({ error: 'No se pudo actualizar la foto. Inténtalo de nuevo.' }, { status: 422 })
  }
}

async function uploadPhotos(request: Request) {
  const session = await requireAuth(request)
  if (session.userId === 'admin') return json({ error: 'El administrador no tiene fotos de perfil.' }, { status: 400 })
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const form = await request.formData()
  const files = form.getAll('photos').filter((value): value is File => value instanceof File)
  if (files.length !== 3) return json({ error: 'Debes subir exactamente 3 fotos.' }, { status: 400 })
  const contentTypes = files.map(profileImageContentType)
  if (contentTypes.some((contentType) => !contentType)) return json({ error: 'Solo puedes seleccionar imágenes.' }, { status: 400 })
  const uploaded: { position: number; saved: Awaited<ReturnType<typeof storage.upload>>; decision: PhotoModerationResult }[] = []
  let photoRowsReplaced = false
  try {
    const prepared = await Promise.all(files.map(async (file, position) => {
      const body = await file.arrayBuffer()
      const decision = await moderateImage(body, contentTypes[position]!)
      return { position, file, body, contentType: contentTypes[position]!, decision }
    }))
    const rejected = prepared.find(({ decision }) => decision.status === 'rejected')
    if (rejected) return json({ error: 'PHOTO_REJECTED', message: rejected.decision.reason ?? 'Una de las imágenes fue rechazada por contenido no permitido.' }, { status: 422 })
    for (const { position, file, body, contentType, decision } of prepared) {
      const extension = (file.name.includes('.') ? file.name.split('.').at(-1) : contentType.split('/').at(-1))?.replace(/[^a-z0-9]/gi, '') || 'img'
      const saved = await storage.upload({ body, fileName: file.name, contentType, visibility: 'private', key: `profiles/${user.id}/${position}-${randomUUID()}.${extension}`, thumbnail: true })
      uploaded.push({ position, saved, decision })
    }
    const result = await Promise.all(uploaded.map(async ({ position, saved }) => ({ position, url: await storage.getUrl(saved.key, photoUrlTtlSeconds) })))
    const oldPhotos = await db.select().from(userPhotos).where(eq(userPhotos.userId, user.id))
    await Promise.all(oldPhotos.map((photo) => storage.delete(photo.fileKey).catch(() => undefined)))
    await db.delete(userPhotos).where(eq(userPhotos.userId, user.id))
    photoRowsReplaced = true
    const now = new Date()
    for (const { position, saved, decision } of uploaded) {
      const photoId = randomUUID()
      await db.insert(userPhotos).values({ id: photoId, userId: user.id, fileKey: saved.key, position, ...moderationPhotoFields(decision, now), createdAt: now })
      await storeModerationEvent(photoId, user.id, decision, now)
    }
    return json({ data: result })
  } catch (error) {
    await Promise.all(uploaded.map(({ saved }) => storage.delete(saved.key).catch(() => undefined)))
    if (photoRowsReplaced) await db.delete(userPhotos).where(eq(userPhotos.userId, user.id)).catch(() => undefined)
    console.error('[api] Profile photo upload failed:', error instanceof Error ? error.message : String(error))
    return json({ error: 'No se pudieron guardar las fotos. Inténtalo de nuevo.' }, { status: 422 })
  }
}

async function discover(request: Request) {
  const user = await usableUser(request)
  const uploaded = Number((await db.select({ value: count() }).from(userPhotos).where(eq(userPhotos.userId, user.id)))[0]?.value ?? 0)
  if (uploaded < minimumProfilePhotos) return json({ error: 'PROFILE_INCOMPLETE', message: 'Sube tus 3 fotos para comenzar.' }, { status: 400 })
  const weeklyAccess = await hasWeeklyAccess(user)
  const swipeLimited = hasFreeDiscoveryLimit(user) && !weeklyAccess
  const decisions = swipeLimited ? await userSwipeCount(user.id) : 0
  if (swipeLimited && decisions >= 10) { void remindPayment(user, 'weekly_access'); return paymentRequiredResponse('weekly_access') }
  // El cliente envía los perfiles que acaba de ver para no repetirlos de inmediato al reciclar.
  const recentIds = (new URL(request.url).searchParams.get('exclude') ?? '').split(',').map((id) => id.trim()).filter((id) => /^[\w-]{1,80}$/.test(id)).slice(0, 60)
  // Primero personas reales: las nuevas y, si quedan pocas, las reales ya vistas (sin match ni bloqueo).
  // Los perfiles de prueba van al final para que no tapen a los usuarios reales.
  const freshReal = await activeProfileRows(user, false, [], 'real')
  const recycledReal = freshReal.length < 20 ? await activeProfileRows(user, true, [...recentIds, ...freshReal.map((profile) => profile.id)], 'real', 40) : []
  const freshTest = await activeProfileRows(user, false, [...freshReal, ...recycledReal].map((profile) => profile.id), 'test', 40)
  let availableProfiles = [...freshReal, ...recycledReal, ...freshTest]
  let recycled = !freshReal.length && recycledReal.length > 0
  if (!availableProfiles.length) {
    // Se acabaron los perfiles nuevos: se vuelven a mostrar al azar, primero los que no se vieron hace poco.
    availableProfiles = await activeProfileRows(user, true, recentIds)
    if (!availableProfiles.length && recentIds.length) availableProfiles = await activeProfileRows(user, true)
    recycled = availableProfiles.length > 0
  }
  const data = swipeLimited ? availableProfiles.slice(0, Math.max(0, 10 - decisions)) : availableProfiles
  return json({ data, recycled })
}

async function blockUser(request: Request) {
  const user = await usableUser(request)
  const body = await readJson<{ targetUserId?: string }>(request)
  const targetUserId = text(body.targetUserId, 'El perfil', 80)
  if (targetUserId === user.id) return json({ error: 'No puedes bloquearte a ti mismo.' }, { status: 400 })
  if (!await findUser(targetUserId)) return json({ error: 'Ese perfil no existe.' }, { status: 404 })
  await db.insert(blocks).values({ id: randomUUID(), blockerId: user.id, blockedId: targetUserId, createdAt: new Date() }).onConflictDoNothing()
  return json({ data: { blocked: true } }, { status: 201 })
}

/** Borra la cuenta y sus datos personales. Conserva reportes para seguridad. */
async function deleteAccount(request: Request) {
  const session = await requireAuth(request)
  if (session.userId === 'admin') return json({ error: 'El administrador no puede eliminar su cuenta desde aquí.' }, { status: 400 })
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const body = await readJson<{ password?: string }>(request)
  const password = text(body.password, 'La contraseña', 200)
  if (!await verifyPassword(password, user.passwordHash)) return json({ error: 'La contraseña no coincide.' }, { status: 401 })
  const photos = await db.select().from(userPhotos).where(eq(userPhotos.userId, user.id))
  const userMatches = await db.select().from(matches).where(or(eq(matches.userAId, user.id), eq(matches.userBId, user.id)))
  if (userMatches.length) await db.delete(messages).where(inArray(messages.matchId, userMatches.map((match) => match.id)))
  await db.delete(matches).where(or(eq(matches.userAId, user.id), eq(matches.userBId, user.id)))
  await db.delete(swipes).where(or(eq(swipes.userId, user.id), eq(swipes.targetUserId, user.id)))
  await db.delete(blocks).where(or(eq(blocks.blockerId, user.id), eq(blocks.blockedId, user.id)))
  await db.delete(supportMessages).where(eq(supportMessages.userId, user.id))
  await db.delete(notificationLogs).where(eq(notificationLogs.userId, user.id))
  await db.delete(userNotifications).where(or(eq(userNotifications.userId, user.id), eq(userNotifications.actorId, user.id)))
  await db.delete(pushTokens).where(eq(pushTokens.userId, user.id))
  await db.delete(photoModerationEvents).where(eq(photoModerationEvents.userId, user.id))
  await db.delete(adminUserReads).where(eq(adminUserReads.userId, user.id))
  await db.delete(registrationLeads).where(eq(registrationLeads.emailHash, registrationEmailHash(user.email))).catch(() => undefined)
  await db.delete(userPhotos).where(eq(userPhotos.userId, user.id))
  await Promise.all(photos.map((photo) => storage.delete(photo.fileKey).catch(() => undefined)))
  await db.delete(users).where(eq(users.id, user.id))
  return json({ data: { deleted: true } }, { headers: clearSessionHeaders() })
}

async function swipe(request: Request) {
  const user = await usableUser(request)
  const weeklyAccess = await hasWeeklyAccess(user)
  const swipeLimited = hasFreeDiscoveryLimit(user) && !weeklyAccess
  const swipeCount = swipeLimited ? await userSwipeCount(user.id) : 0
  if (swipeLimited && swipeCount >= 10) { void remindPayment(user, 'weekly_access'); return paymentRequiredResponse('weekly_access') }
  const body = await readJson<{ targetUserId?: string; action?: string }>(request)
  const targetUserId = text(body.targetUserId, 'El perfil destino', 80)
  const action = body.action === 'like' || body.action === 'pass' ? body.action : ''
  if (!action) return json({ error: 'La acción debe ser like o pass.' }, { status: 400 })
  const target = await findUser(targetUserId)
  if (!target || !isActive(target)) return json({ error: 'Ese perfil no está disponible.' }, { status: 404 })
  if (target.role === user.role) return json({ error: 'Solo puedes conectar con perfiles del otro tipo.' }, { status: 400 })
  if ((await blockedUserIds(user.id)).includes(target.id)) return json({ error: 'Ese perfil no está disponible.' }, { status: 404 })
  const now = new Date()
  await db.insert(swipes).values({ id: randomUUID(), userId: user.id, targetUserId, action, createdAt: now }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action, createdAt: now } })
  let match: typeof matches.$inferSelect | null = null
  if (action === 'like') {
    const reciprocal = (await db.select().from(swipes).where(and(eq(swipes.userId, targetUserId), eq(swipes.targetUserId, user.id), eq(swipes.action, 'like'))).limit(1))[0]
    const [userAId, userBId] = orderedPair(user.id, targetUserId)
    const existing = (await db.select().from(matches).where(and(eq(matches.userAId, userAId), eq(matches.userBId, userBId))).limit(1))[0]
    // Si la otra persona ya había enviado una solicitud de chat, este me gusta la acepta.
    const pendingRequestFromTarget = existing?.status === 'request' && existing.requestedBy === targetUserId
    if (reciprocal || pendingRequestFromTarget) {
      if (existing) {
        if (existing.status !== 'mutual') await db.update(matches).set({ status: 'mutual', respondedAt: now }).where(eq(matches.id, existing.id))
        match = { ...existing, status: 'mutual' }
      } else {
        match = (await db.insert(matches).values({ id: randomUUID(), userAId, userBId, status: 'mutual', createdAt: now }).returning())[0]
      }
      if (!existing || existing.status !== 'mutual') {
        await notifyUser(targetUserId, { kind: 'match', actorId: user.id, matchId: match.id, title: '¡Tienes un nuevo match!', body: `A ${user.name} también le gustas. Escríbele ahora.` })
      }
    } else if (!existing) {
      await notifyLike(user, targetUserId)
    }
  }
  const totalSwipes = swipeLimited ? await userSwipeCount(user.id) : 0
  const accessOffer = totalSwipes === 10 ? offerResponse('weekly_access') : null
  // Tras un me gusta sin match, la app ofrece enviar una solicitud de chat con mensaje.
  const canSendChatRequest = action === 'like' && !match
  return json({ data: { matched: Boolean(match), matchId: match?.id ?? null, canSendChatRequest, ...(accessOffer ? { offer: accessOffer } : {}) } })
}

/** Mensajes sin leer anteriores a la tabla de lecturas: solo cuentan los de los últimos 3 días. */
function unreadFloorMs() { return Date.now() - 3 * 24 * 60 * 60 * 1000 }

/** Mensajes no leídos por conversación (enviados por la otra persona después de la última lectura). */
async function unreadByMatch(userId: string): Promise<Map<string, number>> {
  const result = await tursoClient.execute({ sql: `SELECT m.match_id, COUNT(*) AS unread FROM messages m
    JOIN matches mt ON mt.id = m.match_id AND mt.status <> 'declined' AND (mt.user_a_id = ? OR mt.user_b_id = ?)
    LEFT JOIN match_reads r ON r.match_id = m.match_id AND r.user_id = ?
    WHERE m.sender_id <> ? AND m.created_at > COALESCE(r.last_read_at, ?)
    GROUP BY m.match_id`, args: [userId, userId, userId, userId, unreadFloorMs()] })
  return new Map(result.rows.map((row) => [String(row.match_id), Number(row.unread ?? 0)]))
}

async function markMatchRead(matchId: string, userId: string) {
  const now = new Date()
  await db.insert(matchReads).values({ matchId, userId, lastReadAt: now }).onConflictDoUpdate({ target: [matchReads.matchId, matchReads.userId], set: { lastReadAt: now } }).catch(() => undefined)
}

async function listMatches(request: Request) {
  const user = await usableUser(request)
  const rows = await db.select().from(matches).where(or(eq(matches.userAId, user.id), eq(matches.userBId, user.id))).orderBy(desc(matches.createdAt))
  const blocked = new Set(await blockedUserIds(user.id))
  const unread = await unreadByMatch(user.id)
  const result = await Promise.all(rows.filter((match) => match.status !== 'declined').map(async (match) => {
    const otherId = match.userAId === user.id ? match.userBId : match.userAId
    if (blocked.has(otherId)) return null
    const other = await findUser(otherId)
    if (!other) return null
    const lastMessage = (await db.select().from(messages).where(eq(messages.matchId, match.id)).orderBy(desc(messages.createdAt)).limit(1))[0]
    // direction: incoming = me la enviaron a mí; outgoing = la envié yo.
    const direction = match.status === 'request' ? (match.requestedBy === user.id ? 'outgoing' : 'incoming') : null
    const previewBody = lastMessage ? (lastMessage.kind === 'gift' ? 'Regalo' : containsContactInfo(lastMessage.body) ? 'Mensaje' : lastMessage.body.slice(0, 120)) : ''
    return { id: match.id, createdAt: isoDate(match.createdAt), status: match.status, direction, unread: unread.get(match.id) ?? 0, lastActivityAt: isoDate(lastMessage?.createdAt ?? match.respondedAt ?? match.createdAt), lastMessage: lastMessage ? { body: previewBody, senderId: lastMessage.senderId, createdAt: isoDate(lastMessage.createdAt) } : null, user: await profileWithPhotos(other, user) }
  }))
  // Las conversaciones con actividad más reciente (o con mensajes sin leer) van arriba.
  const list = result.filter((item): item is NonNullable<typeof item> => Boolean(item))
  list.sort((a, b) => (b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0) || String(b.lastActivityAt ?? '').localeCompare(String(a.lastActivityAt ?? '')))
  return json({ data: list })
}

/** Devuelve el match solo si el usuario puede seguir conversando en él. */
async function openMatchFor(matchId: string, user: UserRow) {
  const match = await matchForUser(matchId, user.id)
  if (!match || match.status === 'declined') return null
  const otherId = match.userAId === user.id ? match.userBId : match.userAId
  return (await blockedUserIds(user.id)).includes(otherId) ? null : match
}

/** Regla de mensajes: sin pase semanal solo se permite el primer mensaje de texto. */
async function messageAllowance(user: UserRow) {
  const weeklyAccess = await hasWeeklyAccess(user)
  const sentMessages = weeklyAccess ? 0 : Number((await db.select({ value: count() }).from(messages).where(and(eq(messages.senderId, user.id), eq(messages.kind, 'text'))))[0]?.value ?? 0)
  return { weeklyAccess, sentMessages, allowed: weeklyAccess || sentMessages === 0 }
}

async function listMessages(request: Request, matchId: string) {
  const user = await usableUser(request)
  const match = await openMatchFor(matchId, user)
  if (!match) return json({ error: 'Match no encontrado.' }, { status: 404 })
  const rows = await db.select().from(messages).where(eq(messages.matchId, matchId)).orderBy(asc(messages.createdAt))
  await markMatchRead(matchId, user.id)
  const allowance = await messageAllowance(user)
  const waitingForAnswer = match.status === 'request' && match.requestedBy === user.id
  const canSendMessage = allowance.allowed && !waitingForAnswer
  const splitPhoneIds = splitPhoneMessageIds(rows)
  const visibleMessages = await hasPremiumGiftAccess(user) ? rows : rows.map((message) => containsContactInfo(message.body) || splitPhoneIds.has(message.id) ? { ...message, body: 'Contacto oculto. Sugar Premium permite compartir y recibir WhatsApp o teléfono.' } : message)
  return json({ data: visibleMessages, canSendMessage, matchStatus: match.status, direction: match.status === 'request' ? (waitingForAnswer ? 'outgoing' : 'incoming') : null })
}

async function sendMessage(request: Request, matchId: string) {
  const user = await usableUser(request)
  const match = await openMatchFor(matchId, user)
  if (!match) return json({ error: 'Match no encontrado.' }, { status: 404 })
  if (match.status === 'request' && match.requestedBy === user.id) return json({ error: 'CHAT_REQUEST_PENDING', message: 'Tu solicitud ya fue enviada. Podrás seguir escribiendo cuando la acepte.' }, { status: 409 })
  const allowance = await messageAllowance(user)
  if (!allowance.allowed) void remindPayment(user, 'weekly_access')
  if (!allowance.allowed) return json({ error: 'CHAT_LIMIT_REACHED', message: 'Tu primer mensaje ya fue enviado. Activa el Paquete semanal para seguir conversando.' }, { status: 409 })
  const body = await readJson<{ body?: string }>(request)
  const messageBody = text(body.body, 'El mensaje', 1000)
  if (!await hasPremiumGiftAccess(user) && (containsContactInfo(messageBody) || revealsSplitPhone(await recentMessagesFromSender(matchId, user.id), messageBody))) {
    return paymentRequiredResponse('premium_gifts', 'Para compartir o recibir WhatsApp y teléfono, activa Sugar Premium por $199.00 MXN cada 30 días. Tampoco se permite enviar un número en varias partes.')
  }
  // Responder una solicitud recibida equivale a aceptarla.
  if (match.status === 'request') await acceptChatRequest(match, user)
  const message = { id: randomUUID(), matchId, senderId: user.id, body: messageBody, createdAt: new Date() }
  await db.insert(messages).values(message)
  await markMatchRead(matchId, user.id)
  const otherId = match.userAId === user.id ? match.userBId : match.userAId
  await notifyUser(otherId, { kind: 'message', actorId: user.id, matchId, title: `Nuevo mensaje de ${user.name}`, body: messageBody.slice(0, 120), store: false })
  return json({ data: { ...message, ...(!allowance.weeklyAccess && allowance.sentMessages === 0 ? { offer: offerResponse('weekly_access'), canSendMessage: false } : { canSendMessage: true }) } }, { status: 201 })
}

/** Solicitud de chat: después de dar me gusta, enviar un mensaje sin esperar al match. */
async function sendChatRequest(request: Request) {
  const user = await usableUser(request)
  const body = await readJson<{ targetUserId?: string; body?: string }>(request)
  const targetUserId = text(body.targetUserId, 'El perfil', 80)
  const messageBody = text(body.body, 'El mensaje', 1000)
  const target = await findUser(targetUserId)
  if (!target || !isActive(target) || target.id === user.id) return json({ error: 'Ese perfil no está disponible.' }, { status: 404 })
  if (target.role === user.role) return json({ error: 'Solo puedes conectar con perfiles del otro tipo.' }, { status: 400 })
  if ((await blockedUserIds(user.id)).includes(target.id)) return json({ error: 'Ese perfil no está disponible.' }, { status: 404 })
  const liked = (await db.select().from(swipes).where(and(eq(swipes.userId, user.id), eq(swipes.targetUserId, target.id), eq(swipes.action, 'like'))).limit(1))[0]
  if (!liked) return json({ error: 'Primero dale me gusta a este perfil.' }, { status: 400 })
  const [userAId, userBId] = orderedPair(user.id, target.id)
  const existing = (await db.select().from(matches).where(and(eq(matches.userAId, userAId), eq(matches.userBId, userBId))).limit(1))[0]
  if (existing?.status === 'declined') return json({ error: 'Esta persona no está disponible para conversar.' }, { status: 409 })
  if (existing?.status === 'request' && existing.requestedBy === user.id) return json({ error: 'CHAT_REQUEST_PENDING', message: `Ya enviaste una solicitud a ${target.name}. Te avisaremos cuando responda.` }, { status: 409 })
  const allowance = await messageAllowance(user)
  if (!allowance.allowed) void remindPayment(user, 'weekly_access')
  if (!allowance.allowed) return paymentRequiredResponse('weekly_access', 'Ya usaste tu mensaje gratis. Activa el Paquete semanal para enviar más mensajes.')
  if (!await hasPremiumGiftAccess(user) && containsContactInfo(messageBody)) {
    return paymentRequiredResponse('premium_gifts', 'Para compartir o recibir WhatsApp y teléfono, activa Sugar Premium por $199.00 MXN cada 30 días.')
  }
  const now = new Date()
  let match = existing
  if (!match) {
    match = (await db.insert(matches).values({ id: randomUUID(), userAId, userBId, status: 'request', requestedBy: user.id, createdAt: now }).returning())[0]
  } else if (match.status === 'request') {
    // La otra persona ya me había escrito: al responder se convierte en match.
    await acceptChatRequest(match, user)
    match = { ...match, status: 'mutual' }
  }
  const message = { id: randomUUID(), matchId: match.id, senderId: user.id, body: messageBody, createdAt: now }
  await db.insert(messages).values(message)
  if (match.status === 'request') {
    await notifyUser(target.id, { kind: 'chat_request', actorId: user.id, matchId: match.id, title: `${user.name} quiere hablar contigo`, body: messageBody.slice(0, 120) })
  } else {
    await notifyUser(target.id, { kind: 'message', actorId: user.id, matchId: match.id, title: `Nuevo mensaje de ${user.name}`, body: messageBody.slice(0, 120), store: false })
  }
  return json({ data: { matchId: match.id, status: match.status, message, ...(!allowance.weeklyAccess && allowance.sentMessages === 0 ? { offer: offerResponse('weekly_access') } : {}) } }, { status: 201 })
}

async function acceptChatRequest(match: typeof matches.$inferSelect, user: UserRow) {
  const now = new Date()
  await db.update(matches).set({ status: 'mutual', respondedAt: now }).where(eq(matches.id, match.id))
  const requesterId = match.requestedBy ?? (match.userAId === user.id ? match.userBId : match.userAId)
  // Aceptar deja registrado el me gusta de vuelta, igual que un match normal.
  await db.insert(swipes).values({ id: randomUUID(), userId: user.id, targetUserId: requesterId, action: 'like', createdAt: now }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like', createdAt: now } })
  await notifyUser(requesterId, { kind: 'match', actorId: user.id, matchId: match.id, title: `${user.name} aceptó tu solicitud`, body: 'Ya pueden conversar en Sugar.' })
}

async function respondChatRequest(request: Request, matchId: string, decision: 'accept' | 'decline') {
  const user = await usableUser(request)
  const match = await openMatchFor(matchId, user)
  if (!match || match.status !== 'request' || match.requestedBy === user.id) return json({ error: 'Solicitud no encontrada.' }, { status: 404 })
  if (decision === 'accept') {
    await acceptChatRequest(match, user)
    return json({ data: { id: match.id, status: 'mutual' } })
  }
  await db.update(matches).set({ status: 'declined', respondedAt: new Date() }).where(eq(matches.id, match.id))
  return json({ data: { id: match.id, status: 'declined' } })
}

/** Personas a las que les gusté y a las que todavía no respondí. */
async function listLikes(request: Request) {
  const user = await usableUser(request)
  const [likesReceived, mySwipes, blockedIds, ownMatches] = await Promise.all([
    db.select().from(swipes).where(and(eq(swipes.targetUserId, user.id), eq(swipes.action, 'like'))).orderBy(desc(swipes.createdAt)).limit(200),
    db.select({ targetUserId: swipes.targetUserId }).from(swipes).where(eq(swipes.userId, user.id)),
    blockedUserIds(user.id),
    db.select().from(matches).where(or(eq(matches.userAId, user.id), eq(matches.userBId, user.id))),
  ])
  const answered = new Set([...mySwipes.map((row) => row.targetUserId), ...blockedIds, ...ownMatches.filter((match) => match.status !== 'request' || match.requestedBy === user.id).map((match) => (match.userAId === user.id ? match.userBId : match.userAId))])
  const pending = likesReceived.filter((like) => !answered.has(like.userId))
  const profiles = await Promise.all(pending.map(async (like) => {
    const other = await findUser(like.userId)
    if (!other || !isActive(other) || other.role === user.role) return null
    const profile = await profileWithPhotos(other, user)
    if (!profile.photos.length) return null
    return { ...profile, likedAt: isoDate(like.createdAt) }
  }))
  const data = profiles.filter(Boolean)
  return json({ data, total: data.length })
}

type NotificationInput = { kind: 'like' | 'match' | 'chat_request' | 'message' | 'support' | 'gift'; actorId?: string; matchId?: string; title: string; body: string; store?: boolean }

/** Guarda el aviso en la app y envía la notificación nativa. Nunca bloquea la acción principal. */
async function notifyUser(userId: string, notification: NotificationInput) {
  try {
    const recipient = await findUser(userId)
    if (!recipient || recipient.status === 'suspended') return
    if (notification.store !== false) {
      await db.insert(userNotifications).values({ id: randomUUID(), userId, kind: notification.kind, actorId: notification.actorId ?? null, matchId: notification.matchId ?? null, title: notification.title, body: notification.body, createdAt: new Date() })
    }
    const route = notification.kind === 'like' ? 'matches' : notification.kind === 'gift' ? 'gifts' : 'chats'
    void sendPushToUser(userId, { title: notification.title, body: notification.body, data: { kind: notification.kind, route, ...(notification.matchId ? { matchId: notification.matchId } : {}) } })
    void emailActivity(recipient, notification)
  } catch (error) {
    console.error('[notifications] No se pudo crear el aviso:', error instanceof Error ? error.message : String(error))
  }
}

/**
 * Correo de actividad (Resend): match, solicitud, mensaje y regalo.
 * Sin saturar: un correo por match o solicitud, y como máximo uno por hora por conversación
 * para mensajes y regalos. Respeta "Avisos por correo" del perfil. Las cuentas de prueba no reciben correos.
 */
async function emailActivity(recipient: UserRow, notification: NotificationInput) {
  if (!recipient.notificationsEnabled || recipient.isTestAccount) return
  if (!['match', 'message', 'gift', 'chat_request'].includes(notification.kind)) return
  const actor = notification.actorId ? await findUser(notification.actorId) : null
  const actorName = actor?.name ?? 'Alguien'
  const hour = Math.floor(Date.now() / (60 * 60 * 1000))
  const thread = notification.matchId ?? notification.actorId ?? 'general'
  const dedupe = notification.kind === 'match' || notification.kind === 'chat_request' ? thread : `${thread}:${hour}`
  await sendEmailOnce(recipient.id, recipient.email, `email_${notification.kind}`, dedupe, emailTemplates.activity(notification.kind as 'match' | 'message' | 'gift' | 'chat_request', recipient.name, actorName))
}

/** "Le gustas a X". Un aviso por persona cada 24 horas para no saturar. */
async function notifyLike(actor: UserRow, targetUserId: string) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const recent = (await db.select({ id: userNotifications.id }).from(userNotifications).where(and(eq(userNotifications.userId, targetUserId), eq(userNotifications.actorId, actor.id), eq(userNotifications.kind, 'like'), gt(userNotifications.createdAt, since))).limit(1))[0]
  if (recent) return
  await notifyUser(targetUserId, { kind: 'like', actorId: actor.id, title: `Le gustas a ${actor.name}`, body: `${actor.name} te dio me gusta. Desliza a la derecha en Matches para conectar.` })
}

async function listNotifications(request: Request) {
  const user = await usableUser(request)
  const rows = await db.select().from(userNotifications).where(eq(userNotifications.userId, user.id)).orderBy(desc(userNotifications.createdAt)).limit(40)
  const unread = Number((await db.select({ value: count() }).from(userNotifications).where(and(eq(userNotifications.userId, user.id), sql`${userNotifications.readAt} is null`)))[0]?.value ?? 0)
  const unreadByKind = await db.select({ kind: userNotifications.kind, value: count() }).from(userNotifications).where(and(eq(userNotifications.userId, user.id), sql`${userNotifications.readAt} is null`)).groupBy(userNotifications.kind)
  const actorIds = [...new Set(rows.map((row) => row.actorId).filter((id): id is string => Boolean(id)))]
  const actors = actorIds.length ? await db.select().from(users).where(inArray(users.id, actorIds)) : []
  const actorPhotos = new Map(await Promise.all(actors.map(async (actor) => [actor.id, (await photosFor(actor.id, !actor.isTestAccount))[0]?.url ?? null] as const)))
  const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]))
  const chats = await unreadChatsSummary(user)
  return json({
    chats,
    data: rows.map((row) => ({ id: row.id, kind: row.kind, title: row.title, body: row.body, matchId: row.matchId, actorId: row.actorId, actorName: row.actorId ? actorNames.get(row.actorId) ?? null : null, actorPhoto: row.actorId ? actorPhotos.get(row.actorId) ?? null : null, readAt: isoDate(row.readAt), createdAt: isoDate(row.createdAt) })),
    unread,
    unreadByKind: Object.fromEntries(unreadByKind.map((row) => [row.kind, Number(row.value)])),
  })
}

/** Resumen de mensajes sin leer para el globo de Chats y el aviso "Nuevo mensaje de X". */
async function unreadChatsSummary(user: UserRow) {
  const result = await tursoClient.execute({ sql: `SELECT m.id, m.match_id, m.sender_id, m.body, m.kind, m.created_at FROM messages m
    JOIN matches mt ON mt.id = m.match_id AND mt.status <> 'declined' AND (mt.user_a_id = ? OR mt.user_b_id = ?)
    LEFT JOIN match_reads r ON r.match_id = m.match_id AND r.user_id = ?
    WHERE m.sender_id <> ? AND m.created_at > COALESCE(r.last_read_at, ?)
    ORDER BY m.created_at DESC LIMIT 300`, args: [user.id, user.id, user.id, user.id, unreadFloorMs()] })
  const blocked = new Set(await blockedUserIds(user.id))
  const rows = result.rows.filter((row) => !blocked.has(String(row.sender_id)))
  const conversations = new Set(rows.map((row) => String(row.match_id)))
  const first = rows[0]
  let latest = null
  if (first) {
    const sender = await findUser(String(first.sender_id))
    const body = String(first.kind) === 'gift' ? 'Te envió un regalo' : containsContactInfo(String(first.body)) ? 'Te envió un mensaje' : String(first.body).slice(0, 90)
    latest = { id: String(first.id), matchId: String(first.match_id), senderId: String(first.sender_id), senderName: sender?.name ?? 'Nuevo mensaje', senderPhoto: sender ? (await photosFor(sender.id, !sender.isTestAccount))[0]?.url ?? null : null, body, createdAt: new Date(Number(first.created_at)).toISOString() }
  }
  return { unreadMessages: rows.length, unreadConversations: conversations.size, latest }
}

async function markNotificationsRead(request: Request) {
  const user = await usableUser(request)
  const body = await readJson<{ kinds?: string[]; ids?: string[] }>(request)
  const kinds = Array.isArray(body.kinds) ? body.kinds.filter((kind) => typeof kind === 'string').slice(0, 10) : []
  const ids = Array.isArray(body.ids) ? body.ids.filter((id) => typeof id === 'string').slice(0, 100) : []
  const filters = [eq(userNotifications.userId, user.id), sql`${userNotifications.readAt} is null`]
  if (kinds.length) filters.push(inArray(userNotifications.kind, kinds))
  if (ids.length) filters.push(inArray(userNotifications.id, ids))
  await db.update(userNotifications).set({ readAt: new Date() }).where(and(...filters))
  return json({ data: { ok: true } })
}

async function registerPushToken(request: Request) {
  const user = await usableUser(request)
  const body = await readJson<{ token?: string; platform?: string }>(request)
  const token = text(body.token, 'El token', 4096)
  const platform = body.platform === 'ios' ? 'ios' : body.platform === 'web' ? 'web' : 'android'
  const now = new Date()
  await db.insert(pushTokens).values({ id: randomUUID(), userId: user.id, token, platform, createdAt: now, updatedAt: now }).onConflictDoUpdate({ target: pushTokens.token, set: { userId: user.id, platform, updatedAt: now } })
  return json({ data: { registered: true, configured: pushConfigured() } }, { status: 201 })
}

async function removePushToken(request: Request) {
  const session = await requireAuth(request)
  const body = await readJson<{ token?: string }>(request)
  const token = String(body.token ?? '').trim()
  if (token) await db.delete(pushTokens).where(and(eq(pushTokens.token, token), eq(pushTokens.userId, session.userId)))
  return json({ data: { removed: true } })
}

async function checkout(request: Request) {
  const session = await requireAuth(request)
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const body = await readJson<{ plan?: string; platform?: string }>(request)
  const premium = body.plan === 'premium_gifts'
  const plan = premium ? 'premium_gifts_199_mxn' : 'weekly_49_mxn'
  const premiumAccess = await hasPremiumGiftAccess(user)
  const weeklyAccess = await hasPaidWeeklyAccess(user)
  if (premium ? premiumAccess : premiumAccess || weeklyAccess) return json({ data: { active: true, plan: premiumAccess ? 'premium_gifts_199_mxn' : 'weekly_49_mxn' } })
  if (premium && !['man', 'woman'].includes(user.role)) return json({ error: 'Este paquete no está disponible para esta cuenta.' }, { status: 403 })
  if (!premium && !['man', 'woman'].includes(user.role)) return json({ error: 'Este plan no está disponible para esta cuenta.' }, { status: 403 })
  const priceMxn = premium ? 199 : 49
  // Ambos planes son suscripciones: el Paquete semanal se cobra cada 7 días hasta que se cancele.
  const paymentMode = 'subscription' as const
  const offer = offerResponse(premium ? 'premium_gifts' : 'weekly_access')
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim()
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  const mode = stripeMode()
  // Los Price IDs del Paquete semanal en Stripe son de pago único; el semanal recurrente usa un precio en línea.
  const configuredPriceId = !premium ? null : mode === 'live' ? liveStripePriceIds[plan] : mode === 'test' ? testStripePriceIds[plan] : null
  const expectedPrefix = mode === 'test' ? 'sk_test_' : mode === 'live' ? 'sk_live_' : ''
  const configuredBaseUrl = process.env.APP_BASE_URL?.trim() || (process.env.NODE_ENV === 'production' ? 'https://sugar-daddy.dibot.co' : 'http://localhost:5173')
  const configurationProblems: string[] = []
  if (!expectedPrefix) configurationProblems.push('STRIPE_MODE debe ser test o live')
  if (!secretKey) configurationProblems.push('STRIPE_SECRET_KEY está vacío')
  else if (expectedPrefix && !secretKey.startsWith(expectedPrefix)) configurationProblems.push('STRIPE_SECRET_KEY no coincide con STRIPE_MODE')
  if (!webhookSecret) configurationProblems.push('STRIPE_WEBHOOK_SECRET está vacío')
  else if (!webhookSecret.startsWith('whsec_')) configurationProblems.push('STRIPE_WEBHOOK_SECRET debe empezar con whsec_')
  let parsedBaseUrl: URL | null = null
  try {
    parsedBaseUrl = new URL(configuredBaseUrl)
  } catch { /* Report the setting name below without exposing any values. */ }
  if (!parsedBaseUrl || !['http:', 'https:'].includes(parsedBaseUrl.protocol) || (process.env.NODE_ENV === 'production' && parsedBaseUrl.protocol !== 'https:')) configurationProblems.push('APP_BASE_URL no es una URL válida para este entorno')
  if (configurationProblems.length) return json({ error: `Stripe no está listo: ${configurationProblems.join('. ')}. Completa .env y reinicia la API.` }, { status: 503 })
  const baseUrl = parsedBaseUrl!.origin
  const nativeReturn = body.platform === 'android'

  let stripeSession: Stripe.Checkout.Session
  try {
    const stripe = new Stripe(secretKey!)
    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = configuredPriceId
      ? { price: configuredPriceId, quantity: 1 }
      : {
          price_data: {
            currency: 'mxn',
            unit_amount: priceMxn * 100,
            product_data: { name: premium ? 'Sugar Premium' : 'Paquete semanal Sugar', description: premium ? '30 días de chat y perfiles ilimitados, regalos y compartir o recibir WhatsApp y teléfono.' : 'Chat ilimitado y acceso a todos los perfiles. Se renueva automáticamente cada semana; cancela cuando quieras desde Perfil.' },
            recurring: premium ? { interval: 'day' as const, interval_count: 30 } : { interval: 'week' as const, interval_count: 1 },
          },
          quantity: 1,
        }
    stripeSession = await stripe.checkout.sessions.create({
      mode: paymentMode,
      customer_email: user.email,
      client_reference_id: user.id,
      locale: 'es',
      line_items: [lineItem],
      metadata: { appUserId: user.id, appPlan: plan },
      subscription_data: { metadata: { appUserId: user.id, appPlan: plan } },
      success_url: `${baseUrl}/?payment=success&session_id={CHECKOUT_SESSION_ID}&plan=${plan}${nativeReturn ? '&native_return=1' : ''}`,
      cancel_url: `${baseUrl}/?payment=cancelled${nativeReturn ? '&native_return=1' : ''}`,
    })
    if (!stripeSession.url) throw new Error('Stripe no devolvió una URL de Checkout.')
  } catch (error) {
    const requestId = randomUUID()
    console.error(`[payments][${requestId}] Stripe Checkout creation failed:`, error instanceof Error ? error.message : String(error))
    return json({ error: 'STRIPE_CHECKOUT_FAILED', message: 'No se pudo abrir el checkout de Stripe. Revisa la configuración del pago e inténtalo de nuevo.', requestId }, { status: 502 })
  }

  await db.insert(paymentEvents).values({
    id: randomUUID(),
    userId: user.id,
    provider: 'stripe',
    externalId: stripeSession.id,
    type: 'stripe_checkout_created',
    amountMxn: priceMxn,
    status: 'pending',
    payload: JSON.stringify({ currency: 'mxn', recurring: true, mode, plan }),
    createdAt: new Date(),
  }).onConflictDoNothing()
  return json({ data: { checkoutUrl: stripeSession.url, paymentMethod: 'card', recurring: true, offer } })
}

async function billingStatus(request: Request) {
  const session = await requireAuth(request)
  let user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const requestedSessionId = new URL(request.url).searchParams.get('session_id')
  if (requestedSessionId) {
    const findCheckout = () => db.select({ status: paymentEvents.status, payload: paymentEvents.payload }).from(paymentEvents).where(and(
      eq(paymentEvents.userId, user!.id), eq(paymentEvents.provider, 'stripe'), eq(paymentEvents.type, 'stripe_checkout_created'), eq(paymentEvents.externalId, requestedSessionId),
    )).limit(1)
    let checkoutEvent = (await findCheckout())[0]
    if (checkoutEvent?.status === 'pending') {
      await reconcilePendingCheckout(user, requestedSessionId)
      user = await findUser(session.userId)
      if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
      checkoutEvent = (await findCheckout())[0]
    }
    if (checkoutEvent) {
      let plan = 'weekly_49_mxn'
      try {
        const payload = checkoutEvent.payload ? JSON.parse(checkoutEvent.payload) as { plan?: string } : {}
        if (payload.plan === 'premium_gifts_199_mxn') plan = payload.plan
      } catch { /* An unreadable checkout remains unconfirmed. */ }
      const active = plan === 'premium_gifts_199_mxn' ? await hasPremiumGiftAccess(user) : await hasPaidWeeklyAccess(user)
      return json({ data: { paid: checkoutEvent.status === 'paid' && active, status: user.status } })
    }
  }
  await reconcilePendingCheckout(user, requestedSessionId)
  user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  return json({ data: { paid: await hasPaidWeeklyAccess(user) || await hasPremiumGiftAccess(user), status: user.status, mode: stripeMode() } })
}

type BillingSummary = {
  mode: 'test' | 'live'
  plan: string | null
  planName: string
  amountMxn: number
  status: 'active' | 'none'
  endsAt: string | null
  cancelAtPeriodEnd: boolean
  recurring: boolean
  canManage: boolean
  verified: boolean
}

async function billingSummary(request: Request) {
  const session = await requireAuth(request)
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const mode = stripeMode() as BillingSummary['mode']
  const activeRows = await db.select().from(subscriptions).where(and(
    eq(subscriptions.userId, user.id), eq(subscriptions.provider, 'stripe'), eq(subscriptions.stripeMode, mode),
    eq(subscriptions.status, 'active'), inArray(subscriptions.plan, ['premium_gifts_199_mxn', 'weekly_49_mxn', 'launch_49_mxn']),
  )).orderBy(desc(subscriptions.updatedAt)).limit(5)
  const premiumSubscription = activeRows.find((row) => row.plan === 'premium_gifts_199_mxn' && row.providerSubscriptionId)
  if (premiumSubscription?.providerSubscriptionId) {
    let verified = false
    let stripeActive: boolean | null = null
    let endsAt = premiumSubscription.nextBillingAt
    let cancelAtPeriodEnd = false
    try {
      const stripeSubscription = await stripeClient().subscriptions.retrieve(premiumSubscription.providerSubscriptionId)
      if (stripeSubscription.livemode !== (mode === 'live')) throw new Error('Subscription Stripe mode mismatch.')
      verified = true
      stripeActive = stripeSubscription.status === 'active'
      const periodEnd = subscriptionPeriodEnd(stripeSubscription)
      if (periodEnd) endsAt = periodEnd
      cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end
      if (stripeSubscription.status !== premiumSubscription.status || (periodEnd && premiumSubscription.nextBillingAt?.getTime() !== periodEnd.getTime())) {
        await db.update(subscriptions).set({ status: stripeSubscription.status, nextBillingAt: periodEnd, updatedAt: new Date() }).where(eq(subscriptions.id, premiumSubscription.id))
      }
    } catch {
      // Display the last webhook-confirmed state if Stripe is temporarily unreachable.
    }
    if (stripeActive !== false) return json({ data: {
      mode, plan: 'premium_gifts_199_mxn', planName: 'Sugar Premium', amountMxn: 199,
      status: 'active', endsAt: isoDate(endsAt), cancelAtPeriodEnd, recurring: true, canManage: true, verified,
    } satisfies BillingSummary })
  }

  const recurringWeekly = activeRows.find((row) => ['weekly_49_mxn', 'launch_49_mxn'].includes(row.plan) && row.providerSubscriptionId)
  if (recurringWeekly?.providerSubscriptionId) {
    let verified = false
    let stripeActive: boolean | null = null
    let endsAt = recurringWeekly.nextBillingAt
    let cancelAtPeriodEnd = false
    try {
      const stripeSubscription = await stripeClient().subscriptions.retrieve(recurringWeekly.providerSubscriptionId)
      if (stripeSubscription.livemode !== (mode === 'live')) throw new Error('Subscription Stripe mode mismatch.')
      verified = true
      stripeActive = stripeSubscription.status === 'active'
      const periodEnd = subscriptionPeriodEnd(stripeSubscription)
      if (periodEnd) endsAt = periodEnd
      cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end
      if (stripeSubscription.status !== recurringWeekly.status || (periodEnd && recurringWeekly.nextBillingAt?.getTime() !== periodEnd.getTime())) {
        await db.update(subscriptions).set({ status: stripeSubscription.status, nextBillingAt: periodEnd, updatedAt: new Date() }).where(eq(subscriptions.id, recurringWeekly.id))
      }
    } catch {
      // Display the last webhook-confirmed state if Stripe is temporarily unreachable.
    }
    if (stripeActive !== false) return json({ data: {
      mode, plan: 'weekly_49_mxn', planName: 'Paquete semanal', amountMxn: 49,
      status: 'active', endsAt: isoDate(endsAt), cancelAtPeriodEnd, recurring: true, canManage: true, verified,
    } satisfies BillingSummary })
  }

  const weeklyUntil = weeklyAccessUntil(user, mode)
  if (weeklyUntil && weeklyUntil.getTime() > Date.now()) return json({ data: {
    mode, plan: 'weekly_49_mxn', planName: 'Paquete semanal', amountMxn: 49,
    status: 'active', endsAt: isoDate(weeklyUntil), cancelAtPeriodEnd: false, recurring: false, canManage: false, verified: true,
  } satisfies BillingSummary })
  return json({ data: emptyBillingSummary(mode, isFreeAdultMan(user), false) })
}

function emptyBillingSummary(mode: BillingSummary['mode'], hasFreeAccess: boolean, verified: boolean): BillingSummary {
  return { mode, plan: null, planName: hasFreeAccess ? 'Acceso gratuito' : 'Sin plan activo', amountMxn: 0, status: hasFreeAccess ? 'active' : 'none', endsAt: null, cancelAtPeriodEnd: false, recurring: false, canManage: false, verified }
}

async function billingPortal(request: Request) {
  const session = await requireAuth(request)
  const user = await findUser(session.userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const mode = stripeMode() as BillingSummary['mode']
  const row = (await db.select().from(subscriptions).where(and(
    eq(subscriptions.userId, user.id), eq(subscriptions.provider, 'stripe'), eq(subscriptions.stripeMode, mode),
    eq(subscriptions.status, 'active'), inArray(subscriptions.plan, ['premium_gifts_199_mxn', 'weekly_49_mxn', 'launch_49_mxn']),
  )).orderBy(desc(subscriptions.updatedAt)).limit(1))[0]
  if (!row?.providerCustomerId || !row.providerSubscriptionId) return json({ error: 'No hay una suscripción administrable en este modo de Stripe.' }, { status: 404 })
  try {
    const stripe = stripeClient()
    const subscription = await stripe.subscriptions.retrieve(row.providerSubscriptionId)
    if (subscription.livemode !== (mode === 'live') || subscription.status !== 'active') return json({ error: 'La suscripción ya no está activa en este modo de Stripe.' }, { status: 409 })
    const configurations = await stripe.billingPortal.configurations.list({ active: true, limit: 100 })
    const configuration = configurations.data.find((item) => item.metadata?.app === 'sugar-daddy' && item.metadata?.purpose === 'subscription-management')
    if (!configuration) return json({ error: 'Stripe Billing Portal aún no está configurado para administrar planes.' }, { status: 503 })
    const configuredBaseUrl = process.env.APP_BASE_URL?.trim() || 'https://sugar-daddy.dibot.co'
    const returnUrl = new URL('/', configuredBaseUrl).toString()
    const portalSession = await stripe.billingPortal.sessions.create({ customer: row.providerCustomerId, configuration: configuration.id, return_url: returnUrl })
    return json({ data: { url: portalSession.url } })
  } catch (error) {
    console.error('[billing] Stripe portal session failed:', error instanceof Error ? error.message : String(error))
    return json({ error: 'No se pudo abrir Stripe Billing. Inténtalo de nuevo en un momento.' }, { status: 502 })
  }
}

function stripeClient(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim()
  const mode = stripeMode()
  const expectedPrefix = mode === 'test' ? 'sk_test_' : mode === 'live' ? 'sk_live_' : ''
  if (!expectedPrefix || !secretKey?.startsWith(expectedPrefix)) throw new Error('Stripe key is not configured for the selected mode.')
  return new Stripe(secretKey)
}

function stripeId(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'string') return value.id
  return null
}

async function reconcilePendingCheckout(user: typeof users.$inferSelect, requestedSessionId: string | null) {
  let stripe: Stripe
  try { stripe = stripeClient() }
  catch { return }

  const filters = [
    eq(paymentEvents.userId, user.id),
    eq(paymentEvents.provider, 'stripe'),
    eq(paymentEvents.type, 'stripe_checkout_created'),
    eq(paymentEvents.status, 'pending'),
  ]
  if (requestedSessionId) filters.push(eq(paymentEvents.externalId, requestedSessionId))
  const attempts = await db.select().from(paymentEvents).where(and(...filters)).orderBy(desc(paymentEvents.createdAt)).limit(requestedSessionId ? 1 : 5)
  const mode = stripeMode()

  for (const attempt of attempts) {
    if (!attempt.externalId || !/^cs_(test|live)_/.test(attempt.externalId)) continue
    try {
      const details = attempt.payload ? JSON.parse(attempt.payload) as { plan?: string } : {}
      const plan = details.plan === 'premium_gifts_199_mxn' ? 'premium_gifts_199_mxn' : 'weekly_49_mxn'
      const priceMxn = plan === 'premium_gifts_199_mxn' ? 199 : 49
      const checkoutSession = await stripe.checkout.sessions.retrieve(attempt.externalId)
      // El semanal pasó de pago único a suscripción: se aceptan sesiones antiguas en modo payment.
      const expectedMode = plan === 'premium_gifts_199_mxn' || checkoutSession.mode === 'subscription' ? 'subscription' : 'payment'
      const references = [checkoutSession.metadata?.appUserId, checkoutSession.client_reference_id].filter((value): value is string => Boolean(value))
      const belongsToUser = references.length > 0 && references.every((value) => value === user.id)
      const paid = belongsToUser
        && checkoutSession.livemode === (mode === 'live')
        && checkoutSession.status === 'complete'
        && checkoutSession.mode === expectedMode
        && checkoutSession.currency?.toLowerCase() === 'mxn'
        && checkoutSession.amount_total === priceMxn * 100
        && ['paid', 'no_payment_required'].includes(checkoutSession.payment_status)

      if (!paid) continue

      const now = new Date()
      const subscriptionId = stripeId(checkoutSession.subscription)
      const customerId = stripeId(checkoutSession.customer)
      if (plan === 'weekly_49_mxn') {
        await upsertStripeSubscription(user.id, subscriptionId, customerId, 'active', now, null, plan, mode)
        await grantWeeklyAccess(user.id, now)
      } else {
        await upsertStripeSubscription(user.id, subscriptionId, customerId, 'active', now, null, plan, mode)
        await grantPremiumAccess(user.id, now)
      }
      await db.update(paymentEvents).set({
        status: 'paid',
        amountMxn: priceMxn,
        payload: JSON.stringify({ currency: 'mxn', recurring: Boolean(subscriptionId), plan, reconciledBy: 'checkout_session', subscriptionId, customerId }),
      }).where(eq(paymentEvents.id, attempt.id))
      return
    } catch {
      // Webhook processing remains authoritative if Stripe's API is temporarily unavailable.
      return
    }
  }
}

async function findStripeSubscription(subscriptionId: string, mode = stripeMode()) {
  return (await db.select().from(subscriptions).where(and(eq(subscriptions.provider, 'stripe'), eq(subscriptions.stripeMode, mode), eq(subscriptions.providerSubscriptionId, subscriptionId))).limit(1))[0] ?? null
}

async function upsertStripeSubscription(userId: string, subscriptionId: string | null, customerId: string | null, status: string, now: Date, nextBillingAt: Date | null = null, plan = 'weekly_49_mxn', mode = stripeMode()) {
  if (!subscriptionId) return
  const existing = await findStripeSubscription(subscriptionId, mode)
  const priceMxn = plan === 'premium_gifts_199_mxn' ? 199 : 49
  const fields = { stripeMode: mode, providerCustomerId: customerId, plan, priceMxn, status, nextBillingAt, updatedAt: now }
  if (existing) await db.update(subscriptions).set(fields).where(eq(subscriptions.id, existing.id))
  else await db.insert(subscriptions).values({ id: randomUUID(), userId, provider: 'stripe', providerSubscriptionId: subscriptionId, ...fields, createdAt: now })
}

function subscriptionPeriodEnd(subscription: Stripe.Subscription): Date | null {
  const data = subscription as unknown as { items?: { data?: Array<{ current_period_end?: number }> }; current_period_end?: number }
  const seconds = data.items?.data?.[0]?.current_period_end ?? data.current_period_end
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null
}

async function setStripeUserPaid(userId: string, paid: boolean, now: Date) {
  const user = await findUser(userId)
  if (!user || isFreeAdultMan(user)) return
  await db.update(users).set(paid
    ? { status: 'active', plan: 'weekly_49_mxn', paidAt: now, updatedAt: now }
    : { status: 'pending_payment', plan: null, updatedAt: now },
  ).where(eq(users.id, userId))
}

/** Correos de pago: confirmación de la primera compra y aviso de cobro fallido (uno por evento). */
async function paymentEmail(userId: string, kind: 'confirmed' | 'failed', plan: string, reference: string) {
  const user = await findUser(userId)
  if (!user || user.isTestAccount) return
  viewerPremiumCache.delete(user.id)
  const template = kind === 'confirmed' ? emailTemplates.paymentConfirmed(user.name, plan === 'premium_gifts_199_mxn' ? 'premium_gifts_199_mxn' : 'weekly_49_mxn') : emailTemplates.paymentFailed(user.name)
  void sendEmailOnce(user.id, user.email, `email_payment_${kind}`, reference, template)
}

async function stripeWebhook(request: Request) {
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  const signature = request.headers.get('stripe-signature')
  if (!endpointSecret?.startsWith('whsec_') || !process.env.STRIPE_SECRET_KEY?.trim()) return json({ error: 'Configura STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET.' }, { status: 503 })
  if (!signature) return json({ error: 'Falta la firma Stripe-Signature.' }, { status: 400 })

  let stripe: Stripe
  try { stripe = stripeClient() }
  catch { return json({ error: 'La clave Stripe no coincide con STRIPE_MODE.' }, { status: 503 }) }
  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(Buffer.from(await request.arrayBuffer()), signature, endpointSecret)
  } catch {
    return json({ error: 'Firma de Stripe inválida.' }, { status: 400 })
  }
  const mode = stripeMode()
  if (event.livemode !== (mode === 'live')) return json({ error: 'El evento recibido no corresponde al modo de Stripe configurado.' }, { status: 400 })

  const supportedEvents = new Set([
    'checkout.session.completed',
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
    'invoice.paid',
    'invoice.payment_failed',
    'customer.subscription.updated',
    'customer.subscription.deleted',
  ])
  if (!supportedEvents.has(event.type)) return json({ received: true })
  const duplicate = (await db.select({ id: paymentEvents.id }).from(paymentEvents).where(and(eq(paymentEvents.provider, 'stripe'), eq(paymentEvents.externalId, event.id))).limit(1))[0]
  if (duplicate) return json({ received: true, duplicate: true })

  const now = new Date(event.created * 1000)
  let userId: string | null
  let subscriptionId: string | null
  let customerId: string | null
  let amountMxn: number | null
  let status: string

  if (event.type.startsWith('checkout.session.')) {
    const checkoutSession = event.data.object as Stripe.Checkout.Session
    userId = checkoutSession.metadata?.appUserId ?? checkoutSession.client_reference_id
    const plan = checkoutSession.metadata?.appPlan === 'premium_gifts_199_mxn' ? 'premium_gifts_199_mxn' : 'weekly_49_mxn'
    const priceMxn = plan === 'premium_gifts_199_mxn' ? 199 : 49
    subscriptionId = stripeId(checkoutSession.subscription)
    customerId = stripeId(checkoutSession.customer)
    amountMxn = checkoutSession.amount_total == null ? null : Math.round(checkoutSession.amount_total / 100)
    const expectedMode = plan === 'premium_gifts_199_mxn' || checkoutSession.mode === 'subscription' ? 'subscription' : 'payment'
    const paid = checkoutSession.mode === expectedMode
      && checkoutSession.currency?.toLowerCase() === 'mxn'
      && checkoutSession.amount_total === priceMxn * 100
      && ['paid', 'no_payment_required'].includes(checkoutSession.payment_status)
      && ['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
    status = paid ? 'paid' : event.type === 'checkout.session.async_payment_failed' ? 'failed' : 'pending'
    if (userId && await findUser(userId)) {
      if (plan === 'weekly_49_mxn') {
        if (subscriptionId) await upsertStripeSubscription(userId, subscriptionId, customerId, paid ? 'active' : 'incomplete', now, null, plan, mode)
        if (paid) await grantWeeklyAccess(userId, now)
      } else {
        await upsertStripeSubscription(userId, subscriptionId, customerId, paid ? 'active' : 'incomplete', now, null, plan, mode)
        if (paid) await grantPremiumAccess(userId, now)
      }
      if (paid) await paymentEmail(userId, 'confirmed', plan, subscriptionId ?? checkoutSession.id)
    } else {
      status = 'orphaned'
      userId = null
    }
  } else if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as Stripe.Invoice
    const invoiceData = invoice as unknown as {
      subscription?: string | { id: string } | null
      parent?: { subscription_details?: { subscription?: string | { id: string } | null; metadata?: Record<string, string> | null } | null }
    }
    subscriptionId = stripeId(invoiceData.subscription ?? invoiceData.parent?.subscription_details?.subscription)
    const mappedSubscription = subscriptionId ? await findStripeSubscription(subscriptionId, mode) : null
    userId = invoiceData.parent?.subscription_details?.metadata?.appUserId ?? mappedSubscription?.userId ?? null
    const plan = mappedSubscription?.plan ?? invoiceData.parent?.subscription_details?.metadata?.appPlan ?? 'weekly_49_mxn'
    const priceMxn = plan === 'premium_gifts_199_mxn' ? 199 : 49
    customerId = stripeId(invoice.customer)
    amountMxn = Math.round((event.type === 'invoice.paid' ? invoice.amount_paid : invoice.amount_due) / 100)
    const user = userId ? await findUser(userId) : null
    if (user && subscriptionId) {
      const paid = event.type === 'invoice.paid' && invoice.currency?.toLowerCase() === 'mxn' && invoice.amount_paid === priceMxn * 100
      status = paid ? 'paid' : event.type === 'invoice.payment_failed' ? 'failed' : 'unverified'
      await upsertStripeSubscription(user.id, subscriptionId, customerId, paid ? 'active' : 'past_due', now, null, plan, mode)
      if (plan === 'premium_gifts_199_mxn') { if (paid) await grantPremiumAccess(user.id, now) }
      else if (paid) await grantWeeklyAccess(user.id, now)
      else await setStripeUserPaid(user.id, false, now)
      if (event.type === 'invoice.payment_failed') await paymentEmail(user.id, 'failed', plan, invoice.id ?? event.id)
    } else {
      status = 'orphaned'
      userId = null
    }
  } else {
    const subscription = event.data.object as Stripe.Subscription
    subscriptionId = subscription.id
    customerId = stripeId(subscription.customer)
    amountMxn = null
    const mappedSubscription = await findStripeSubscription(subscriptionId, mode)
    const plan = mappedSubscription?.plan ?? subscription.metadata?.appPlan ?? 'weekly_49_mxn'
    userId = subscription.metadata?.appUserId ?? mappedSubscription?.userId ?? null
    const user = userId ? await findUser(userId) : null
    if (user) {
      const canceled = event.type === 'customer.subscription.deleted' || subscription.status === 'canceled'
      status = canceled ? 'canceled' : `subscription_${subscription.status}`
      await upsertStripeSubscription(user.id, subscriptionId, customerId, canceled ? 'canceled' : subscription.status, now, subscriptionPeriodEnd(subscription), plan, mode)
      if (plan !== 'premium_gifts_199_mxn' && (canceled || ['past_due', 'unpaid', 'incomplete_expired'].includes(subscription.status))) await setStripeUserPaid(user.id, false, now)
    } else {
      status = 'orphaned'
      userId = null
    }
  }

  await db.insert(paymentEvents).values({
    id: randomUUID(),
    userId,
    provider: 'stripe',
    externalId: event.id,
    type: event.type,
    amountMxn,
    status,
    payload: JSON.stringify({ objectId: subscriptionId ?? customerId, subscriptionId, customerId }),
    createdAt: now,
  }).onConflictDoNothing()
  return json({ received: true })
}

const giftIcons = new Set(['plane', 'shirt', 'gem', 'bag', 'footprints', 'gift', 'flower', 'heart', 'sparkles', 'coffee', 'star'])
const giftTones = new Set(['sky', 'rose', 'lilac', 'gold', 'mint'])

/** Regalos con los datos visuales de su categoría. `onlyActive` deja fuera regalos o categorías ocultos. */
async function giftCatalogRows(onlyActive: boolean) {
  const rows = await db.select({
    id: giftCatalog.id, category: giftCategories.name, categoryId: giftCatalog.categoryId, label: giftCatalog.label, description: giftCatalog.description,
    icon: giftCategories.icon, tone: giftCategories.tone, active: giftCatalog.active, categoryActive: giftCategories.active, position: giftCatalog.position, categoryPosition: giftCategories.position,
  }).from(giftCatalog).innerJoin(giftCategories, eq(giftCatalog.categoryId, giftCategories.id)).orderBy(asc(giftCategories.position), asc(giftCatalog.position))
  return onlyActive ? rows.filter((row) => row.active && row.categoryActive) : rows
}

/** Catálogo activo (lo administra el panel admin, sin publicar la app). */
async function activeGiftCatalog() {
  return (await giftCatalogRows(true)).map(({ id, category, categoryId, label, description, icon, tone }) => ({ id, category, categoryId, label, description, icon, tone }))
}

async function listGiftCatalog(request: Request) {
  await usableUser(request)
  return json({ data: await activeGiftCatalog() })
}

/** Último regalo que este usuario envió en el match y cuándo puede enviar el siguiente. */
async function giftCooldown(matchId: string, senderId: string) {
  const last = (await db.select({ createdAt: messages.createdAt }).from(messages).where(and(eq(messages.matchId, matchId), eq(messages.senderId, senderId), eq(messages.kind, 'gift'))).orderBy(desc(messages.createdAt)).limit(1))[0]
  const lastAt = last?.createdAt ?? null
  const nextAt = lastAt && lastAt.getTime() + giftCooldownMs > Date.now() ? new Date(lastAt.getTime() + giftCooldownMs) : null
  return { lastAt, nextAt }
}

async function sendGift(request: Request, matchId: string) {
  const user = await usableUser(request)
  if (user.role !== 'man') return json({ error: 'Solo los hombres pueden enviar regalos.' }, { status: 403 })
  if (!await hasPremiumGiftAccess(user)) return paymentRequiredResponse('premium_gifts')
  const match = await openMatchFor(matchId, user)
  if (!match || match.status !== 'mutual') return json({ error: 'Solo puedes enviar regalos a tus matches.' }, { status: 404 })
  const otherId = match.userAId === user.id ? match.userBId : match.userAId
  const other = await findUser(otherId)
  if (!other || other.role !== 'woman' || !isActive(other)) return json({ error: 'Esta persona no puede recibir regalos ahora.' }, { status: 400 })
  const body = await readJson<{ giftId?: string }>(request)
  const giftId = text(body.giftId, 'El regalo', 80)
  const gift = (await activeGiftCatalog()).find((item) => item.id === giftId)
  if (!gift) return json({ error: 'Ese regalo ya no está disponible.' }, { status: 404 })
  const { nextAt } = await giftCooldown(match.id, user.id)
  if (nextAt) return json({ error: 'Ya enviaste un regalo a esta persona hoy. Podrás enviar otro en 24 horas.', nextGiftAt: nextAt.toISOString() }, { status: 429 })
  const message = { id: randomUUID(), matchId: match.id, senderId: user.id, body: `Te envió un regalo: ${gift.label}`, kind: 'gift', giftId: gift.id, createdAt: new Date() }
  await db.insert(messages).values(message)
  await markMatchRead(match.id, user.id)
  await notifyUser(otherId, { kind: 'gift', actorId: user.id, matchId: match.id, title: `${user.name} te envió un regalo`, body: `${gift.label}. Ábrelo en Sugar.` })
  return json({ data: { message, gift, nextGiftAt: new Date(message.createdAt.getTime() + giftCooldownMs).toISOString() } }, { status: 201 })
}

/** Ella ve los regalos recibidos; él ve sus matches con el último regalo y el próximo disponible. */
async function listGifts(request: Request) {
  const user = await usableUser(request)
  const premium = await hasPremiumGiftAccess(user)
  const catalog = new Map((await giftCatalogRows(false)).map(({ id, category, categoryId, label, description, icon, tone }) => [id, { id, category, categoryId, label, description, icon, tone }]))
  const blocked = new Set(await blockedUserIds(user.id))
  const rows = await db.select().from(matches).where(or(eq(matches.userAId, user.id), eq(matches.userBId, user.id))).orderBy(desc(matches.createdAt))
  const matchList = []
  const received = []
  const sentGifts = []
  for (const match of rows) {
    if (match.status !== 'mutual') continue
    const otherId = match.userAId === user.id ? match.userBId : match.userAId
    if (blocked.has(otherId)) continue
    const other = await findUser(otherId)
    if (!other || !isActive(other)) continue
    const profile = await profileWithPhotos(other, user)
    const giftMessages = await db.select().from(messages).where(and(eq(messages.matchId, match.id), eq(messages.kind, 'gift'))).orderBy(desc(messages.createdAt))
    for (const message of giftMessages) {
      if (message.senderId === user.id || !message.giftId) continue
      received.push({ id: message.id, matchId: match.id, createdAt: isoDate(message.createdAt), openedAt: isoDate(message.openedAt), sender: profile, gift: premium ? catalog.get(message.giftId) ?? null : null })
    }
    const sent = giftMessages.filter((message) => message.senderId === user.id)
    for (const message of sent) sentGifts.push({ id: message.id, matchId: match.id, createdAt: isoDate(message.createdAt), openedAt: isoDate(message.openedAt), recipient: profile, gift: premium && message.giftId ? catalog.get(message.giftId) ?? null : null })
    const { nextAt } = await giftCooldown(match.id, user.id)
    matchList.push({ id: match.id, createdAt: isoDate(match.createdAt), user: profile, giftsSent: sent.length, lastGift: sent[0]?.giftId ? catalog.get(sent[0].giftId) ?? null : null, lastGiftAt: isoDate(sent[0]?.createdAt), nextGiftAt: isoDate(nextAt) })
  }
  const byDate = (a: { createdAt: string | null }, b: { createdAt: string | null }) => String(b.createdAt).localeCompare(String(a.createdAt))
  received.sort(byDate)
  sentGifts.sort(byDate)
  return json({ data: { canSend: user.role === 'man' && premium, canReceive: user.role === 'woman' && premium, premium, matches: matchList, received, sent: sentGifts, unopened: received.filter((item) => !item.openedAt).length } })
}

/** La destinataria abre su regalo; el remitente lo ve como abierto. */
async function openGift(request: Request, messageId: string) {
  const user = await usableUser(request)
  if (!await hasPremiumGiftAccess(user)) return paymentRequiredResponse('premium_gifts')
  const message = (await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.kind, 'gift'))).limit(1))[0]
  if (!message || message.senderId === user.id || !(await openMatchFor(message.matchId, user))) return json({ error: 'Regalo no encontrado.' }, { status: 404 })
  const openedAt = message.openedAt ?? new Date()
  if (!message.openedAt) await db.update(messages).set({ openedAt }).where(eq(messages.id, message.id))
  return json({ data: { id: message.id, openedAt: openedAt.toISOString() } })
}

// ---------- Administración de regalos ----------
function giftIcon(value: unknown) { const icon = String(value ?? 'gift'); if (!giftIcons.has(icon)) throw new Error('El ícono no es válido.'); return icon }
function giftTone(value: unknown) { const tone = String(value ?? 'sky'); if (!giftTones.has(tone)) throw new Error('El color no es válido.'); return tone }

async function adminGiftData() {
  const categories = await db.select().from(giftCategories).orderBy(asc(giftCategories.position))
  const items = await db.select().from(giftCatalog).orderBy(asc(giftCatalog.position))
  const sentRows = await db.select({ giftId: messages.giftId, value: count() }).from(messages).where(eq(messages.kind, 'gift')).groupBy(messages.giftId)
  const sent = new Map(sentRows.map((row) => [row.giftId, Number(row.value)]))
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const recent = Number((await db.select({ value: count() }).from(messages).where(and(eq(messages.kind, 'gift'), gt(messages.createdAt, since))))[0]?.value ?? 0)
  return {
    categories: categories.map((category) => ({ ...category, items: items.filter((item) => item.categoryId === category.id).length, sent: items.filter((item) => item.categoryId === category.id).reduce((total, item) => total + (sent.get(item.id) ?? 0), 0) })),
    items: items.map((item) => ({ id: item.id, categoryId: item.categoryId, label: item.label, description: item.description, position: item.position, active: item.active, sent: sent.get(item.id) ?? 0 })),
    stats: { sentTotal: [...sent.values()].reduce((total, value) => total + value, 0), sent30d: recent },
  }
}

async function adminGifts(request: Request) {
  await requireRole(request, 'admin')
  return json({ data: await adminGiftData() })
}

async function adminCreateGiftCategory(request: Request) {
  await requireRole(request, 'admin')
  const body = await readJson<{ name?: string; icon?: string; tone?: string }>(request)
  const name = text(body.name, 'El nombre de la categoría', 40)
  if ((await db.select().from(giftCategories).where(sql`lower(${giftCategories.name}) = ${name.toLowerCase()}`).limit(1))[0]) return json({ error: 'Ya existe una categoría con ese nombre.' }, { status: 409 })
  const last = (await db.select({ value: sql<number>`coalesce(max(${giftCategories.position}), 0)` }).from(giftCategories))[0]?.value ?? 0
  await db.insert(giftCategories).values({ id: randomUUID(), name, icon: giftIcon(body.icon), tone: giftTone(body.tone), position: Number(last) + 1, active: true })
  return json({ data: await adminGiftData() }, { status: 201 })
}

async function adminUpdateGiftCategory(request: Request, id: string) {
  await requireRole(request, 'admin')
  const current = (await db.select().from(giftCategories).where(eq(giftCategories.id, id)).limit(1))[0]
  if (!current) return json({ error: 'Categoría no encontrada.' }, { status: 404 })
  const body = await readJson<{ name?: string; icon?: string; tone?: string; active?: boolean; move?: 'up' | 'down' }>(request)
  const name = body.name === undefined ? current.name : text(body.name, 'El nombre de la categoría', 40)
  if (name.toLowerCase() !== current.name.toLowerCase() && (await db.select().from(giftCategories).where(sql`lower(${giftCategories.name}) = ${name.toLowerCase()}`).limit(1))[0]) return json({ error: 'Ya existe una categoría con ese nombre.' }, { status: 409 })
  await db.update(giftCategories).set({ name, icon: body.icon === undefined ? current.icon : giftIcon(body.icon), tone: body.tone === undefined ? current.tone : giftTone(body.tone), active: body.active === undefined ? current.active : Boolean(body.active) }).where(eq(giftCategories.id, id))
  if (name !== current.name) await db.update(giftCatalog).set({ category: name }).where(eq(giftCatalog.categoryId, id))
  if (body.move === 'up' || body.move === 'down') {
    const ordered = await db.select().from(giftCategories).orderBy(asc(giftCategories.position))
    const index = ordered.findIndex((row) => row.id === id)
    const swap = ordered[body.move === 'up' ? index - 1 : index + 1]
    if (swap) {
      await db.update(giftCategories).set({ position: swap.position }).where(eq(giftCategories.id, id))
      await db.update(giftCategories).set({ position: current.position === swap.position ? swap.position + 1 : current.position }).where(eq(giftCategories.id, swap.id))
    }
  }
  return json({ data: await adminGiftData() })
}

async function adminDeleteGiftCategory(request: Request, id: string) {
  await requireRole(request, 'admin')
  const items = Number((await db.select({ value: count() }).from(giftCatalog).where(eq(giftCatalog.categoryId, id)))[0]?.value ?? 0)
  if (items > 0) return json({ error: 'La categoría tiene regalos. Muévelos u ocúltala en lugar de eliminarla.' }, { status: 409 })
  await db.delete(giftCategories).where(eq(giftCategories.id, id))
  return json({ data: await adminGiftData() })
}

async function adminCreateGift(request: Request) {
  await requireRole(request, 'admin')
  const body = await readJson<{ categoryId?: string; label?: string; description?: string }>(request)
  const category = (await db.select().from(giftCategories).where(eq(giftCategories.id, text(body.categoryId, 'La categoría', 80))).limit(1))[0]
  if (!category) return json({ error: 'Elige una categoría válida.' }, { status: 400 })
  const last = (await db.select({ value: sql<number>`coalesce(max(${giftCatalog.position}), 0)` }).from(giftCatalog).where(eq(giftCatalog.categoryId, category.id)))[0]?.value ?? 0
  await db.insert(giftCatalog).values({ id: randomUUID(), category: category.name, categoryId: category.id, label: text(body.label, 'El nombre del regalo', 60), description: optionalText(body.description, 140) ?? '', position: Number(last) + 1, active: true })
  return json({ data: await adminGiftData() }, { status: 201 })
}

async function adminUpdateGift(request: Request, id: string) {
  await requireRole(request, 'admin')
  const current = (await db.select().from(giftCatalog).where(eq(giftCatalog.id, id)).limit(1))[0]
  if (!current) return json({ error: 'Regalo no encontrado.' }, { status: 404 })
  const body = await readJson<{ categoryId?: string; label?: string; description?: string; active?: boolean }>(request)
  let category = null
  if (body.categoryId !== undefined) {
    category = (await db.select().from(giftCategories).where(eq(giftCategories.id, String(body.categoryId))).limit(1))[0]
    if (!category) return json({ error: 'Elige una categoría válida.' }, { status: 400 })
  }
  await db.update(giftCatalog).set({
    label: body.label === undefined ? current.label : text(body.label, 'El nombre del regalo', 60),
    description: body.description === undefined ? current.description : optionalText(body.description, 140) ?? '',
    active: body.active === undefined ? current.active : Boolean(body.active),
    ...(category ? { categoryId: category.id, category: category.name } : {}),
  }).where(eq(giftCatalog.id, id))
  return json({ data: await adminGiftData() })
}

/** Un regalo ya enviado no se borra (los chats lo muestran): se oculta. */
async function adminDeleteGift(request: Request, id: string) {
  await requireRole(request, 'admin')
  const sent = Number((await db.select({ value: count() }).from(messages).where(and(eq(messages.kind, 'gift'), eq(messages.giftId, id))))[0]?.value ?? 0)
  if (sent > 0) await db.update(giftCatalog).set({ active: false }).where(eq(giftCatalog.id, id))
  else await db.delete(giftCatalog).where(eq(giftCatalog.id, id))
  return json({ data: await adminGiftData(), archived: sent > 0 })
}

async function adminOverview(request: Request) {
  await requireRole(request, 'admin')
  const activeSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const [allUsers, realUsers, activeUsers, activeRealUsers, activeQaUsers, suspendedUsers, suspendedRealUsers, qaUsers, activeChats, activeSupport] = await Promise.all([
    db.select({ value: count() }).from(users),
    db.select({ value: count() }).from(users).where(eq(users.isTestAccount, false)),
    db.select({ value: count() }).from(users).where(eq(users.status, 'active')),
    db.select({ value: count() }).from(users).where(and(eq(users.status, 'active'), eq(users.isTestAccount, false))),
    db.select({ value: count() }).from(users).where(and(eq(users.status, 'active'), eq(users.isTestAccount, true))),
    db.select({ value: count() }).from(users).where(eq(users.status, 'suspended')),
    db.select({ value: count() }).from(users).where(and(eq(users.status, 'suspended'), eq(users.isTestAccount, false))),
    db.select({ value: count() }).from(users).where(eq(users.isTestAccount, true)),
    db.select({ value: sql<number>`count(distinct ${messages.matchId})` }).from(messages).where(gt(messages.createdAt, activeSince)),
    db.select({ value: sql<number>`count(distinct ${supportMessages.userId})` }).from(supportMessages).where(gt(supportMessages.createdAt, activeSince)),
  ])
  const [newReal30d, likes30d, mutualMatches, pushDevices] = await Promise.all([
    db.select({ value: count() }).from(users).where(and(eq(users.isTestAccount, false), gt(users.createdAt, activeSince))),
    db.select({ value: count() }).from(swipes).where(and(eq(swipes.action, 'like'), gt(swipes.createdAt, activeSince))),
    db.select({ value: count() }).from(matches).where(eq(matches.status, 'mutual')),
    db.select({ value: count() }).from(pushTokens),
  ])
  const [pendingPhotos, safetyCounts, giftsSent, giftCategoryCount] = await Promise.all([
    db.select({ value: count() }).from(userPhotos).where(sql`${userPhotos.moderationStatus} IN ('pending', 'review', 'processing')`),
    safetyReportCounts(),
    db.select({ value: count() }).from(messages).where(and(eq(messages.kind, 'gift'), gt(messages.createdAt, activeSince))),
    db.select({ value: count() }).from(giftCategories).where(eq(giftCategories.active, true)),
  ])
  return json({ data: {
    total: Number(allUsers[0]?.value ?? 0),
    realTotal: Number(realUsers[0]?.value ?? 0),
    active: Number(activeUsers[0]?.value ?? 0),
    activeReal: Number(activeRealUsers[0]?.value ?? 0),
    activeQa: Number(activeQaUsers[0]?.value ?? 0),
    qaTotal: Number(qaUsers[0]?.value ?? 0),
    suspended: Number(suspendedUsers[0]?.value ?? 0),
    suspendedReal: Number(suspendedRealUsers[0]?.value ?? 0),
    conversationsActive: Number(activeChats[0]?.value ?? 0) + Number(activeSupport[0]?.value ?? 0),
    pendingPhotos: Number(pendingPhotos[0]?.value ?? 0),
    openReports: safetyCounts.active,
    urgentReports: safetyCounts.urgentActive,
    safetyNotificationsConfigured: safetyNotificationsConfigured(),
    messaging: await adminMessagingSummary(),
    giftsSent30d: Number(giftsSent[0]?.value ?? 0),
    giftCategories: Number(giftCategoryCount[0]?.value ?? 0),
    newReal30d: Number(newReal30d[0]?.value ?? 0),
    likes30d: Number(likes30d[0]?.value ?? 0),
    matchesTotal: Number(mutualMatches[0]?.value ?? 0),
    pushDevices: Number(pushDevices[0]?.value ?? 0),
    pushConfigured: pushConfigured(),
  } })
}

type AdminActivity = {
  support: typeof supportMessages.$inferSelect[]
  matches: Array<{ id: string; createdAt: string | null; status: string; user: ReturnType<typeof publicUser>; messages: Array<typeof messages.$inferSelect> }>
  unreadCount: number
  lastActivityAt: string | null
}

async function adminActivityForUser(userId: string): Promise<AdminActivity> {
  const user = await findUser(userId)
  if (!user) throw json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const [supportRows, matchRows, readRow] = await Promise.all([
    db.select().from(supportMessages).where(eq(supportMessages.userId, userId)).orderBy(asc(supportMessages.createdAt)),
    db.select().from(matches).where(or(eq(matches.userAId, userId), eq(matches.userBId, userId))).orderBy(desc(matches.createdAt)),
    db.select().from(adminUserReads).where(eq(adminUserReads.userId, userId)).limit(1),
  ])
  const matchIds = matchRows.map((match) => match.id)
  const matchMessageRows = matchIds.length ? await db.select().from(messages).where(inArray(messages.matchId, matchIds)).orderBy(asc(messages.createdAt)) : []
  const messagesByMatch = new Map<string, typeof matchMessageRows>()
  for (const message of matchMessageRows) messagesByMatch.set(message.matchId, [...(messagesByMatch.get(message.matchId) ?? []), message])
  const readAt = readRow[0]?.lastReadAt?.getTime() ?? 0
  const unreadSupport = supportRows.filter((message) => message.senderRole === 'user' && message.createdAt.getTime() > readAt).length
  const unreadMatches = matchMessageRows.filter((message) => message.senderId !== userId && message.createdAt.getTime() > readAt).length
  const activities = [...supportRows.map((message) => message.createdAt), ...matchMessageRows.map((message) => message.createdAt)]
  const lastActivity = activities.sort((a, b) => b.getTime() - a.getTime())[0] ?? null
  const resultMatches = await Promise.all(matchRows.map(async (match) => {
    const otherId = match.userAId === userId ? match.userBId : match.userAId
    const other = await findUser(otherId)
    return { id: match.id, createdAt: isoDate(match.createdAt), status: match.status, user: other ? publicUser(other) : publicUser(user), messages: messagesByMatch.get(match.id) ?? [] }
  }))
  return { support: supportRows, matches: resultMatches, unreadCount: unreadSupport + unreadMatches, lastActivityAt: isoDate(lastActivity) }
}

async function adminInbox(request: Request) {
  await requireRole(request, 'admin')
  const params = new URL(request.url).searchParams
  const query = params.get('q')?.trim().toLowerCase() ?? ''
  const filter = params.get('filter') ?? 'all'
  const rows = await db.select().from(users).orderBy(desc(users.updatedAt)).limit(250)
  const data = (await Promise.all(rows.map(async (user) => {
    if (query && !`${user.name} ${user.email} ${user.city}`.toLowerCase().includes(query)) return null
    if (filter === 'qa' && !user.isTestAccount) return null
    const activity = await adminActivityForUser(user.id)
    if (filter === 'unread' && activity.unreadCount === 0) return null
    if (filter === 'messages' && activity.support.length === 0 && activity.matches.every((match) => match.messages.length === 0)) return null
    return { ...ownUser(user), isTestAccount: user.isTestAccount, unreadCount: activity.unreadCount, lastActivityAt: activity.lastActivityAt, supportCount: activity.support.length, matchCount: activity.matches.length }
  }))).filter(Boolean)
  return json({ data, total: data.length })
}

async function adminUserActivity(request: Request, userId: string) {
  await requireRole(request, 'admin')
  const user = await findUser(userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  return json({ data: { user: { ...ownUser(user), isTestAccount: user.isTestAccount }, activity: await adminActivityForUser(userId) } })
}

async function adminMarkUserRead(request: Request, userId: string) {
  await requireRole(request, 'admin')
  if (!await findUser(userId)) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const now = new Date()
  await db.insert(adminUserReads).values({ userId, lastReadAt: now, updatedAt: now }).onConflictDoUpdate({ target: adminUserReads.userId, set: { lastReadAt: now, updatedAt: now } })
  return json({ data: { userId, lastReadAt: now.toISOString() } })
}

async function adminUsers(request: Request) {
  await requireRole(request, 'admin')
  const params = new URL(request.url).searchParams
  const query = params.get('q')?.trim() ?? ''
  const scope = params.get('scope') ?? 'real'
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1)
  const pageSize = Math.min(250, Math.max(10, Number(params.get('pageSize') ?? 250) || 250))
  const queryFilter = query ? or(sql`${users.name} like ${`%${query}%`}`, sql`${users.email} like ${`%${query}%`}`, sql`${users.city} like ${`%${query}%`}`) : undefined
  const scopeFilter = scope === 'all' ? undefined : eq(users.isTestAccount, scope === 'qa')
  const where = scopeFilter && queryFilter ? and(scopeFilter, queryFilter) : scopeFilter ?? queryFilter
  const [rows, totalRows] = await Promise.all([
    db.select().from(users).where(where).orderBy(desc(users.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ value: count() }).from(users).where(where),
  ])
  if (!rows.length) return json({ data: [], total: Number(totalRows[0]?.value ?? 0), page, pageSize })
  const userIds = rows.map((user) => user.id)
  const photoRows = await db.select().from(userPhotos).where(inArray(userPhotos.userId, userIds)).orderBy(asc(userPhotos.position))
  const firstPhotoByUser = new Map<string, (typeof photoRows)[number]>()
  for (const photo of photoRows) if (!firstPhotoByUser.has(photo.userId)) firstPhotoByUser.set(photo.userId, photo)
  const data = await Promise.all(rows.map(async (user) => {
    const photo = firstPhotoByUser.get(user.id)
    const ownPhotos = photoRows.filter((row) => row.userId === user.id)
    return { ...ownUser(user), isTestAccount: user.isTestAccount, photoCount: ownPhotos.length, approvedPhotoCount: ownPhotos.filter((row) => row.moderationStatus === 'approved').length, photos: photo ? [{ id: photo.id, position: photo.position, url: await photoUrl(photo.fileKey) }] : [] }
  }))
  return json({ data, total: Number(totalRows[0]?.value ?? 0), page, pageSize })
}

/** Ficha completa de un usuario para el administrador: datos, fotos, actividad y pagos. */
async function adminUserDetail(request: Request, id: string) {
  await requireRole(request, 'admin')
  const user = await findUser(id)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const [photoRows, likesSent, likesReceived, passesSent, matchRows, messagesSent, reportsAgainst, reportsMade, blocksMade, blockedBy, payments, subscriptionRows, devices] = await Promise.all([
    db.select().from(userPhotos).where(eq(userPhotos.userId, id)).orderBy(asc(userPhotos.position)),
    db.select({ value: count() }).from(swipes).where(and(eq(swipes.userId, id), eq(swipes.action, 'like'))),
    db.select({ value: count() }).from(swipes).where(and(eq(swipes.targetUserId, id), eq(swipes.action, 'like'))),
    db.select({ value: count() }).from(swipes).where(and(eq(swipes.userId, id), eq(swipes.action, 'pass'))),
    db.select().from(matches).where(or(eq(matches.userAId, id), eq(matches.userBId, id))).orderBy(desc(matches.createdAt)),
    db.select({ value: count() }).from(messages).where(eq(messages.senderId, id)),
    db.select().from(safetyReports).where(eq(safetyReports.targetUserId, id)).orderBy(desc(safetyReports.createdAt)).limit(50),
    db.select({ value: count() }).from(safetyReports).where(eq(safetyReports.reporterId, id)),
    db.select({ value: count() }).from(blocks).where(eq(blocks.blockerId, id)),
    db.select({ value: count() }).from(blocks).where(eq(blocks.blockedId, id)),
    db.select().from(paymentEvents).where(eq(paymentEvents.userId, id)).orderBy(desc(paymentEvents.createdAt)).limit(30),
    db.select().from(subscriptions).where(eq(subscriptions.userId, id)).orderBy(desc(subscriptions.createdAt)).limit(10),
    db.select({ value: count() }).from(pushTokens).where(eq(pushTokens.userId, id)),
  ])
  const photos = await Promise.all(photoRows.map(async (photo) => ({ id: photo.id, position: photo.position, url: await photoUrl(photo.fileKey), moderationStatus: photo.moderationStatus, moderationReason: photo.moderationReason, createdAt: isoDate(photo.createdAt) })))
  const matchList = (await Promise.all(matchRows.map(async (match) => {
    const otherId = match.userAId === id ? match.userBId : match.userAId
    const other = await findUser(otherId)
    const messageCount = Number((await db.select({ value: count() }).from(messages).where(eq(messages.matchId, match.id)))[0]?.value ?? 0)
    return other ? { id: match.id, status: match.status, requestedBy: match.requestedBy, createdAt: isoDate(match.createdAt), messageCount, other: { id: other.id, name: other.name, age: other.age, city: other.city, email: other.email, isTestAccount: other.isTestAccount } } : null
  }))).filter(Boolean)
  const number = (rows: Array<{ value: number }>) => Number(rows[0]?.value ?? 0)
  return json({ data: {
    user: {
      ...ownUser(user),
      isTestAccount: user.isTestAccount,
      profileIdentity: user.profileIdentity,
      termsAcceptedAt: isoDate(user.termsAcceptedAt),
      updatedAt: isoDate(user.updatedAt),
      weeklyAccessTestUntil: isoDate(user.weeklyAccessTestUntil),
      weeklyAccessLiveUntil: isoDate(user.weeklyAccessLiveUntil),
      premium: await hasPremiumGiftAccess(user),
      weeklyAccess: await hasWeeklyAccess(user),
    },
    photos,
    stats: { likesSent: number(likesSent), likesReceived: number(likesReceived), passesSent: number(passesSent), matches: matchRows.filter((match) => match.status === 'mutual').length, chatRequests: matchRows.filter((match) => match.status === 'request').length, messagesSent: number(messagesSent), reportsReceived: reportsAgainst.length, reportsMade: number(reportsMade), blocksMade: number(blocksMade), blockedBy: number(blockedBy), pushDevices: number(devices) },
    matches: matchList,
    reports: reportsAgainst.map((report) => ({ id: report.id, reason: report.reason, detail: report.description, status: report.status, createdAt: isoDate(report.createdAt) })),
    payments: payments.map((event) => ({ id: event.id, type: event.type, status: event.status, amountMxn: event.amountMxn, provider: event.provider, createdAt: isoDate(event.createdAt) })),
    subscriptions: subscriptionRows.map((row) => ({ id: row.id, plan: row.plan, status: row.status, priceMxn: row.priceMxn, stripeMode: row.stripeMode, nextBillingAt: isoDate(row.nextBillingAt), createdAt: isoDate(row.createdAt) })),
  } })
}

function qaImageKey(value: unknown, role: 'man' | 'woman'): string {
  const file = String(value ?? '')
  const prefix = role === 'man' ? 'male-' : 'female-'
  if (!qaProfileAssets.includes(file as typeof qaProfileAssets[number]) || !file.startsWith(prefix)) throw new Error('Elige una imagen del catálogo disponible para ese perfil.')
  return `/profiles/${file}`
}

async function qaPhotoPayload(file: File) {
  if (file.size === 0) throw new Error('La imagen está vacía.')
  if (file.size > qaPhotoMaxBytes) throw new Error('Cada imagen debe pesar máximo 15 MB.')
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ascii = (start: number, end: number) => String.fromCharCode(...header.slice(start, end))
  let contentType: string | null = null
  let extension = ''
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) { contentType = 'image/jpeg'; extension = 'jpg' }
  else if (header.length >= 8 && header[0] === 0x89 && ascii(1, 4) === 'PNG') { contentType = 'image/png'; extension = 'png' }
  else if (header.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') { contentType = 'image/webp'; extension = 'webp' }
  else if (header.length >= 12 && ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) { contentType = 'image/avif'; extension = 'avif' }
  if (!contentType) throw new Error('Usa una imagen JPG, PNG, WebP o AVIF.')
  return { body: await file.arrayBuffer(), contentType, extension, fileName: file.name.replace(/[^\w .()-]/g, '_').slice(0, 100) || `foto.${extension}` }
}

async function uploadQaPhoto(userId: string, position: number, file: File) {
  const photo = await qaPhotoPayload(file)
  const decision = await moderateImage(photo.body, photo.contentType)
  if (decision.status === 'rejected') throw new Error(decision.reason ?? 'La imagen fue rechazada por contenido no permitido.')
  const saved = await storage.upload({ body: photo.body, fileName: photo.fileName, contentType: photo.contentType, visibility: 'private', key: `profiles/${userId}/${position}-${randomUUID()}.${photo.extension}`, thumbnail: true })
  return { ...saved, decision }
}

async function adminTestUsers(request: Request) {
  await requireRole(request, 'admin')
  const [rows, totalRows, womanRows, manRows, activeRows, suspendedRows] = await Promise.all([
    db.select().from(users).where(eq(users.isTestAccount, true)).orderBy(desc(users.createdAt)).limit(250),
    db.select({ value: count() }).from(users).where(eq(users.isTestAccount, true)),
    db.select({ value: count() }).from(users).where(and(eq(users.isTestAccount, true), eq(users.role, 'woman'))),
    db.select({ value: count() }).from(users).where(and(eq(users.isTestAccount, true), eq(users.role, 'man'))),
    db.select({ value: count() }).from(users).where(and(eq(users.isTestAccount, true), eq(users.status, 'active'))),
    db.select({ value: count() }).from(users).where(and(eq(users.isTestAccount, true), eq(users.status, 'suspended'))),
  ])
  const photos = rows.length ? await db.select().from(userPhotos).where(inArray(userPhotos.userId, rows.map((row) => row.id))).orderBy(asc(userPhotos.position)) : []
  const photosByUser = new Map<string, typeof photos>()
  for (const photo of photos) photosByUser.set(photo.userId, [...(photosByUser.get(photo.userId) ?? []), photo])
  const data = await Promise.all(rows.map(async (user) => ({
    ...ownUser(user),
    isTestAccount: true,
    salary: user.salary,
    photos: await Promise.all((photosByUser.get(user.id) ?? []).map(async (photo) => ({ id: photo.id, position: photo.position, approved: photo.approved, url: await photoUrl(photo.fileKey), key: photo.fileKey }))),
  })))
  return json({ data, total: Number(totalRows[0]?.value ?? 0), roleCounts: { all: Number(totalRows[0]?.value ?? 0), woman: Number(womanRows[0]?.value ?? 0), man: Number(manRows[0]?.value ?? 0) }, statusCounts: { active: Number(activeRows[0]?.value ?? 0), suspended: Number(suspendedRows[0]?.value ?? 0) }, imageCatalog: qaProfileAssets })
}

async function adminCreateTestUser(request: Request) {
  await requireRole(request, 'admin')
  if (request.headers.get('content-type')?.toLowerCase().includes('multipart/form-data')) {
    const form = await request.formData()
    const formText = (key: string) => { const value = form.get(key); return typeof value === 'string' ? value : undefined }
    const roleValue = formText('role')
    if (roleValue !== 'man' && roleValue !== 'woman') throw new Error('Elige si el perfil de prueba es de hombre o mujer.')
    const role = roleValue
    const name = text(formText('name'), 'El nombre', 120)
    const age = ageValue(formText('age'))
    const city = mexicanCityValue(formText('city'))
    const files = form.getAll('photos').filter((value): value is File => value instanceof File)
    if (files.length !== minimumProfilePhotos) throw new Error('Selecciona exactamente tres imágenes para el perfil.')
    const email = formText('email') ? emailValue(formText('email')) : `qa-${randomUUID().slice(0, 12)}@sugar.test`
    if (await findUserByEmail(email)) return json({ error: 'Ese correo ya está registrado.' }, { status: 409 })
    const password = formText('password')?.trim() || `Sugar-${randomBytes(6).toString('hex')}!`
    if (password.length < 8 || password.length > 128) throw new Error('La contraseña debe tener entre 8 y 128 caracteres.')
    const now = new Date()
    const userId = randomUUID()
    const user = {
      id: userId,
      email,
      passwordHash: await hashPassword(password),
      role,
      profileIdentity: role,
      name,
      age,
      country: 'México',
      city,
      bio: optionalText(formText('bio'), 600) ?? '',
      occupation: role === 'man' ? optionalText(formText('occupation'), 160) : null,
      salary: role === 'man' ? optionalText(formText('salary'), 120) : null,
      status: 'active',
      isTestAccount: true,
      termsAcceptedAt: now,
      notificationsEnabled: false,
      createdAt: now,
      updatedAt: now,
    }
    const savedPhotos: Array<{ position: number; key: string; decision: PhotoModerationResult }> = []
    let userInserted = false
    try {
      for (const [position, file] of files.entries()) {
        const saved = await uploadQaPhoto(userId, position, file)
        savedPhotos.push({ position, key: saved.key, decision: saved.decision })
      }
      await db.insert(users).values(user)
      userInserted = true
      for (const { position, key, decision } of savedPhotos) {
        const photoId = randomUUID()
        await db.insert(userPhotos).values({ id: photoId, userId, fileKey: key, position, ...moderationPhotoFields(decision, now), createdAt: now })
        await storeModerationEvent(photoId, userId, decision, now)
      }
      const created = await findUser(userId)
      return json({ data: created ? { ...ownUser(created), isTestAccount: true, photos: await photosFor(userId) } : null, credentials: { email, password } }, { status: 201 })
    } catch (error) {
      if (userInserted) {
        await db.delete(userPhotos).where(eq(userPhotos.userId, userId)).catch(() => undefined)
        await db.delete(users).where(eq(users.id, userId)).catch(() => undefined)
      }
      await Promise.all(savedPhotos.map(({ key }) => storage.delete(key).catch(() => undefined)))
      throw error
    }
  }
  const body = await readJson<{ email?: string; password?: string; role?: string; name?: string; age?: number | string; city?: string; bio?: string; occupation?: string; salary?: string; imageKeys?: string[] }>(request)
  if (body.role !== 'man' && body.role !== 'woman') throw new Error('Elige si el perfil de prueba es de hombre o mujer.')
  const role = body.role
  const name = text(body.name, 'El nombre', 120)
  const age = ageValue(body.age)
  const city = mexicanCityValue(body.city)
  const imageKeys = Array.isArray(body.imageKeys) ? body.imageKeys : []
  if (imageKeys.length !== minimumProfilePhotos || new Set(imageKeys).size !== minimumProfilePhotos) throw new Error('Selecciona tres imágenes diferentes.')
  const photoKeys = imageKeys.map((value) => qaImageKey(value, role))
  const email = body.email ? emailValue(body.email) : `qa-${randomUUID().slice(0, 12)}@sugar.test`
  if (await findUserByEmail(email)) return json({ error: 'Ese correo ya está registrado.' }, { status: 409 })
  const password = body.password?.trim() || `Sugar-${randomBytes(6).toString('hex')}!`
  if (password.length < 8 || password.length > 128) throw new Error('La contraseña debe tener entre 8 y 128 caracteres.')
  const now = new Date()
  const userId = randomUUID()
  const user = {
    id: userId,
    email,
    passwordHash: await hashPassword(password),
    role,
    profileIdentity: role,
    name,
    age,
    country: 'México',
    city,
    bio: optionalText(body.bio, 600) ?? '',
    occupation: role === 'man' ? optionalText(body.occupation, 160) : null,
    salary: role === 'man' ? optionalText(body.salary, 120) : null,
    status: 'active',
    isTestAccount: true,
    termsAcceptedAt: now,
    notificationsEnabled: false,
    createdAt: now,
    updatedAt: now,
  }
  await db.insert(users).values(user)
  await db.insert(userPhotos).values(photoKeys.map((fileKey, position) => ({ id: randomUUID(), userId, fileKey, position, approved: true, moderationStatus: 'approved', moderationProvider: 'qa_catalog', moderationCheckedAt: now, moderationReviewedAt: now, createdAt: now })))
  const created = await findUser(userId)
  return json({ data: created ? { ...ownUser(created), isTestAccount: true, photos: await photosFor(userId) } : null, credentials: { email, password } }, { status: 201 })
}

async function adminUpdateTestUser(request: Request, id: string) {
  await requireRole(request, 'admin')
  const user = await findUser(id)
  if (!user || !user.isTestAccount) return json({ error: 'Cuenta de prueba no encontrada.' }, { status: 404 })
  const body = await readJson<{ password?: string; role?: string; name?: string; age?: number | string; city?: string; bio?: string; occupation?: string; salary?: string; status?: string; imageKeys?: string[] }>(request)
  const role: 'man' | 'woman' = body.role === undefined ? user.role as 'man' | 'woman' : body.role === 'man' || body.role === 'woman' ? body.role : (() => { throw new Error('Elige si el perfil de prueba es de hombre o mujer.') })()
  let replacementKeys: string[] | null = null
  if (body.imageKeys !== undefined) {
    if (!Array.isArray(body.imageKeys) || body.imageKeys.length !== minimumProfilePhotos || new Set(body.imageKeys).size !== minimumProfilePhotos) throw new Error('Selecciona tres imágenes diferentes.')
    replacementKeys = body.imageKeys.map((value) => qaImageKey(value, role))
  }
  const now = new Date()
  const update: Partial<UserRow> = {
    role,
    profileIdentity: role,
    name: body.name === undefined ? user.name : text(body.name, 'El nombre', 120),
    age: body.age === undefined ? user.age : ageValue(body.age),
    city: body.city === undefined ? user.city : mexicanCityValue(body.city),
    country: 'México',
    bio: body.bio === undefined ? user.bio : optionalText(body.bio, 600) ?? '',
    occupation: role === 'man' ? body.occupation === undefined ? user.occupation : optionalText(body.occupation, 160) : null,
    salary: role === 'man' ? body.salary === undefined ? user.salary : optionalText(body.salary, 120) : null,
    status: body.status === 'suspended' ? 'suspended' : body.status === 'active' ? 'active' : user.status,
    updatedAt: now,
  }
  if (body.password?.trim()) {
    if (body.password.trim().length < 8 || body.password.trim().length > 128) throw new Error('La contraseña debe tener entre 8 y 128 caracteres.')
    update.passwordHash = await hashPassword(body.password.trim())
  }
  await db.update(users).set(update).where(eq(users.id, id))
  if (replacementKeys) {
    const oldPhotos = await db.select().from(userPhotos).where(eq(userPhotos.userId, id))
    await db.delete(userPhotos).where(eq(userPhotos.userId, id))
    await db.insert(userPhotos).values(replacementKeys.map((fileKey, position) => ({ id: randomUUID(), userId: id, fileKey, position, approved: false, createdAt: now })))
    await Promise.all(oldPhotos.filter((photo) => !photo.fileKey.startsWith('/profiles/') && !/^https?:\/\//i.test(photo.fileKey)).map((photo) => storage.delete(photo.fileKey).catch(() => undefined)))
  }
  const updated = await findUser(id)
  return json({ data: updated ? { ...ownUser(updated), isTestAccount: true, photos: await photosFor(id) } : null })
}

async function adminReplaceTestPhoto(request: Request, id: string, positionValue: string) {
  await requireRole(request, 'admin')
  const user = await findUser(id)
  if (!user || !user.isTestAccount) return json({ error: 'Cuenta de prueba no encontrada.' }, { status: 404 })
  const position = Number(positionValue)
  if (!Number.isInteger(position) || position < 0 || position >= minimumProfilePhotos) return json({ error: 'La posición de la foto no es válida.' }, { status: 400 })
  const form = await request.formData()
  const file = form.get('photo')
  if (!(file instanceof File)) return json({ error: 'Selecciona una imagen.' }, { status: 400 })
  let saved: (Awaited<ReturnType<typeof storage.upload>> & { decision: PhotoModerationResult }) | null = null
  try {
    saved = await uploadQaPhoto(user.id, position, file)
    const url = await photoUrl(saved.key)
    const oldPhoto = (await db.select().from(userPhotos).where(and(eq(userPhotos.userId, user.id), eq(userPhotos.position, position))).limit(1))[0]
    const now = new Date()
    const photoId = oldPhoto?.id ?? randomUUID()
    if (oldPhoto) await db.update(userPhotos).set({ fileKey: saved.key, ...moderationPhotoFields(saved.decision, now), createdAt: now }).where(eq(userPhotos.id, oldPhoto.id))
    else await db.insert(userPhotos).values({ id: photoId, userId: user.id, fileKey: saved.key, position, ...moderationPhotoFields(saved.decision, now), createdAt: now })
    await storeModerationEvent(photoId, user.id, saved.decision, now)
    if (oldPhoto && !oldPhoto.fileKey.startsWith('/profiles/') && !/^https?:\/\//i.test(oldPhoto.fileKey)) await storage.delete(oldPhoto.fileKey).catch(() => undefined)
    return json({ data: { position, approved: saved.decision.status === 'approved', moderationStatus: saved.decision.status, url } })
  } catch (error) {
    if (saved) await storage.delete(saved.key).catch(() => undefined)
    console.error('[api] QA photo replacement failed:', error instanceof Error ? error.message : String(error))
    return json({ error: 'No se pudo actualizar la foto. Inténtalo de nuevo.' }, { status: 422 })
  }
}

async function adminUpdateUser(request: Request, id: string) {
  await requireRole(request, 'admin')
  const user = await findUser(id)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  const body = await readJson<{ status?: string }>(request)
  const status = body.status && ['active', 'suspended'].includes(body.status) ? body.status : user.status
  await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, id))
  const updated = await findUser(id)
  return json({ data: updated ? ownUser(updated) : null })
}

async function moderationInput(file: NonNullable<Awaited<ReturnType<typeof storage.read>>>) {
  const contentType = file.contentType.toLowerCase()
  const rawBody = file.body.buffer.slice(file.body.byteOffset, file.body.byteOffset + file.body.byteLength) as ArrayBuffer
  if (!['image/avif', 'image/heic', 'image/heif'].includes(contentType)) return { body: rawBody, contentType: file.contentType }
  try {
    const { default: sharp } = await import('sharp')
    const converted = await sharp(file.body).png().toBuffer()
    return { body: converted.buffer.slice(converted.byteOffset, converted.byteOffset + converted.byteLength) as ArrayBuffer, contentType: 'image/png' }
  } catch {
    return { body: rawBody, contentType: file.contentType }
  }
}

async function adminAnalyzePhotos(request: Request) {
  await requireRole(request, 'admin')
  const body = await readJson<{ limit?: number }>(request)
  const requestedLimit = Number(body.limit ?? 100)
  const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, Math.floor(requestedLimit))) : 100
  const staleProcessingBefore = new Date(Date.now() - 10 * 60 * 1000)
  const rows = await db.select().from(userPhotos)
    // Las fotos nuevas y las que están en revisión se pueden volver a analizar.
    // Una nueva respuesta limpia nunca saca una foto marcada de la cola: la
    // decisión final sigue siendo manual.
    .where(or(eq(userPhotos.moderationStatus, 'pending'), eq(userPhotos.moderationStatus, 'review'), and(eq(userPhotos.moderationStatus, 'processing'), lt(userPhotos.moderationCheckedAt, staleProcessingBefore))))
    .orderBy(asc(userPhotos.createdAt))
    .limit(limit)
  const claimTime = new Date()
  await Promise.all(rows.map((photo) => db.update(userPhotos).set({
    moderationStatus: 'processing',
    moderationProvider: 'openai',
    moderationCheckedAt: claimTime,
    moderationReviewedAt: null,
  }).where(and(eq(userPhotos.id, photo.id), or(eq(userPhotos.moderationStatus, 'pending'), eq(userPhotos.moderationStatus, 'processing'))))))
  const results: PhotoModerationResult[] = []
  let cursor = 0
  const worker = async () => {
    while (true) {
      const index = cursor++
      if (index >= rows.length) return
      const photo = rows[index]!
       const keepManualReview = photo.moderationStatus === 'review'
      let decision: PhotoModerationResult
      try {
        const file = await storage.read(photo.fileKey)
        if (!file) decision = { status: 'review', provider: 'error', reason: 'No se encontró el archivo en storage.', payload: null }
        else {
          const input = await moderationInput(file)
          decision = await moderateImage(input.body, input.contentType)
        }
      } catch {
        decision = { status: 'review', provider: 'error', reason: 'No se pudo leer la imagen para moderarla.', payload: null }
      }
       const now = new Date()
       const savedDecision: PhotoModerationResult = keepManualReview
         ? { ...decision, status: 'review', reason: decision.status === 'rejected' ? decision.reason : decision.reason ?? 'La foto sigue pendiente de revisión manual.' }
         : decision
       await db.update(userPhotos).set({ ...moderationPhotoFields(savedDecision, now) }).where(eq(userPhotos.id, photo.id))
       await storeModerationEvent(photo.id, photo.userId, savedDecision, now)
       results[index] = savedDecision
    }
  }
  // Diez trabajadores mantienen el lote de 100 dentro de un tiempo razonable
  // sin abrir una conexión por foto ni saturar el proveedor de moderación.
  await Promise.all(Array.from({ length: Math.min(10, Math.max(1, rows.length)) }, () => worker()))
  const remainingRows = await db.select({ value: count() }).from(userPhotos).where(sql`${userPhotos.moderationStatus} IN ('pending', 'review', 'processing')`)
  return json({ data: {
    requested: limit,
    processed: results.length,
    approved: results.filter((result) => result.status === 'approved').length,
    rejected: results.filter((result) => result.status === 'rejected').length,
    review: results.filter((result) => result.status === 'review').length,
    remaining: Number(remainingRows[0]?.value ?? 0),
  } })
}

async function adminPendingPhotos(request: Request) {
  await requireRole(request, 'admin')
  const [rows, statusRows] = await Promise.all([
    db.select().from(userPhotos).where(sql`${userPhotos.moderationStatus} IN ('pending', 'review', 'processing')`).orderBy(asc(userPhotos.createdAt)).limit(100),
    Promise.all((['pending', 'review', 'processing'] as const).map(async (status) => ({ status, value: await db.select({ value: count() }).from(userPhotos).where(eq(userPhotos.moderationStatus, status)) }))),
  ])
  const counts = Object.fromEntries(statusRows.map(({ status, value }) => [status, Number(value[0]?.value ?? 0)])) as { pending: number; review: number; processing: number }
  if (!rows.length) return json({ data: [], counts })
  const owners = await db.select().from(users).where(inArray(users.id, [...new Set(rows.map((photo) => photo.userId))]))
  const ownerById = new Map(owners.map((owner) => [owner.id, owner]))
  const data = await Promise.all(rows.map(async (photo) => {
    const owner = ownerById.get(photo.userId)
    return { id: photo.id, position: photo.position, moderationStatus: photo.moderationStatus, moderationReason: photo.moderationReason, url: await photoUrl(photo.fileKey), owner: owner ? { id: owner.id, name: owner.name, age: owner.age, city: owner.city, email: owner.email } : null }
  }))
  return json({ data, counts })
}

async function adminApprovePhoto(request: Request, photoId: string) {
  await requireRole(request, 'admin')
  const photo = (await db.select().from(userPhotos).where(eq(userPhotos.id, photoId)).limit(1))[0]
  if (!photo) return json({ error: 'Foto no encontrada.' }, { status: 404 })
  const now = new Date()
  const decision: PhotoModerationResult = { status: 'approved', provider: 'manual', reason: null, payload: null }
  await db.update(userPhotos).set({ ...moderationPhotoFields(decision, now) }).where(eq(userPhotos.id, photoId))
  await storeModerationEvent(photo.id, photo.userId, decision, now)
  return json({ data: { id: photoId, approved: true, moderationStatus: 'approved' } })
}

async function adminRejectPhoto(request: Request, photoId: string) {
  await requireRole(request, 'admin')
  const photo = (await db.select().from(userPhotos).where(eq(userPhotos.id, photoId)).limit(1))[0]
  if (!photo) return json({ error: 'Foto no encontrada.' }, { status: 404 })
  const body = request.headers.get('content-type')?.includes('application/json') ? await readJson<{ reason?: string }>(request) : {}
  const now = new Date()
  const decision: PhotoModerationResult = { status: 'rejected', provider: 'manual', reason: optionalText(body.reason, 300) ?? 'La imagen fue rechazada por contenido no permitido.', payload: null }
  await db.update(userPhotos).set({ ...moderationPhotoFields(decision, now) }).where(eq(userPhotos.id, photoId))
  await storeModerationEvent(photo.id, photo.userId, decision, now)
  await storage.delete(photo.fileKey).catch(() => undefined)
  await db.delete(userPhotos).where(eq(userPhotos.id, photoId))
  return json({ data: { id: photoId, rejected: true, reason: decision.reason } })
}

async function supportList(request: Request, userId: string) {
  const session = await requireAuth(request)
  if (session.role !== 'admin' && session.userId !== userId) return json({ error: 'No tienes permisos.' }, { status: 403 })
  return json({ data: await db.select().from(supportMessages).where(eq(supportMessages.userId, userId)).orderBy(asc(supportMessages.createdAt)) })
}

async function supportSend(request: Request, userId: string) {
  const session = await requireAuth(request)
  if (session.role !== 'admin' && session.userId !== userId) return json({ error: 'No tienes permisos.' }, { status: 403 })
  const body = await readJson<{ body?: string }>(request)
  const message = { id: randomUUID(), userId, senderRole: session.role === 'admin' ? 'admin' : 'user', body: text(body.body, 'El mensaje', 1000), createdAt: new Date() }
  await db.insert(supportMessages).values(message)
  return json({ data: message }, { status: 201 })
}

/** Permite al administrador simular mensajes desde una cuenta QA dentro de sus matches. */
async function adminQaMatchSend(request: Request, userId: string, matchId: string) {
  await requireRole(request, 'admin')
  const user = await findUser(userId)
  if (!user) return json({ error: 'Usuario no encontrado.' }, { status: 404 })
  if (!user.isTestAccount) return json({ error: 'Solo las cuentas QA pueden escribir desde un chat de match.' }, { status: 403 })
  if (!await matchForUser(matchId, userId)) return json({ error: 'Match no encontrado para esta cuenta QA.' }, { status: 404 })
  const body = await readJson<{ body?: string }>(request)
  const message = { id: randomUUID(), matchId, senderId: userId, body: text(body.body, 'El mensaje', 1000), createdAt: new Date() }
  await db.insert(messages).values(message)
  return json({ data: message }, { status: 201 })
}

async function health() {
  const metaPromise = db.select().from(appMeta).orderBy(desc(appMeta.updatedAt)).limit(1)
  const schemaCheckPromise = db.select().from(users).limit(1)
  const [metaRows] = await Promise.all([metaPromise, schemaCheckPromise])
  const meta = metaRows[0]
  return json({ ok: true, database: true, appName: meta?.appName || process.env.DIBOT_APP_NAME || 'Sugar' })
}

async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url)
  try {
    if (url.pathname.startsWith('/api/')) await ensureRuntimeSchema()
    if (url.pathname.startsWith('/api/storage/')) return await handleStorageRequest(request)
    if (request.method === 'GET' && url.pathname === '/api/health') return await health()
    if (request.method === 'GET' && url.pathname === '/api/meta') return json({ data: (await db.select().from(appMeta).orderBy(desc(appMeta.updatedAt)).limit(1))[0] ?? null })
    if (request.method === 'GET' && url.pathname === '/api/meta/mexican-cities') return json({ data: searchMexicanCities(url.searchParams.get('q') ?? '') })
    if (request.method === 'POST' && url.pathname === '/api/auth/check-email') return await checkEmail(request)
    if (request.method === 'POST' && url.pathname === '/api/auth/draft') return await saveRegistrationDraft(request)
    const safetyResponse = await handleSafetyRequest(request, url)
    if (safetyResponse) return safetyResponse
    const adminMessagingResponse = await handleAdminMessaging(request, url)
    if (adminMessagingResponse) return adminMessagingResponse
    if (request.method === 'POST' && url.pathname === '/api/auth/register') return await register(request)
    if (request.method === 'POST' && url.pathname === '/api/auth/login') return await login(request)
    if (request.method === 'POST' && url.pathname === '/api/auth/admin/login') return await login(request, true)
    if (request.method === 'POST' && url.pathname === '/api/auth/logout') return new Response(JSON.stringify({ ok: true }), { headers: new Headers([...clearSessionHeaders().entries(), ['content-type', 'application/json; charset=utf-8']]) })
    if (request.method === 'GET' && url.pathname === '/api/auth/me') {
      const session = await getCurrentUser(request)
      if (!session) return json({ data: null })
      if (session.userId === 'admin') return json({ data: { user: adminUser() } }, { headers: sessionHeaders(session) })
      const user = await findUser(session.userId)
      return user ? json({ data: { user: await ownProfileWithPhotos(user) }, requiresPayment: requiresPayment(user), offer: await immediateOffer(user) }, { headers: sessionHeaders(session) }) : json({ data: null }, { headers: clearSessionHeaders() })
    }
    if (request.method === 'GET' && url.pathname === '/api/profile') { const user = await currentDbUser(request); return user ? json({ data: await ownProfileWithPhotos(user) }) : json({ error: 'Autenticación requerida.' }, { status: 401 }) }
    if (request.method === 'PATCH' && url.pathname === '/api/profile') return await updateProfile(request)
    const profilePhotoPath = url.pathname.match(/^\/api\/profile\/photos\/(\d+)$/)
    if (profilePhotoPath && request.method === 'POST') return await replacePhoto(request, profilePhotoPath[1])
    if (request.method === 'POST' && url.pathname === '/api/profile/photos') return await uploadPhotos(request)
    if (request.method === 'GET' && url.pathname === '/api/discover') return await discover(request)
    if (request.method === 'GET' && url.pathname === '/api/billing/status') return await billingStatus(request)
    if (request.method === 'GET' && url.pathname === '/api/billing/summary') return await billingSummary(request)
    if (request.method === 'POST' && url.pathname === '/api/billing/portal') return await billingPortal(request)
    if (request.method === 'POST' && url.pathname === '/api/billing/checkout') return await checkout(request)
    if (request.method === 'POST' && url.pathname === '/api/webhooks/stripe') return await stripeWebhook(request)
    if (request.method === 'POST' && url.pathname === '/api/swipes') return await swipe(request)
    if (request.method === 'GET' && url.pathname === '/api/likes') return await listLikes(request)
    if (request.method === 'POST' && url.pathname === '/api/chat-requests') return await sendChatRequest(request)
    if (request.method === 'GET' && url.pathname === '/api/notifications') return await listNotifications(request)
    if (request.method === 'POST' && url.pathname === '/api/notifications/read') return await markNotificationsRead(request)
    if (request.method === 'POST' && url.pathname === '/api/push/tokens') return await registerPushToken(request)
    if (request.method === 'DELETE' && url.pathname === '/api/push/tokens') return await removePushToken(request)
    const chatRequestPath = url.pathname.match(/^\/api\/matches\/([^/]+)\/(accept|decline)$/)
    if (chatRequestPath && request.method === 'POST') return await respondChatRequest(request, chatRequestPath[1], chatRequestPath[2] as 'accept' | 'decline')
    if (request.method === 'GET' && url.pathname === '/api/matches') return await listMatches(request)
    const matchMessages = url.pathname.match(/^\/api\/matches\/([^/]+)\/messages$/)
    if (matchMessages && request.method === 'GET') return await listMessages(request, matchMessages[1])
    if (matchMessages && request.method === 'POST') return await sendMessage(request, matchMessages[1])
    const matchGifts = url.pathname.match(/^\/api\/matches\/([^/]+)\/gifts$/)
    if (matchGifts && request.method === 'POST') return await sendGift(request, matchGifts[1])
    if (request.method === 'GET' && url.pathname === '/api/gifts/catalog') return await listGiftCatalog(request)
    if (request.method === 'GET' && url.pathname === '/api/gifts') return await listGifts(request)
    const openGiftPath = url.pathname.match(/^\/api\/gifts\/([^/]+)\/open$/)
    if (openGiftPath && request.method === 'POST') return await openGift(request, openGiftPath[1])
    if (request.method === 'GET' && url.pathname === '/api/admin/gifts') return await adminGifts(request)
    if (request.method === 'POST' && url.pathname === '/api/admin/gift-categories') return await adminCreateGiftCategory(request)
    const adminGiftCategoryPath = url.pathname.match(/^\/api\/admin\/gift-categories\/([^/]+)$/)
    if (adminGiftCategoryPath && request.method === 'PATCH') return await adminUpdateGiftCategory(request, adminGiftCategoryPath[1])
    if (adminGiftCategoryPath && request.method === 'DELETE') return await adminDeleteGiftCategory(request, adminGiftCategoryPath[1])
    if (request.method === 'POST' && url.pathname === '/api/admin/gifts') return await adminCreateGift(request)
    const adminGiftPath = url.pathname.match(/^\/api\/admin\/gifts\/([^/]+)$/)
    if (adminGiftPath && request.method === 'PATCH') return await adminUpdateGift(request, adminGiftPath[1])
    if (adminGiftPath && request.method === 'DELETE') return await adminDeleteGift(request, adminGiftPath[1])
    if (request.method === 'GET' && url.pathname === '/api/admin/overview') return await adminOverview(request)
    if (request.method === 'GET' && url.pathname === '/api/admin/inbox') return await adminInbox(request)
    if (request.method === 'POST' && url.pathname === '/api/admin/notifications/run') { await requireRole(request, 'admin'); return json({ data: await runWeeklyNotifications() }) }
    if (request.method === 'GET' && url.pathname === '/api/admin/users') return await adminUsers(request)
    if (request.method === 'GET' && url.pathname === '/api/admin/test-users') return await adminTestUsers(request)
    if (request.method === 'POST' && url.pathname === '/api/admin/test-users') return await adminCreateTestUser(request)
    const adminTestPhotoPath = url.pathname.match(/^\/api\/admin\/test-users\/([^/]+)\/photos\/(\d+)$/)
    if (adminTestPhotoPath && request.method === 'POST') return await adminReplaceTestPhoto(request, adminTestPhotoPath[1], adminTestPhotoPath[2])
    const adminTestUserPath = url.pathname.match(/^\/api\/admin\/test-users\/([^/]+)$/)
    if (adminTestUserPath && request.method === 'PATCH') return await adminUpdateTestUser(request, adminTestUserPath[1])
    if (request.method === 'POST' && url.pathname === '/api/admin/photos/analyze') return await adminAnalyzePhotos(request)
    if (request.method === 'GET' && url.pathname === '/api/admin/photos/pending') return await adminPendingPhotos(request)
    const adminPhotoPath = url.pathname.match(/^\/api\/admin\/photos\/([^/]+)\/(approve|reject)$/)
    if (adminPhotoPath && request.method === 'POST' && adminPhotoPath[2] === 'approve') return await adminApprovePhoto(request, adminPhotoPath[1])
    if (adminPhotoPath && request.method === 'POST' && adminPhotoPath[2] === 'reject') return await adminRejectPhoto(request, adminPhotoPath[1])
    if (request.method === 'POST' && url.pathname === '/api/blocks') return await blockUser(request)
    if (request.method === 'DELETE' && url.pathname === '/api/profile') return await deleteAccount(request)
    const adminUserPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/)
    if (adminUserPath && request.method === 'PATCH') return await adminUpdateUser(request, adminUserPath[1])
    if (adminUserPath && request.method === 'GET') return await adminUserDetail(request, adminUserPath[1])
    const adminQaMatchMessagesPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/matches\/([^/]+)\/messages$/)
    if (adminQaMatchMessagesPath && request.method === 'POST') return await adminQaMatchSend(request, adminQaMatchMessagesPath[1], adminQaMatchMessagesPath[2])
    const adminSupportPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/messages$/)
    if (adminSupportPath && request.method === 'GET') return await supportList(request, adminSupportPath[1])
    if (adminSupportPath && request.method === 'POST') return await supportSend(request, adminSupportPath[1])
    const adminActivityPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/activity$/)
    if (adminActivityPath && request.method === 'GET') return await adminUserActivity(request, adminActivityPath[1])
    const adminReadPath = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/read$/)
    if (adminReadPath && request.method === 'POST') return await adminMarkUserRead(request, adminReadPath[1])
    const supportPath = url.pathname.match(/^\/api\/support\/([^/]+)\/messages$/)
    if (supportPath && request.method === 'GET') return await supportList(request, supportPath[1])
    if (supportPath && request.method === 'POST') return await supportSend(request, supportPath[1])
    return json({ error: 'Ruta no encontrada.' }, { status: 404 })
  } catch (error) {
    if (error instanceof Response) return error
    if (error instanceof Error && /obligatorio|válido|largo|contraseña|edad|imagen|exactamente|ciudad|México/.test(error.message)) return json({ error: error.message }, { status: 400 })
    console.error('[api] Request failed:', error instanceof Error ? error.message : String(error))
    return json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}

/** Regalo enviado por el administrador desde un perfil de prueba (hombre con Premium de prueba). Sin espera de 24 h. */
async function sendQaGift(qa: UserRow, match: typeof matches.$inferSelect, giftId: string) {
  if (qa.role !== 'man') throw json({ error: 'Solo los perfiles de hombre pueden enviar regalos.' }, { status: 403 })
  if (!await hasPremiumGiftAccess(qa)) throw json({ error: 'Activa Premium de prueba en este perfil para enviar regalos.' }, { status: 402 })
  if (match.status !== 'mutual') throw json({ error: 'Solo se pueden enviar regalos en conversaciones activas.' }, { status: 409 })
  const otherId = match.userAId === qa.id ? match.userBId : match.userAId
  const other = await findUser(otherId)
  if (!other || other.role !== 'woman' || !isActive(other)) throw json({ error: 'Esta persona no puede recibir regalos ahora.' }, { status: 400 })
  const gift = (await activeGiftCatalog()).find((item) => item.id === giftId)
  if (!gift) throw json({ error: 'Ese regalo ya no está disponible.' }, { status: 404 })
  const message = { id: randomUUID(), matchId: match.id, senderId: qa.id, body: `Te envió un regalo: ${gift.label}`, kind: 'gift', giftId: gift.id, createdAt: new Date() }
  await db.insert(messages).values(message)
  await notifyUser(otherId, { kind: 'gift', actorId: qa.id, matchId: match.id, title: `${qa.name} te envió un regalo`, body: `${gift.label}. Ábrelo en Sugar.` })
  return { id: message.id, body: `Regalo: ${gift.label}`, kind: 'gift', mine: true, createdAt: message.createdAt.toISOString() }
}

configureAdminMessaging({
  notifyUser: (userId, notification) => notifyUser(userId, { ...notification, actorId: notification.actorId ?? undefined, matchId: notification.matchId ?? undefined } as NotificationInput),
  acceptChatRequest,
  giftCatalog: activeGiftCatalog,
  sendGift: sendQaGift,
})

startApiServer(handler)
