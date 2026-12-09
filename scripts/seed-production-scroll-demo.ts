import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { eq, inArray } from 'drizzle-orm'
import { hashPassword } from '../api/auth/password.ts'
import { db, tursoClient } from '../api/db/client.ts'
import { userPhotos, users } from '../api/db/schema.ts'

const productionDatabaseId = '01a0fe5b-9f01-7488-89a9-c619473fd8bb'
const productionHost = 'sugar-daddy-apps-factory.aws-us-east-1.turso.io'
const testerEmail = 'vasquesoto@gmail.com'
const profilePhotos = [
  'female-gdl.jpg', 'female-merida.jpg', 'female-puebla.jpg', 'female-student.jpg',
  'female-designer.jpg', 'female-tourism.jpg', 'female-entrepreneur.jpg',
  'female-hospitality.jpg', 'female-photographer.jpg', 'female-student-oaxaca.jpg', 'female-chef.jpg',
]

const profiles = [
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
] as const

if (process.env.CONFIRM_PRODUCTION_SCROLL_DEMO !== 'YES') {
  throw new Error('Falta la confirmación explícita CONFIRM_PRODUCTION_SCROLL_DEMO=YES.')
}
if (process.env.TURSO_DATABASE_ID !== productionDatabaseId || !process.env.TURSO_DATABASE_URL?.startsWith('libsql://')) {
  throw new Error('La conexión no coincide con la base de producción autorizada.')
}
if (new URL(process.env.TURSO_DATABASE_URL).hostname !== productionHost) {
  throw new Error('El host de base de datos no coincide con el destino esperado.')
}

const tester = (await db.select({ id: users.id, role: users.role, age: users.age, status: users.status }).from(users).where(eq(users.email, testerEmail)).limit(1))[0]
if (!tester || tester.role !== 'man' || tester.age !== 50 || tester.status !== 'active') {
  throw new Error('La cuenta de prueba no coincide con el registro activo esperado; no se hicieron cambios.')
}

const emails = profiles.map((_, index) => `scroll-demo-${String(index + 1).padStart(2, '0')}@example.net`)
const existing = await db.select({ email: users.email }).from(users).where(inArray(users.email, emails))
if (existing.length > 0 && existing.length < profiles.length) {
  throw new Error('Hay una carga parcial de perfiles; no se hicieron cambios automáticos.')
}

const photoFiles = [...new Set(profilePhotos)]
const missingPhotos = photoFiles.filter((file) => !existsSync(resolve('public/profiles', file)))
if (missingPhotos.length) throw new Error(`Faltan imágenes locales requeridas (${missingPhotos.length}); no se hicieron cambios.`)

if (existing.length === 0) {
  const now = new Date()
  const rows = await Promise.all(profiles.map(async ([name, age, city, bio], index) => ({
    id: randomUUID(),
    email: emails[index]!,
    passwordHash: await hashPassword(randomBytes(48).toString('base64url')),
    role: 'woman',
    profileIdentity: 'woman',
    name,
    age,
    country: 'México',
    city,
    bio,
    status: 'active',
    plan: null,
    createdAt: now,
    updatedAt: now,
  })))
  const photos = rows.flatMap((user, index) => [0, 1, 2].map((offset) => ({
    id: randomUUID(),
    userId: user.id,
    fileKey: `/profiles/${profilePhotos[(index + offset) % profilePhotos.length]!}`,
    position: offset,
    approved: true,
    createdAt: now,
  })))

  await db.transaction(async (tx) => {
    await tx.insert(users).values(rows)
    await tx.insert(userPhotos).values(photos)
  })
}

const counts = await tursoClient.execute({
  sql: `select count(*) as total,
          sum(case when (select count(*) from user_photos p where p.user_id = u.id and p.approved = 1) >= 3 then 1 else 0 end) as photo_ready
        from users u
        where u.email in (${emails.map(() => '?').join(', ')}) and u.status = 'active' and u.role = 'woman'`,
  args: emails,
})
const discoverable = await tursoClient.execute({
  sql: `select count(*) as total from users u
        where u.role = 'woman' and u.status = 'active' and u.email not like '%.demo@example.com'
          and u.email like 'scroll-demo-%@example.net'
          and (select count(*) from user_photos p where p.user_id = u.id and p.approved = 1) >= 3
          and not exists (select 1 from swipes s where s.user_id = ? and s.target_user_id = u.id)
          and not exists (select 1 from blocks b where (b.blocker_id = ? and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = ?))`,
  args: [tester.id, tester.id, tester.id],
})

const saved = Number(counts.rows[0]?.total ?? 0)
const photoReady = Number(counts.rows[0]?.photo_ready ?? 0)
const visible = Number(discoverable.rows[0]?.total ?? 0)
if (saved !== profiles.length || photoReady !== profiles.length || visible !== profiles.length) {
  throw new Error(`Verificación incompleta: guardados=${saved}, fotos listas=${photoReady}, visibles para la cuenta=${visible}.`)
}

console.log(`[seed-production-scroll-demo] ${saved} perfiles de ejemplo activos; ${photoReady} con 3 fotos aprobadas; ${visible} disponibles para la cuenta de prueba.`)
console.log('[seed-production-scroll-demo] Correos reservados example.net; contraseña aleatoria no entregada; sin notificaciones ni matches creados.')
