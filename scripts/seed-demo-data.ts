import { and, asc, eq, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { hashPassword } from '../api/auth/password.ts'
import { db } from '../api/db/client.ts'
import { matches, messages, swipes, userPhotos, users } from '../api/db/schema.ts'

type DemoProfile = {
  id: string
  email: string
  role: 'man' | 'woman'
  name: string
  age: number
  city: string
  bio: string
  occupation?: string
  salary?: string
  photos: string[]
}

if (process.env.NODE_ENV === 'production') {
  throw new Error('Los perfiles de ejemplo nunca se pueden cargar en producción.')
}
if (process.env.DIBOT_LOCAL_DEMO !== '1' || !/^file:/i.test(process.env.TURSO_DATABASE_URL ?? '')) {
  throw new Error('Los perfiles de ejemplo solo se pueden cargar en una base SQLite local con DIBOT_LOCAL_DEMO=1.')
}

function requireDemoPassword(): string {
  const password = process.env.DEMO_SEED_PASSWORD?.trim()
  if (!password || password.length < 12) {
    throw new Error('Define DEMO_SEED_PASSWORD con al menos 12 caracteres antes de crear perfiles de prueba.')
  }
  return password
}
const demoPassword = requireDemoPassword()
const now = new Date()

const malePhotos = ['male-cdmx.jpg', 'male-gdl.jpg', 'male-mty.jpg', 'male-office.jpg', 'male-architect.jpg', 'male-hotel.jpg', 'male-finance.jpg', 'male-tech.jpg', 'male-bank-tijuana.jpg', 'male-energy-oaxaca.jpg', 'male-surgeon-queretaro.jpg']
const femalePhotos = ['female-gdl.jpg', 'female-merida.jpg', 'female-puebla.jpg', 'female-student.jpg', 'female-designer.jpg', 'female-tourism.jpg', 'female-entrepreneur.jpg', 'female-hospitality.jpg', 'female-photographer.jpg', 'female-student-oaxaca.jpg', 'female-chef.jpg']
const profilePhotos = (files: string[], index: number) => [0, 1, 2].map((offset) => `/profiles/${files[(index + offset) % files.length]}`)
const demoProfiles: DemoProfile[] = [
  ...[
    ['Alejandro Ruiz', 52, 'Ciudad de México', 'Director general', '$800,000 MXN mensuales', 'Disfruto viajar, conversar y descubrir nuevos restaurantes.'],
    ['Ricardo Mendoza', 58, 'Guadalajara', 'Socio de firma de arquitectura', '$420,000 MXN mensuales', 'Me interesan el diseño, el arte y las escapadas de fin de semana.'],
    ['Mateo Salazar', 47, 'Monterrey', 'Fundador de empresa tecnológica', '$360,000 MXN mensuales', 'Tecnología, gastronomía y conversaciones con sentido del humor.'],
    ['Daniel Torres', 63, 'Puebla', 'Director de operaciones', '$275,000 MXN mensuales', 'Busco compartir buenos momentos y conocer lugares tranquilos.'],
    ['Lucas Navarro', 49, 'Querétaro', 'Director comercial', '$510,000 MXN mensuales', 'Vino, viajes y una buena conversación siempre son un gran plan.'],
    ['Sebastián León', 55, 'Mérida', 'Director de hotelería', '$220,000 MXN mensuales', 'Me encanta la arquitectura, la música y conocer gente auténtica.'],
    ['Andrés Castillo', 61, 'León', 'Director financiero', '$680,000 MXN mensuales', 'Disfruto el bienestar, el arte y los planes sin prisa.'],
    ['Jorge Villalba', 45, 'Tijuana', 'Empresario del sector industrial', '$160,000 MXN mensuales', 'Cocina, buena música y una charla interesante.'],
    ['Emiliano Cruz', 54, 'Oaxaca', 'Director de inversiones', '$590,000 MXN mensuales', 'Me gustan los viajes culturales y descubrir la cocina local.'],
    ['Roberto Fuentes', 60, 'Cancún', 'Director de desarrollo inmobiliario', '$310,000 MXN mensuales', 'Mar, libros y experiencias nuevas en buena compañía.'],
  ].map(([name, age, city, occupation, salary, bio], index) => ({
    id: `d0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    email: `${['alejandro', 'ricardo', 'mateo', 'daniel', 'lucas', 'sebastian', 'andres', 'jorge', 'emiliano', 'roberto'][index]}.demo@example.com`,
    role: 'man' as const, name: String(name), age: Number(age), city: String(city), occupation: String(occupation), salary: String(salary), bio: String(bio), photos: profilePhotos(malePhotos, index),
  })),
  ...[
    ['Valentina Herrera', 27, 'Ciudad de México', 'Creativa, curiosa y siempre lista para descubrir algo nuevo.'],
    ['Sofía Ramírez', 22, 'Puebla', 'Disfruto el arte, los viajes y las conexiones auténticas.'],
    ['Camila Ortega', 26, 'Guadalajara', 'Diseñadora, curiosa y fan de los viajes con propósito.'],
    ['Renata Silva', 30, 'Monterrey', 'Me encantan la moda, la fotografía y descubrir restaurantes.'],
    ['Isabela Torres', 24, 'Cancún', 'Playa, arte y una conexión que se sienta genuina.'],
    ['Natalia Gómez', 28, 'Mérida', 'Amo la música en vivo, los libros y los viajes espontáneos.'],
    ['Paula Mendoza', 21, 'Querétaro', 'Alegre y siempre lista para una nueva aventura.'],
    ['Elena Ríos', 29, 'Tijuana', 'Cultura, bienestar y conexiones con intención.'],
    ['Mariana Vega', 19, 'Oaxaca', 'Me inspiran la fotografía, los mercados y la cultura local.'],
    ['Lucía Paredes', 25, 'León', 'Disfruto los cafés bonitos y conocer lugares nuevos.'],
    ['Daniela Flores', 23, 'San Luis Potosí', 'Me gustan los museos, la cocina mexicana y los paseos al aire libre.'],
    ['Regina Castillo', 28, 'Chihuahua', 'Disfruto aprender cosas nuevas y conocer rincones de México.'],
    ['Abril Navarro', 20, 'Veracruz', 'Amo el mar, la música y las tardes entre amigos.'],
    ['Fernanda Luna', 30, 'Morelia', 'Me interesan la arquitectura, el café y las buenas conversaciones.'],
    ['Ximena Reyes', 18, 'Aguascalientes', 'Estudio y disfruto la fotografía y los planes tranquilos.'],
    ['Mía Campos', 24, 'Mazatlán', 'Me encantan la playa, el baile y probar comida local.'],
    ['Carolina Méndez', 27, 'Toluca', 'Disfruto los libros, el senderismo y viajar por carretera.'],
    ['Jimena Salas', 22, 'Tuxtla Gutiérrez', 'Me inspiran la naturaleza, la cultura y las nuevas experiencias.'],
    ['Alma Vázquez', 26, 'Hermosillo', 'Amo cocinar, escuchar música y descubrir cafeterías.'],
    ['Zoe Delgado', 19, 'Culiacán', 'Estudio diseño y siempre busco ideas creativas.'],
  ].map(([name, age, city, bio], index) => ({
    id: `d0000000-0000-4000-8000-${String(index + 11).padStart(12, '0')}`,
    email: `${['valentina', 'sofia', 'camila', 'renata', 'isabela', 'natalia', 'paula', 'elena', 'mariana', 'lucia', 'daniela', 'regina', 'abril', 'fernanda', 'ximena', 'mia', 'carolina', 'jimena', 'alma', 'zoe'][index]}.demo@example.com`,
    role: 'woman' as const, name: String(name), age: Number(age), city: String(city), bio: String(bio), photos: profilePhotos(femalePhotos, index),
  })),
]
async function ensureUser(profile: DemoProfile) {
  const existing = (await db.select().from(users).where(eq(users.email, profile.email)).limit(1))[0]
  if (existing) {
    await db.update(users).set({ role: profile.role, profileIdentity: profile.role, name: profile.name, age: profile.age, country: 'México', city: profile.city, bio: profile.bio, occupation: profile.occupation ?? null, salary: profile.salary ?? null, status: 'active', plan: profile.role === 'man' ? 'free_35_plus' : null, updatedAt: now }).where(eq(users.id, existing.id))
    return (await db.select().from(users).where(eq(users.id, existing.id)).limit(1))[0]!
  }
  const passwordHash = await hashPassword(demoPassword)
  await db.insert(users).values({ id: profile.id, email: profile.email, passwordHash, role: profile.role, profileIdentity: profile.role, name: profile.name, age: profile.age, country: 'México', city: profile.city, bio: profile.bio, occupation: profile.occupation ?? null, salary: profile.salary ?? null, status: 'active', isTestAccount: true, plan: profile.role === 'man' ? 'free_35_plus' : null, createdAt: now, updatedAt: now })
  return (await db.select().from(users).where(eq(users.id, profile.id)).limit(1))[0]!
}

async function ensurePhotos(user: typeof users.$inferSelect, sourceUrls: string[]) {
  const current = await db.select().from(userPhotos).where(eq(userPhotos.userId, user.id)).orderBy(asc(userPhotos.position))
  const alreadyMigrated = current.length === sourceUrls.length && current.every((photo, index) => photo.fileKey === sourceUrls[index] && photo.approved)
  if (alreadyMigrated) return
  await db.delete(userPhotos).where(eq(userPhotos.userId, user.id))
  for (const [position, fileKey] of sourceUrls.entries()) {
    await db.insert(userPhotos).values({ id: randomUUID(), userId: user.id, fileKey, position, approved: true, createdAt: now })
  }
}

function orderedPair(a: string, b: string): [string, string] { return a < b ? [a, b] : [b, a] }

async function ensureMatch(userAId: string, userBId: string) {
  const [userA, userB] = orderedPair(userAId, userBId)
  const createdAt = new Date(now.getTime() - 1000 * 60 * 45)
  await db.insert(swipes).values({ id: randomUUID(), userId: userAId, targetUserId: userBId, action: 'like', createdAt }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like', createdAt } })
  await db.insert(swipes).values({ id: randomUUID(), userId: userBId, targetUserId: userAId, action: 'like', createdAt }).onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like', createdAt } })
  let match = (await db.select().from(matches).where(and(eq(matches.userAId, userA), eq(matches.userBId, userB))).limit(1))[0]
  if (!match) match = (await db.insert(matches).values({ id: randomUUID(), userAId: userA, userBId: userB, createdAt }).returning())[0]
  return match!
}

const seeded = []
for (const profile of demoProfiles) {
  const user = await ensureUser(profile)
  await ensurePhotos(user, profile.photos)
  seeded.push(user)
}

await db.delete(messages).where(sql`${messages.id} like 'demo-message-%'`)
const currentViewer = (await db.select().from(users).where(eq(users.email, 'qa-onboarding@example.com')).limit(1))[0] ?? seeded.find((user) => user.role === 'woman')!
const demoMen = seeded.filter((user) => user.role === 'man')
const firstMatch = await ensureMatch(currentViewer.id, demoMen[0]!.id)
await ensureMatch(currentViewer.id, demoMen[1]!.id)

console.log(`[seed-demo] ${seeded.length} perfiles demo activos (${seeded.filter((user) => user.role === 'woman').length} mujeres y ${seeded.filter((user) => user.role === 'man').length} hombres), 3 fotos por perfil y matches listos; no se insertaron mensajes.`)
const demoLogin = seeded.find((user) => user.email === 'valentina.demo@example.com')!
console.log(`[seed-demo] Login demo: ${demoLogin.email}; contraseña configurada desde DEMO_SEED_PASSWORD.`)
console.log(`[seed-demo] Match principal: ${firstMatch.id}`)

