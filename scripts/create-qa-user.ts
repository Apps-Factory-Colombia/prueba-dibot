// Crea (o reinicia) la cuenta de QA en la base real: perfil completo con 3 fotos
// aprobadas y un match con un perfil demo para probar el chat. Idempotente.
import { and, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { hashPassword } from '../api/auth/password.ts'
import { db } from '../api/db/client.ts'
import { matches, swipes, userPhotos, users } from '../api/db/schema.ts'

const email = 'qa@sugar.com'
const password = 'qa123456'
const id = 'qa000000-0000-4000-8000-000000000001'
const photos = [
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=900&q=82',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=900&q=82',
  'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=900&q=82',
]
const now = new Date()

const profile = { email, passwordHash: await hashPassword(password), role: 'man', profileIdentity: 'man', name: 'QA Tester', age: 30, country: 'México', city: 'Ciudad de México', bio: 'Cuenta de pruebas de QA.', status: 'active', termsAcceptedAt: now, notificationsEnabled: false, updatedAt: now }
const existing = (await db.select().from(users).where(eq(users.email, email)).limit(1))[0]
const userId = existing?.id ?? id
if (existing) await db.update(users).set(profile).where(eq(users.id, userId))
else await db.insert(users).values({ id: userId, ...profile, createdAt: now })

await db.delete(userPhotos).where(eq(userPhotos.userId, userId))
for (const [position, fileKey] of photos.entries()) {
  await db.insert(userPhotos).values({ id: randomUUID(), userId, fileKey, position, approved: true, createdAt: now })
}

const partner = (await db.select().from(users).where(eq(users.email, 'valentina.demo@example.com')).limit(1))[0]
if (partner) {
  for (const [from, to] of [[userId, partner.id], [partner.id, userId]]) {
    await db.insert(swipes).values({ id: randomUUID(), userId: from, targetUserId: to, action: 'like', createdAt: now }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like' } })
  }
  const [userA, userB] = userId < partner.id ? [userId, partner.id] : [partner.id, userId]
  const match = (await db.select().from(matches).where(and(eq(matches.userAId, userA), eq(matches.userBId, userB))).limit(1))[0]
  if (!match) await db.insert(matches).values({ id: randomUUID(), userAId: userA, userBId: userB, createdAt: now })
}

console.log(`[qa] Cuenta lista: ${email} (${existing ? 'actualizada' : 'creada'}), 3 fotos aprobadas${partner ? ', match con Valentina' : ''}.`)
