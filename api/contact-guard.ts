/** Detección de teléfonos enviados en varias partes (mensajes seguidos con solo números). */
export const splitNumberWindowMs = 30 * 60 * 1000
const numberWordDigits: Record<string, number> = {
  cero: 1, uno: 1, una: 1, un: 1, dos: 1, tres: 1, cuatro: 1, cinco: 1, seis: 1, siete: 1, ocho: 1, nueve: 1,
  diez: 2, once: 2, doce: 2, trece: 2, catorce: 2, quince: 2, dieciseis: 2, diecisiete: 2, dieciocho: 2, diecinueve: 2,
  veinte: 2, treinta: 2, cuarenta: 2, cincuenta: 2, sesenta: 2, setenta: 2, ochenta: 2, noventa: 2, cien: 3, ciento: 3,
}

/**
 * Cuántos dígitos aporta un mensaje que solo contiene números (con o sin separadores) o números escritos.
 * Devuelve null si el mensaje tiene otro texto: entonces no forma parte de un número partido.
 */
export function numericFragmentDigits(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 40) return null
  if (/^[+\d\s().\-/]+$/.test(trimmed)) {
    const digits = trimmed.replace(/\D/g, '').length
    return digits > 0 ? digits : null
  }
  const words = trimmed.toLocaleLowerCase('es-MX').normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+|\d+/g) ?? []
  if (!words.length) return null
  let digits = 0
  for (const word of words) {
    if (/^\d+$/.test(word)) digits += word.length
    else if (word in numberWordDigits) digits += numberWordDigits[word]
    else if (word.startsWith('veinti') || word.startsWith('dieci')) digits += 2
    else if (word !== 'y' && word !== 'guion' && word !== 'punto') return null
  }
  return digits || null
}

export type SenderMessage = { senderId: string; body: string; createdAt: Date }

/** Detecta un teléfono enviado en partes: mensajes seguidos solo con números que suman 8 o más dígitos. */
export function revealsSplitPhone(previousFromSender: SenderMessage[], current: string, now = new Date()): boolean {
  let digits = numericFragmentDigits(current)
  if (!digits) return false
  let reference = now.getTime()
  for (const message of [...previousFromSender].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    if (reference - message.createdAt.getTime() > splitNumberWindowMs) break
    const fragment = numericFragmentDigits(message.body)
    if (!fragment) break
    digits += fragment
    reference = message.createdAt.getTime()
    if (digits >= 8) return true
  }
  return digits >= 8
}

/** IDs de mensajes que, juntos, forman un teléfono partido en varios mensajes del mismo remitente. */
export function splitPhoneMessageIds<T extends SenderMessage & { id: string }>(rows: T[]): Set<string> {
  const hidden = new Set<string>()
  const bySender = new Map<string, T[]>()
  for (const row of rows) bySender.set(row.senderId, [...(bySender.get(row.senderId) ?? []), row])
  for (const list of bySender.values()) {
    const ordered = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    let run: T[] = []
    let runDigits = 0
    const flush = () => { if (runDigits >= 8) run.forEach((item) => hidden.add(item.id)); run = []; runDigits = 0 }
    for (const message of ordered) {
      const fragment = numericFragmentDigits(message.body)
      const previous = run.at(-1)
      if (!fragment || (previous && message.createdAt.getTime() - previous.createdAt.getTime() > splitNumberWindowMs)) flush()
      if (fragment) { run.push(message); runDigits += fragment }
    }
    flush()
  }
  return hidden
}
