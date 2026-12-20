import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/**
 * Stable infrastructure row. dibot-fast extends this schema with the
 * product-specific entities inferred from the user's prompt; this row keeps
 * the base API, seed and health check runnable before that extension.
 */
export const appMeta = sqliteTable('app_meta', {
  id: text('id').primaryKey(),
  appName: text('app_name').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const registrationLeads = sqliteTable('registration_leads', {
  emailHash: text('email_hash').primaryKey(),
  startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
  lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
  passwordHash: text('password_hash'),
  acceptedTerms: integer('accepted_terms', { mode: 'boolean' }).notNull().default(false),
  draftJson: text('draft_json'),
})

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull(),
  profileIdentity: text('profile_identity'),
  name: text('name').notNull(),
  age: integer('age').notNull(),
  country: text('country').notNull().default(''),
  city: text('city').notNull(),
  bio: text('bio').notNull(),
  occupation: text('occupation'),
  salary: text('salary'),
  economicActivity: text('economic_activity'),
  status: text('status').notNull().default('pending_payment'),
  isTestAccount: integer('is_test_account', { mode: 'boolean' }).notNull().default(false),
  /** Premium de prueba: el administrador lo activa en cuentas QA para usar regalos, chat y contacto sin pagar. */
  qaPremium: integer('qa_premium', { mode: 'boolean' }).notNull().default(false),
  plan: text('plan'),
  weeklyAccessUntil: integer('weekly_access_until', { mode: 'timestamp_ms' }),
  weeklyAccessTestUntil: integer('weekly_access_test_until', { mode: 'timestamp_ms' }),
  weeklyAccessLiveUntil: integer('weekly_access_live_until', { mode: 'timestamp_ms' }),
  premiumUntil: integer('premium_until', { mode: 'timestamp_ms' }),
  termsAcceptedAt: integer('terms_accepted_at', { mode: 'timestamp_ms' }),
  notificationsEnabled: integer('notifications_enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  paidAt: integer('paid_at', { mode: 'timestamp_ms' }),
}, (table) => ({
  emailUnique: uniqueIndex('users_email_unique').on(table.email),
  roleIndex: index('users_role_idx').on(table.role),
  statusIndex: index('users_status_idx').on(table.status),
}))

export const userPhotos = sqliteTable('user_photos', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  fileKey: text('file_key').notNull(),
  position: integer('position').notNull(),
  approved: integer('approved', { mode: 'boolean' }).notNull().default(false),
  moderationStatus: text('moderation_status').notNull().default('pending'),
  moderationProvider: text('moderation_provider'),
  moderationReason: text('moderation_reason'),
  moderationPayload: text('moderation_payload'),
  moderationCheckedAt: integer('moderation_checked_at', { mode: 'timestamp_ms' }),
  moderationReviewedAt: integer('moderation_reviewed_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  userPositionUnique: uniqueIndex('user_photos_user_position_unique').on(table.userId, table.position),
  userIndex: index('user_photos_user_idx').on(table.userId),
  moderationIndex: index('user_photos_moderation_idx').on(table.moderationStatus, table.createdAt),
}))

export const photoModerationEvents = sqliteTable('photo_moderation_events', {
  id: text('id').primaryKey(),
  photoId: text('photo_id').notNull(),
  userId: text('user_id').notNull(),
  status: text('status').notNull(),
  provider: text('provider').notNull(),
  reason: text('reason'),
  payload: text('payload'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  photoIndex: index('photo_moderation_events_photo_idx').on(table.photoId, table.createdAt),
  userIndex: index('photo_moderation_events_user_idx').on(table.userId, table.createdAt),
}))

/** Marca hasta qué momento el administrador revisó la actividad de cada usuario. */
export const adminUserReads = sqliteTable('admin_user_reads', {
  userId: text('user_id').primaryKey(),
  lastReadAt: integer('last_read_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const blocks = sqliteTable('blocks', {
  id: text('id').primaryKey(),
  blockerId: text('blocker_id').notNull(),
  blockedId: text('blocked_id').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  pairUnique: uniqueIndex('blocks_pair_unique').on(table.blockerId, table.blockedId),
  blockedIndex: index('blocks_blocked_idx').on(table.blockedId),
}))

export const reports = sqliteTable('reports', {
  id: text('id').primaryKey(),
  reporterId: text('reporter_id').notNull(),
  targetUserId: text('target_user_id').notNull(),
  reason: text('reason').notNull(),
  detail: text('detail'),
  status: text('status').notNull().default('open'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  statusIndex: index('reports_status_idx').on(table.status, table.createdAt),
}))

/**
 * Denuncias de seguridad (formulario "Reportar un problema", perfiles y chats).
 * Reemplaza a `reports` para los flujos nuevos; los reportes antiguos se copian aquí.
 * Las denuncias de seguridad infantil (EASI / posible menor) se marcan como urgentes.
 */
export const safetyReports = sqliteTable('safety_reports', {
  id: text('id').primaryKey(),
  reporterId: text('reporter_id').notNull(),
  targetUserId: text('target_user_id'),
  matchId: text('match_id'),
  messageId: text('message_id'),
  context: text('context').notNull().default('general'),
  reason: text('reason').notNull(),
  description: text('description'),
  evidence: text('evidence'),
  isChildSafety: integer('is_child_safety', { mode: 'boolean' }).notNull().default(false),
  priority: text('priority').notNull().default('normal'),
  status: text('status').notNull().default('open'),
  resolution: text('resolution'),
  actionTaken: text('action_taken'),
  notificationStatus: text('notification_status'),
  notifiedAt: integer('notified_at', { mode: 'timestamp_ms' }),
  reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
  resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' }),
  isTest: integer('is_test', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  statusIndex: index('safety_reports_status_idx').on(table.status, table.createdAt),
  reporterIndex: index('safety_reports_reporter_idx').on(table.reporterId, table.createdAt),
  targetIndex: index('safety_reports_target_idx').on(table.targetUserId),
}))

/** Historial de revisión de cada denuncia (creación, cambios de estado, acciones de moderación). */
export const safetyReportEvents = sqliteTable('safety_report_events', {
  id: text('id').primaryKey(),
  reportId: text('report_id').notNull(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  note: text('note'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  reportIndex: index('safety_report_events_report_idx').on(table.reportId, table.createdAt),
}))

export const swipes = sqliteTable('swipes', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  targetUserId: text('target_user_id').notNull(),
  action: text('action').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  swipeUnique: uniqueIndex('swipes_user_target_unique').on(table.userId, table.targetUserId),
  userIndex: index('swipes_user_idx').on(table.userId),
}))

export const matches = sqliteTable('matches', {
  id: text('id').primaryKey(),
  userAId: text('user_a_id').notNull(),
  userBId: text('user_b_id').notNull(),
  /** mutual = match normal; request = solicitud de chat enviada tras un me gusta; declined = ignorada. */
  status: text('status').notNull().default('mutual'),
  requestedBy: text('requested_by'),
  respondedAt: integer('responded_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  pairUnique: uniqueIndex('matches_pair_unique').on(table.userAId, table.userBId),
  userAIndex: index('matches_user_a_idx').on(table.userAId),
  userBIndex: index('matches_user_b_idx').on(table.userBId),
}))

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  matchId: text('match_id').notNull(),
  senderId: text('sender_id').notNull(),
  body: text('body').notNull(),
  kind: text('kind').notNull().default('text'),
  giftId: text('gift_id'),
  openedAt: integer('opened_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  matchIndex: index('messages_match_idx').on(table.matchId, table.createdAt),
  giftIndex: index('messages_gift_idx').on(table.kind, table.senderId),
}))

/** Categorías de regalos que el administrador crea y ordena. */
export const giftCategories = sqliteTable('gift_categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('gift'),
  tone: text('tone').notNull().default('sky'),
  position: integer('position').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
}, (table) => ({
  nameUnique: uniqueIndex('gift_categories_name_unique').on(table.name),
}))

/** Catálogo de regalos simbólicos que se envían por el chat. Sin precios ni cobro. */
export const giftCatalog = sqliteTable('gift_catalog', {
  id: text('id').primaryKey(),
  category: text('category').notNull(),
  categoryId: text('category_id'),
  label: text('label').notNull(),
  description: text('description').notNull().default(''),
  position: integer('position').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
})

export const supportMessages = sqliteTable('support_messages', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  senderRole: text('sender_role').notNull(),
  body: text('body').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  userIndex: index('support_messages_user_idx').on(table.userId, table.createdAt),
}))

/** Historial de facturación anterior. Se conserva sin uso activo en la API. */
export const subscriptions = sqliteTable('subscriptions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  provider: text('provider').notNull(),
  stripeMode: text('stripe_mode').notNull().default('test'),
  providerCustomerId: text('provider_customer_id'),
  providerSubscriptionId: text('provider_subscription_id'),
  plan: text('plan').notNull(),
  priceMxn: integer('price_mxn').notNull(),
  status: text('status').notNull(),
  nextBillingAt: integer('next_billing_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  userIndex: index('subscriptions_user_idx').on(table.userId),
  providerIndex: index('subscriptions_provider_idx').on(table.providerSubscriptionId),
}))

/** Historial de eventos de pago anterior. Se conserva sin uso activo en la API. */
export const paymentEvents = sqliteTable('payment_events', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  provider: text('provider').notNull(),
  externalId: text('external_id'),
  type: text('type').notNull(),
  amountMxn: integer('amount_mxn'),
  status: text('status').notNull(),
  payload: text('payload'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  externalUnique: uniqueIndex('payment_events_external_unique').on(table.provider, table.externalId),
  userIndex: index('payment_events_user_idx').on(table.userId),
}))

export const notificationLogs = sqliteTable('notification_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  weekKey: text('week_key').notNull(),
  status: text('status').notNull(),
  sentAt: integer('sent_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  dedupeUnique: uniqueIndex('notification_logs_dedupe_unique').on(table.userId, table.kind, table.weekKey),
}))

/** Avisos dentro de la app: le gustaste, match, solicitud de chat y mensajes. */
export const userNotifications = sqliteTable('user_notifications', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  actorId: text('actor_id'),
  matchId: text('match_id'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  readAt: integer('read_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  userIndex: index('user_notifications_user_idx').on(table.userId, table.createdAt),
}))

/** Tokens FCM de los dispositivos Android/iOS registrados con Capacitor. */
export const pushTokens = sqliteTable('push_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  token: text('token').notNull(),
  platform: text('platform').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  tokenUnique: uniqueIndex('push_tokens_token_unique').on(table.token),
  userIndex: index('push_tokens_user_idx').on(table.userId),
}))

/** Lectura del administrador por hilo: `support:<userId>` (Soporte técnico) o `match:<matchId>` (perfiles de prueba). */
export const adminThreadReads = sqliteTable('admin_thread_reads', {
  threadKey: text('thread_key').primaryKey(),
  lastReadAt: integer('last_read_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

/** Última lectura de cada participante en un chat: permite contar mensajes no leídos por conversación. */
export const matchReads = sqliteTable('match_reads', {
  matchId: text('match_id').notNull(),
  userId: text('user_id').notNull(),
  lastReadAt: integer('last_read_at', { mode: 'timestamp_ms' }).notNull(),
}, (table) => ({
  pairUnique: uniqueIndex('match_reads_pair_unique').on(table.matchId, table.userId),
  userIndex: index('match_reads_user_idx').on(table.userId),
}))
