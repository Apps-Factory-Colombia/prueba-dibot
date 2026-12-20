import { and, desc, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { matches, notificationLogs, users } from './db/schema.js'
import { db } from './db/client.js'
import { emailConfigured, sendEmail } from './email.js'

function weekKey() {
  const date = new Date()
  const first = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((date.getTime() - first.getTime()) / 86400000) + first.getUTCDay() + 1) / 7)
  return `${date.getUTCFullYear()}-${String(week).padStart(2, '0')}`
}


/** Solo avisa a usuarios activos que tienen al menos un match. Una vez por semana. */
export async function runWeeklyNotifications() {
  const key = weekKey()
  const allUsers = await db.select().from(users).orderBy(desc(users.createdAt))
  const allMatches = await db.select().from(matches)
  const matchedIds = new Set(allMatches.filter((match) => match.status === 'mutual').flatMap((match) => [match.userAId, match.userBId]))
  const recipients = allUsers.filter((user) => user.status === 'active' && user.notificationsEnabled && matchedIds.has(user.id))
  let sent = 0
  let skipped = 0
  for (const user of recipients) {
    const kind = 'weekly_match'
    const exists = (await db.select().from(notificationLogs).where(and(eq(notificationLogs.userId, user.id), eq(notificationLogs.kind, kind), eq(notificationLogs.weekKey, key))).limit(1))[0]
    if (exists) { skipped += 1; continue }
    const status = await sendEmail(user.email, { subject: 'Tienes nuevas conexiones en Sugar', heading: `${user.name}, tus conexiones te esperan`, paragraphs: ['Tienes matches en Sugar. Entra para conversar con tus conexiones.'], cta: { label: 'Abrir Sugar' } })
    await db.insert(notificationLogs).values({ id: randomUUID(), userId: user.id, kind, weekKey: key, status, sentAt: new Date() })
    if (status === 'sent') sent += 1
  }
  return { weekKey: key, sent, skipped, candidates: recipients.length, configured: emailConfigured() }
}
