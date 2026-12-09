import { promisify } from 'node:util'
import { randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from 'node:crypto'

const scrypt = promisify(scryptCallback)

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const derived = await scrypt(password, salt, 64) as Buffer
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, saltValue, hashValue] = encoded.split('$')
  if (algorithm !== 'scrypt' || !saltValue || !hashValue) return false
  const expected = Buffer.from(hashValue, 'base64url')
  const salt = Buffer.from(saltValue, 'base64url')
  const matches = (actual: Buffer) => expected.length === actual.length && timingSafeEqual(expected, actual)
  let asyncResult = 'mismatch'
  try {
    if (matches(await scrypt(password, salt, expected.length) as Buffer)) return true
  } catch (error) {
    asyncResult = `threw ${error instanceof Error ? error.message : String(error)}`
  }
  // Con la clave correcta, scrypt asíncrono falló de forma intermitente en el gateway: se
  // confirma con la versión síncrona antes de rechazar. El log nunca incluye datos del usuario.
  try {
    const valid = matches(scryptSync(password, salt, expected.length))
    console.error(`[auth] scrypt async=${asyncResult} sync=${valid ? 'match' : 'mismatch'}`)
    return valid
  } catch (error) {
    console.error(`[auth] scrypt async=${asyncResult} sync=threw ${error instanceof Error ? error.message : String(error)}`)
    return false
  }
}
