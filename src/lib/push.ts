import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { apiRequest } from './api'

/**
 * Notificaciones nativas con @capacitor/push-notifications (FCM en Android).
 * Se usa registerPlugin para no depender de los tipos del paquete en la web;
 * el plugin nativo se instala con `bun install` y `bunx cap sync android`.
 */
type PermissionState = 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied'
type PushActionEvent = { actionId: string; notification: { data?: Record<string, string> } }
type PushReceivedEvent = { title?: string; body?: string; data?: Record<string, string> }
type PushPlugin = {
  checkPermissions(): Promise<{ receive: PermissionState }>
  requestPermissions(): Promise<{ receive: PermissionState }>
  register(): Promise<void>
  createChannel(channel: { id: string; name: string; description?: string; importance?: 1 | 2 | 3 | 4 | 5; visibility?: -1 | 0 | 1; sound?: string; vibration?: boolean }): Promise<void>
  addListener(event: 'registration', handler: (token: { value: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'registrationError', handler: (error: { error: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'pushNotificationReceived', handler: (notification: PushReceivedEvent) => void): Promise<PluginListenerHandle>
  addListener(event: 'pushNotificationActionPerformed', handler: (action: PushActionEvent) => void): Promise<PluginListenerHandle>
  removeAllListeners(): Promise<void>
}

const PushNotifications = registerPlugin<PushPlugin>('PushNotifications')
const tokenStorageKey = 'sugar:push-token'

export type PushRoute = { route?: string; matchId?: string; kind?: string }
/**
 * unsupported = navegador web; outdated = app Android instalada antes de la 1.6 (sin el módulo nativo);
 * prompt = aún no se ha pedido; granted / denied = respuesta de la persona.
 */
export type PushPermission = 'unsupported' | 'outdated' | 'prompt' | 'granted' | 'denied'

let listenersReady = false
let openHandler: ((target: PushRoute) => void) | null = null
let foregroundHandler: (() => void) | null = null

export async function pushPermissionState(): Promise<PushPermission> {
  if (!Capacitor.isNativePlatform()) return 'unsupported'
  if (!Capacitor.isPluginAvailable('PushNotifications')) return 'outdated'
  try {
    const permission = await PushNotifications.checkPermissions()
    if (permission.receive === 'granted') return 'granted'
    if (permission.receive === 'denied') return 'denied'
    return 'prompt'
  } catch {
    return 'unsupported'
  }
}

async function ensureListeners() {
  if (listenersReady) return
  listenersReady = true
  if (Capacitor.getPlatform() === 'android') {
    await PushNotifications.createChannel({ id: 'sugar_default', name: 'Sugar', description: 'Me gusta, matches y mensajes', importance: 4, visibility: 1, vibration: true }).catch(() => undefined)
  }
  await PushNotifications.addListener('registration', (token) => {
    try { localStorage.setItem(tokenStorageKey, token.value) } catch { /* almacenamiento opcional */ }
    void apiRequest('/api/push/tokens', { method: 'POST', body: JSON.stringify({ token: token.value, platform: Capacitor.getPlatform() }) }).catch(() => undefined)
  })
  await PushNotifications.addListener('registrationError', (error) => console.warn('[push] Registro fallido:', error.error))
  await PushNotifications.addListener('pushNotificationReceived', () => foregroundHandler?.())
  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => openHandler?.(action.notification.data ?? {}))
}

/** Conecta los avisos al abrir la app. Si ya hay permiso, registra el dispositivo sin preguntar. */
export async function initPushNotifications(onOpen: (target: PushRoute) => void, onForeground?: () => void): Promise<PushPermission> {
  openHandler = onOpen
  foregroundHandler = onForeground ?? null
  const state = await pushPermissionState()
  if (state !== 'granted') return state
  try {
    await ensureListeners()
    await PushNotifications.register()
  } catch (error) {
    console.warn('[push] No se pudieron activar las notificaciones:', error)
  }
  return state
}

/** Muestra el permiso del sistema (Android 13+) y registra el dispositivo si la persona acepta. */
export async function enablePushNotifications(): Promise<PushPermission> {
  if (await pushPermissionState() !== 'prompt') return await pushPermissionState()
  try {
    const permission = await PushNotifications.requestPermissions()
    if (permission.receive !== 'granted') return 'denied'
    await ensureListeners()
    await PushNotifications.register()
    return 'granted'
  } catch (error) {
    console.warn('[push] No se pudo pedir el permiso:', error)
    return 'denied'
  }
}

/** Al cerrar sesión, el dispositivo deja de recibir avisos de esa cuenta. */
export async function unregisterPushToken(): Promise<void> {
  let token: string | null
  try { token = localStorage.getItem(tokenStorageKey) } catch { token = null }
  if (!token) return
  await apiRequest('/api/push/tokens', { method: 'DELETE', body: JSON.stringify({ token }) }).catch(() => undefined)
}
