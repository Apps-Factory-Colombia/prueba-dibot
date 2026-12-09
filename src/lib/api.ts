export type Offer = {
  regularPriceMxn: number
  launchPriceMxn: number
  currency: string
  message: string
  paymentMethods: string[]
  recurring: boolean
  billingPeriod?: 'semana' | '30 días'
  billingInterval?: 'day' | 'week' | 'month' | '30days'
  kind?: 'weekly_access' | 'premium_gifts'
}

export type ApiErrorShape = { error?: string; message?: string; offer?: Offer; requestId?: string }

export type BackendPhoto = { id: string; position: number; url: string; approved?: boolean; moderationStatus?: string; moderationReason?: string | null }

export type BackendUser = {
  id: string
  email?: string
  role: string
  profileIdentity?: 'woman' | 'man' | 'prefer-not-to-say' | null
  name: string
  age: number
  country?: string
  city: string
  bio: string
  status?: string
  plan?: string | null
  weeklyAccessUntil?: string | null
  premiumUntil?: string | null
  paidAt?: string | null
  premiumGifts?: boolean
  occupation?: string | null
  salary?: string | null
  salaryRange?: string | null
  economicActivity?: string | null
  notificationsEnabled?: boolean
  photos?: BackendPhoto[]
  demoProfile?: boolean
  createdAt?: string | null
  isTestAccount?: boolean
  unreadCount?: number
  lastActivityAt?: string | null
}

export class ApiError extends Error {
  status: number
  payload: ApiErrorShape

  constructor(status: number, payload: ApiErrorShape) {
    super(payload.message || payload.error || 'No se pudo completar la solicitud.')
    this.name = 'ApiError'
    this.status = status
    this.payload = payload
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) headers.set('content-type', 'application/json')
  // Sin límite, un servidor colgado deja la app cargando para siempre (p. ej. "Abriendo tu espacio").
  const signal = init.signal ?? AbortSignal.timeout(init.body instanceof FormData ? 90_000 : 20_000)
  let response: Response
  try {
    response = await fetch(path, { ...init, headers, signal, credentials: 'include' })
  } catch (caught) {
    if (init.signal?.aborted) throw caught
    throw new ApiError(0, { error: 'No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.' })
  }
  const payload = await response.json().catch(() => ({})) as T & ApiErrorShape
  if (!response.ok) {
    // 402 PAYMENT_REQUIRED trae la oferta del plan; App la muestra en un modal.
    if (response.status === 402 && payload.offer) window.dispatchEvent(new CustomEvent<Offer>('dibot:payment-required', { detail: payload.offer }))
    throw new ApiError(response.status, response.status === 402 ? { ...payload, error: 'Este plan requiere pago para continuar.' } : payload)
  }
  return payload as T
}

export function photoFor(user: BackendUser): string {
  return user.photos?.[0]?.url || '/avatar-placeholder.svg'
}
