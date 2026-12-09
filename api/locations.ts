import { City, State } from 'country-state-city'

export type MexicanCityOption = { value: string; name: string; state: string; custom?: boolean }

function normalize(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es-MX')
}

const mexicanStates = (State.getStatesOfCountry('MX') ?? []).map((state) => state.name)

const cityOptions: MexicanCityOption[] = Array.from(new Map(
  (City.getCitiesOfCountry('MX') ?? []).map((city) => {
    const state = State.getStateByCodeAndCountry(city.stateCode, 'MX')?.name ?? city.stateCode
    // El catálogo trae algunos nombres con el sufijo en inglés "Municipality".
    const name = city.name.replace(/\s+Municipality$/i, '').trim()
    const option = { value: `${name}, ${state}`, name, state }
    return [`${normalize(name)}|${normalize(state)}`, option] as const
  }),
).values()).sort((left, right) => left.value.localeCompare(right.value, 'es-MX'))

/** Cada estado también se puede elegir completo, para quien no encuentra su localidad. */
const stateOptions: MexicanCityOption[] = mexicanStates.map((state) => ({ value: state, name: state, state: 'Todo el estado' }))

const allOptions = [...stateOptions, ...cityOptions]
const canonicalValues = new Map(allOptions.map((option) => [normalize(option.value), option.value]))
const cityNames = new Map(cityOptions.map((city) => [normalize(city.name), city.name]))

/** Nombres cortos que la gente escribe en México. */
const aliases: Record<string, string> = {
  cdmx: 'Ciudad de México', df: 'Ciudad de México', 'distrito federal': 'Ciudad de México', 'mexico df': 'Ciudad de México',
  edomex: 'Estado de México', gdl: 'Guadalajara', mty: 'Monterrey', qro: 'Querétaro', slp: 'San Luis Potosí', bc: 'Baja California', bcs: 'Baja California Sur',
  cancun: 'Cancún', 'playa del carmen': 'Playa del Carmen', 'los cabos': 'Cabo San Lucas', cabo: 'Cabo San Lucas', vallarta: 'Puerto Vallarta',
}

const popularCityPairs = [
  ['Ciudad de México', 'Ciudad de México'], ['Guadalajara', 'Jalisco'], ['Monterrey', 'Nuevo León'], ['Puebla', 'Puebla'],
  ['Tijuana', 'Baja California'], ['Mérida', 'Yucatán'], ['Querétaro', 'Querétaro'], ['León', 'Guanajuato'],
  ['Cancún', 'Quintana Roo'], ['Toluca', 'Estado de México'], ['San Luis Potosí', 'San Luis Potosí'], ['Aguascalientes', 'Aguascalientes'],
  ['Zapopan', 'Jalisco'], ['Chihuahua', 'Chihuahua'], ['Ciudad Juárez', 'Chihuahua'], ['Hermosillo', 'Sonora'],
  ['Culiacán', 'Sinaloa'], ['Mazatlán', 'Sinaloa'], ['Morelia', 'Michoacán de Ocampo'], ['Veracruz', 'Veracruz de Ignacio de la Llave'],
  ['Oaxaca', 'Oaxaca'], ['Puerto Vallarta', 'Jalisco'], ['Playa del Carmen', 'Quintana Roo'], ['Saltillo', 'Coahuila de Zaragoza'],
  ['Torreón', 'Coahuila de Zaragoza'], ['Cuernavaca', 'Morelos'], ['Villahermosa', 'Tabasco'], ['Tuxtla Gutiérrez', 'Chiapas'],
  ['Acapulco de Juárez', 'Guerrero'], ['Mexicali', 'Baja California'], ['La Paz', 'Baja California Sur'], ['Durango', 'Durango'],
] as const
const popularCities = popularCityPairs.flatMap(([name, state]) => {
  const option = cityOptions.find((city) => normalize(city.name) === normalize(name) && normalize(city.state) === normalize(state))
    ?? cityOptions.find((city) => normalize(city.name) === normalize(name))
  return option ? [option] : []
})

/** Busca en todas las ciudades y estados de México. Las coincidencias por inicio salen primero. */
export function searchMexicanCities(query: string): MexicanCityOption[] {
  const raw = normalize(query)
  if (raw.length < 2) return popularCities
  const normalizedQuery = normalize(aliases[raw] ?? query)
  const startsWith: MexicanCityOption[] = []
  const contains: MexicanCityOption[] = []
  for (const option of allOptions) {
    const name = normalize(option.name)
    if (name.startsWith(normalizedQuery)) startsWith.push(option)
    else if (name.includes(normalizedQuery) || normalize(option.state).includes(normalizedQuery)) contains.push(option)
    if (startsWith.length >= 80) break
  }
  return [...startsWith, ...contains].slice(0, 80)
}

const freeTextPattern = /^[\p{L}\p{M}0-9 .,'()-]{2,80}$/u

/** Acepta ciudades del catálogo, valores antiguos solo con ciudad y ciudades escritas a mano. */
export function mexicanCityValue(value: unknown): string {
  const city = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!city || city.length > 180) throw new Error('Selecciona o escribe tu ciudad.')
  const normalized = normalize(city)
  const alias = aliases[normalized]
  if (alias) return canonicalValues.get(normalize(alias)) ?? cityNames.get(normalize(alias)) ?? alias
  const canonical = canonicalValues.get(normalized)
  if (canonical) return canonical
  const cityName = cityNames.get(normalized)
  if (cityName) return city
  // Ciudad que no está en el catálogo: se guarda tal como la escribió la persona.
  if (freeTextPattern.test(city) && /\p{L}/u.test(city)) return city
  throw new Error('Escribe una ciudad válida (solo letras, números y espacios).')
}
