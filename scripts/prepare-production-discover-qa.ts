import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { and, eq, inArray, notInArray, or, sql } from 'drizzle-orm'
import { hashPassword } from '../api/auth/password.ts'
import { db, tursoClient } from '../api/db/client.ts'
import { blocks, matches, swipes, userPhotos, users } from '../api/db/schema.ts'

const productionDatabaseId = '01a0fe5b-9f01-7488-89a9-c619473fd8bb'
const productionHost = 'sugar-daddy-apps-factory.aws-us-east-1.turso.io'
const mexicoCity = 'Ciudad de México, Ciudad de México'
const profilePhotos = {
  woman: [
    'female-gdl.jpg', 'female-merida.jpg', 'female-puebla.jpg', 'female-student.jpg',
    'female-designer.jpg', 'female-tourism.jpg', 'female-entrepreneur.jpg',
    'female-hospitality.jpg', 'female-photographer.jpg', 'female-student-oaxaca.jpg', 'female-chef.jpg',
  ],
  man: [
    'male-architect.jpg', 'male-bank-tijuana.jpg', 'male-cdmx.jpg', 'male-energy-oaxaca.jpg',
    'male-finance.jpg', 'male-gdl.jpg', 'male-hotel-merida.jpg', 'male-hotel.jpg',
    'male-mty.jpg', 'male-office.jpg', 'male-surgeon-queretaro.jpg', 'male-tech.jpg',
  ],
}

const women = [
  ['Aurora Beltrán', 23, 'Me gusta el cine, el café de especialidad y caminar por la ciudad.'],
  ['Elisa Montoya', 28, 'Disfruto cocinar, visitar museos y aprender algo nuevo cada semana.'],
  ['Julieta Salinas', 20, 'Estudio diseño y siempre llevo una cámara conmigo.'],
  ['Miranda Lozano', 30, 'Me encantan los conciertos, viajar y las sobremesas largas.'],
  ['Lorena Campos', 25, 'Entre libros, parques y buena música encuentro mis planes favoritos.'],
  ['Fátima Cabrera', 22, 'Curiosa por la arquitectura, el arte y los lugares nuevos.'],
  ['Ana Sofía Ramos', 27, 'Disfruto hacer ejercicio, cocinar y conocer cafeterías.'],
  ['Paola Jiménez', 19, 'Estudio comunicación y me gustan los planes tranquilos.'],
  ['Celeste Cortés', 29, 'Fan de la fotografía, las plantas y los viajes cortos.'],
  ['Danae Aguilar', 24, 'Me interesan la música en vivo y las conversaciones con sentido.'],
  ['Violeta Pineda', 21, 'Creativa, alegre y siempre buscando una buena exposición.'],
  ['Clara Medina', 26, 'Me gusta correr temprano y descubrir restaurantes locales.'],
  ['Aitana Solís', 18, 'Estudio y disfruto la ilustración, el cine y los cafés.'],
  ['Natalia Rojas', 30, 'Me apasionan la cultura mexicana y las escapadas de fin de semana.'],
  ['Mariana Serrano', 22, 'Entre yoga, libros y buena comida encuentro el equilibrio.'],
  ['Renata Cárdenas', 27, 'Disfruto bailar, viajar y compartir recomendaciones de música.'],
  ['Valeria Barajas', 24, 'Me gustan los mercados, la fotografía y las tardes soleadas.'],
  ['Inés Macías', 20, 'Estudio medicina y guardo tiempo para el arte y mis amistades.'],
  ['Mónica Duarte', 28, 'Amo los perros, el senderismo y probar recetas nuevas.'],
  ['Jimena Galindo', 25, 'Me encanta el diseño, la ciudad y conocer personas interesantes.'],
  ['Emilia Navarro', 24, 'Entre la música, la cocina y el arte encuentro inspiración.'],
  ['Sara Valdés', 29, 'Me gusta explorar cafeterías y salir de viaje los fines de semana.'],
  ['Regina Fuentes', 21, 'Disfruto el cine independiente, la lectura y las caminatas.'],
  ['Abril Mercado', 26, 'Me interesan la fotografía, los museos y probar lugares nuevos.'],
  ['Diana Esquivel', 23, 'Fan de los conciertos, los perros y una buena conversación.'],
  ['Cecilia Ochoa', 30, 'Me gustan el diseño, la naturaleza y los planes espontáneos.'],
  ['Alma Rentería', 19, 'Estudio y disfruto aprender, dibujar y conocer la ciudad.'],
  ['Fernanda Vera', 27, 'Me encanta cocinar, hacer ejercicio y descubrir restaurantes.'],
  ['Ximena Leal', 22, 'Curiosa por la tecnología, el arte y las escapadas cortas.'],
  ['Luz María Ibarra', 28, 'Disfruto las sobremesas, la música y visitar lugares tranquilos.'],
  ['Nora Cárdenas', 20, 'Estudio arquitectura y me inspiran los edificios y el cine.'],
  ['Mía Robles', 25, 'Me gustan las plantas, los mercados y tomar fotografías.'],
  ['Paulina Téllez', 18, 'Me interesan la moda, los libros y los cafés bonitos.'],
  ['Bárbara Ríos', 29, 'Me encanta nadar, viajar y aprender sobre otras culturas.'],
  ['Daniela Ponce', 24, 'Entre yoga, arte y buena comida paso mis días favoritos.'],
  ['Marisol Acosta', 27, 'Disfruto caminar, visitar galerías y escuchar música en vivo.'],
  ['Isabel Neri', 23, 'Me gusta cocinar con amigos y descubrir rincones de la ciudad.'],
  ['Carolina Vega', 30, 'Fan de los viajes en carretera, la fotografía y los animales.'],
  ['Rocío Padilla', 21, 'Estudio comunicación y disfruto el teatro y los museos.'],
] as const

const men = [
  ['Esteban Lozano', 45, 'Director de operaciones', '180000'],
  ['Rodrigo Fuentes', 47, 'Socio de consultoría', '250000'],
  ['Mauricio Paredes', 49, 'Director financiero', '320000'],
  ['Daniel Carrillo', 52, 'Cirujano', '400000'],
  ['Andrés Beltrán', 54, 'Director de tecnología', '480000'],
  ['Felipe Montoya', 57, 'Socio de firma legal', '550000'],
  ['Arturo Salinas', 59, 'Director general', '620000'],
  ['Leonardo Núñez', 61, 'Inversionista', '700000'],
  ['Tomás Ríos', 63, 'Empresario', '750000'],
  ['Emilio Castañeda', 64, 'Presidente de empresa', '800000'],
  ['Gabriel Vela', 45, 'Director de logística', '190000'],
  ['Enrique Soler', 46, 'Socio de consultoría', '230000'],
  ['Jorge Landa', 48, 'Director de tecnología', '290000'],
  ['Rafael Orozco', 50, 'Empresario', '360000'],
  ['Héctor Villaseñor', 51, 'Director comercial', '420000'],
  ['Ignacio Rosales', 53, 'Socio de despacho', '510000'],
  ['Alberto Sosa', 55, 'Director de inversiones', '590000'],
  ['Víctor Ceballos', 56, 'Cirujano', '650000'],
  ['Sergio Alcázar', 58, 'Presidente de empresa', '720000'],
  ['Raúl Zamora', 60, 'Inversionista', '780000'],
  ['Óscar Cárdenas', 62, 'Director general', '800000'],
  ['Manuel Duarte', 64, 'Socio de firma financiera', '800000'],
  ['Eduardo Parra', 47, 'Director de energía', '260000'],
  ['Roberto Nájera', 49, 'Empresario', '340000'],
  ['Fernando Treviño', 52, 'Director de hospital', '450000'],
  ['Alejandro Trejo', 54, 'Socio de empresa', '530000'],
  ['Arturo Montalvo', 57, 'Director de operaciones', '610000'],
  ['Pablo Santillán', 59, 'Inversionista', '690000'],
  ['Ricardo Ocampo', 61, 'Presidente de consejo', '760000'],
  ['Esteban Miramontes', 63, 'Empresario', '790000'],
] as const

if (process.env.CONFIRM_PRODUCTION_DISCOVER_QA !== 'YES') {
  throw new Error('Falta la confirmación CONFIRM_PRODUCTION_DISCOVER_QA=YES.')
}
if (process.env.TURSO_DATABASE_ID !== productionDatabaseId || !process.env.TURSO_DATABASE_URL?.startsWith('libsql://')) {
  throw new Error('La conexión no coincide con la base Turso de producción esperada.')
}
if (new URL(process.env.TURSO_DATABASE_URL).hostname !== productionHost) {
  throw new Error('El host Turso no coincide con el destino esperado.')
}

const allUsers = await db.select().from(users)
function qaAccount(alias: string, expectedName: string, role: string, age: number) {
  const found = allUsers.filter((user) => {
    const [localPart, domain] = user.email.toLowerCase().split('@')
    return localPart?.replace(/[^a-z0-9]/g, '') === alias && domain === 'gmail.com'
  })
  if (found.length !== 1) throw new Error(`No se pudo identificar de forma única la cuenta QA ${expectedName}.`)
  const account = found[0]!
  if (account.name !== expectedName || account.role !== role || account.age !== age || account.status !== 'active') {
    throw new Error(`La cuenta QA ${expectedName} no coincide con el perfil activo esperado.`)
  }
  return account
}

const testAccounts = [
  qaAccount('hombrea', 'Hombre A', 'man', 40),
  qaAccount('mujera', 'Maria', 'woman', 25),
  qaAccount('hombreb', 'Hombre B', 'man', 30),
  qaAccount('mujerb', 'Mujer B', 'woman', 28),
]
for (const account of testAccounts) {
  const photos = await db.select().from(userPhotos).where(eq(userPhotos.userId, account.id))
  if (photos.length !== 3) throw new Error(`La cuenta QA ${account.name} no tiene exactamente tres fotos; no se hicieron cambios.`)
}

const seedEmails = [
  ...women.map((_, index) => `qa-scroll-mujer-${String(index + 1).padStart(2, '0')}@example.net`),
  ...men.map((_, index) => `qa-scroll-hombre-${String(index + 1).padStart(2, '0')}@example.net`),
]
const existingSeedRows = await db.select({ email: users.email, id: users.id }).from(users).where(inArray(users.email, seedEmails))
const existingSeedEmails = new Set(existingSeedRows.map((row) => row.email))
for (const row of existingSeedRows) {
  const profile = allUsers.find((user) => user.id === row.id)
  const photos = await db.select().from(userPhotos).where(eq(userPhotos.userId, row.id))
  if (!profile || profile.status !== 'active' || profile.country !== 'México' || profile.city !== mexicoCity || photos.length !== 3) {
    throw new Error(`La cuenta QA ${row.email} no coincide con la configuración esperada; no se hicieron cambios.`)
  }
}
const uniqueAssets = [...new Set([...profilePhotos.woman, ...profilePhotos.man])]
const missingAssets = uniqueAssets.filter((file) => !existsSync(resolve('public/profiles', file)))
if (missingAssets.length) throw new Error(`Faltan imágenes demo requeridas: ${missingAssets.join(', ')}.`)

const now = new Date()
const seedProfiles: Array<{ name: string; age: number; bio?: string; occupation?: string; salary?: string; role: 'woman' | 'man'; email: string }> = [
  ...women.map(([name, age, bio], index) => ({ name, age, bio, role: 'woman' as const, email: seedEmails[index]! })),
  ...men.map(([name, age, occupation, salary], index) => ({ name, age, occupation, salary, role: 'man' as const, email: seedEmails[women.length + index]! })),
]
const seedUsers = await Promise.all(seedProfiles.filter((profile) => !existingSeedEmails.has(profile.email)).map(async (profile) => ({
    id: randomUUID(),
    email: profile.email,
    passwordHash: await hashPassword(randomBytes(40).toString('base64url')),
    role: profile.role,
    profileIdentity: profile.role,
    name: profile.name,
    age: profile.age,
    country: 'México',
    city: mexicoCity,
    bio: profile.bio ?? 'Me gusta viajar, la cultura y conocer personas con intereses propios.',
    occupation: profile.role === 'man' ? profile.occupation ?? null : null,
    salary: profile.role === 'man' ? profile.salary ?? null : null,
    status: 'active',
    isTestAccount: true,
    termsAcceptedAt: now,
    notificationsEnabled: false,
    createdAt: now,
    updatedAt: now,
  })))
const seedPhotos = seedUsers.flatMap((user) => {
  const isWoman = user.role === 'woman'
  const assets = isWoman ? profilePhotos.woman : profilePhotos.man
  const roleIndex = Math.max(0, Number(user.email.match(/-(\d+)@/)?.[1] ?? 1) - 1)
  return [0, 1, 2].map((position) => ({
    id: randomUUID(),
    userId: user.id,
    fileKey: `/profiles/${assets[(roleIndex + position * 3) % assets.length]!}`,
    position,
    approved: false,
    createdAt: now,
  }))
})

const pairIds = [
  [testAccounts[0]!.id, testAccounts[1]!.id],
  [testAccounts[2]!.id, testAccounts[3]!.id],
] as const

await db.transaction(async (tx) => {
  if (seedUsers.length) {
    await tx.insert(users).values(seedUsers)
    await tx.insert(userPhotos).values(seedPhotos)
  }
  for (const account of testAccounts) {
    await tx.update(users).set({ city: mexicoCity, country: 'México', isTestAccount: true, updatedAt: now }).where(eq(users.id, account.id))
  }
  if (existingSeedRows.length) await tx.update(users).set({ isTestAccount: true, updatedAt: now }).where(inArray(users.id, existingSeedRows.map((row) => row.id)))
  for (const [leftId, rightId] of pairIds) {
    for (const [userId, targetUserId] of [[leftId, rightId], [rightId, leftId]]) {
      await tx.insert(swipes).values({ id: randomUUID(), userId, targetUserId, action: 'like', createdAt: now })
        .onConflictDoUpdate({ target: [swipes.userId, swipes.targetUserId], set: { action: 'like', createdAt: now } })
    }
    const [userAId, userBId] = leftId < rightId ? [leftId, rightId] : [rightId, leftId]
    const existing = (await tx.select({ id: matches.id }).from(matches).where(and(eq(matches.userAId, userAId), eq(matches.userBId, userBId))).limit(1))[0]
    if (!existing) await tx.insert(matches).values({ id: randomUUID(), userAId, userBId, createdAt: now })
  }
})

async function discoverableCount(viewerId: string, targetRole: string) {
  const decisions = await db.select({ targetUserId: swipes.targetUserId }).from(swipes).where(eq(swipes.userId, viewerId))
  const userBlocks = await db.select().from(blocks).where(or(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, viewerId)))
  const excluded = [...new Set([...decisions.map(({ targetUserId }) => targetUserId), ...userBlocks.map((block) => block.blockerId === viewerId ? block.blockedId : block.blockerId)])]
  const rows = await db.select().from(users).where(and(
    eq(users.status, 'active'), eq(users.role, targetRole), eq(users.country, 'México'),
    or(eq(users.city, mexicoCity), eq(users.city, 'Ciudad de México')),
    sql`${users.email} NOT LIKE '%.demo@example.com'`,
    ...(excluded.length ? [notInArray(users.id, excluded)] : []),
  ))
  let ready = 0
  for (const user of rows) {
    const photos = await db.select({ id: userPhotos.id }).from(userPhotos).where(eq(userPhotos.userId, user.id))
    if (photos.length >= 3) ready += 1
  }
  return ready
}

const results = await Promise.all(testAccounts.map((account) => discoverableCount(account.id, account.role === 'man' ? 'woman' : 'man')))
const matchesCount = await db.select({ id: matches.id }).from(matches).where(or(
  and(eq(matches.userAId, pairIds[0][0]), eq(matches.userBId, pairIds[0][1])),
  and(eq(matches.userAId, pairIds[0][1]), eq(matches.userBId, pairIds[0][0])),
  and(eq(matches.userAId, pairIds[1][0]), eq(matches.userBId, pairIds[1][1])),
  and(eq(matches.userAId, pairIds[1][1]), eq(matches.userBId, pairIds[1][0])),
))
if (matchesCount.length !== 2) throw new Error('Verificación de matches QA incompleta.')

console.log(`[discover-qa] ${women.length} mujeres y ${men.length} hombres de prueba en CDMX; sus fotos quedan pendientes pero visibles.`)
console.log(`[discover-qa] Match listo: Hombre A + Mujer A (Maria); Match listo: Hombre B + Mujer B.`)
console.log(`[discover-qa] Cuentas Hombre A, Mujer A, Hombre B y Mujer B alineadas a CDMX; perfiles disponibles por cuenta: ${results.join(', ')}.`)
console.log('[discover-qa] No se cambiaron contraseñas ni se enviaron mensajes. La moderación sigue disponible en el panel admin.')

await tursoClient.close()
