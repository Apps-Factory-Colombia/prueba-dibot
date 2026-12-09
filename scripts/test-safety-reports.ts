// Prueba funcional del flujo de denuncias: envío desde la app → almacenamiento → revisión administrativa.
// Usa cuentas QA reales y deja todas las denuncias de prueba cerradas al terminar.
// Uso: SAFETY_TEST_BASE_URL=http://127.0.0.1:3001 SAFETY_TEST_USER_EMAIL=... SAFETY_TEST_USER_PASSWORD=... SAFETY_TEST_ADMIN_EMAIL=... SAFETY_TEST_ADMIN_PASSWORD=... bun scripts/test-safety-reports.ts
// La cuenta de usuario debe ser QA (is_test_account) y tener un match con otra cuenta QA.
const baseUrl = (process.env.SAFETY_TEST_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '')
const reporterCredentials = { email: process.env.SAFETY_TEST_USER_EMAIL || '', password: process.env.SAFETY_TEST_USER_PASSWORD || '' }
const adminCredentials = { email: process.env.SAFETY_TEST_ADMIN_EMAIL || '', password: process.env.SAFETY_TEST_ADMIN_PASSWORD || '' }

type Json = Record<string, unknown> & { data?: any; error?: string; counts?: any }
let failures = 0
let passes = 0

function check(condition: unknown, label: string, detail?: unknown) {
  if (condition) { passes += 1; console.log(`  ✓ ${label}`) }
  else { failures += 1; console.log(`  ✗ ${label}${detail === undefined ? '' : ` → ${JSON.stringify(detail).slice(0, 300)}`}`) }
}

class Client {
  cookie = ''
  async call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Json }> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) this.cookie = setCookie.split(';')[0]
    const text = await response.text()
    let json: Json = {}
    try { json = text ? JSON.parse(text) as Json : {} } catch { json = { error: text.slice(0, 200) } }
    return { status: response.status, json }
  }
}

const anonymous = new Client()
const reporter = new Client()
const admin = new Client()
const created: string[] = []
let urgentCreated = 0

console.log(`Prueba de denuncias contra ${baseUrl}`)

console.log('\n1. Seguridad de acceso')
check((await anonymous.call('POST', '/api/safety-reports', { reason: 'other', description: 'Sin sesión no se debe aceptar.' })).status === 401, 'Sin sesión: POST /api/safety-reports responde 401')

console.log('\n2. Usuario envía denuncias')
const login = await reporter.call('POST', '/api/auth/login', reporterCredentials)
check(login.status === 200 && login.json.data?.user?.id, 'Inicio de sesión de la cuenta QA', login.json)
const reporterId = login.json.data?.user?.id as string
check((await reporter.call('GET', '/api/admin/safety-reports')).status === 403, 'Un usuario no puede abrir el panel de denuncias (403)')
const reasons = await reporter.call('GET', '/api/safety-reports/reasons')
check(reasons.json.data?.some((reason: any) => reason.value === 'child_sexual_abuse' && reason.childSafety), 'El catálogo incluye "Explotación o abuso sexual infantil (EASI)"')
check((await reporter.call('POST', '/api/safety-reports', { reason: 'no_existe', description: 'Motivo inválido de prueba.' })).status === 400, 'Motivo inválido → 400')
check((await reporter.call('POST', '/api/safety-reports', { reason: 'other', description: 'corta' })).status === 400, 'Descripción de menos de 10 caracteres → 400')

const general = await reporter.call('POST', '/api/safety-reports', { reason: 'technical', description: '[PRUEBA AUTOMÁTICA] Problema técnico reportado desde Perfil → Reportar un problema.' })
check(general.status === 201 && general.json.data?.reference?.startsWith('SR-'), 'Denuncia general guardada con referencia', general.json)
if (general.json.data?.id) created.push(general.json.data.id)

const child = await reporter.call('POST', '/api/safety-reports', { reason: 'child_sexual_abuse', description: '[PRUEBA AUTOMÁTICA] Verificación del flujo de denuncia de EASI. No es un caso real.' })
check(child.status === 201 && child.json.data?.childSafety === true && child.json.data?.priority === 'urgent', 'Denuncia EASI guardada como urgente', child.json)
check(['sent', 'not_configured', 'failed'].includes(child.json.data?.notification), `Aviso al responsable procesado (estado: ${child.json.data?.notification})`)
if (child.json.data?.id) { created.push(child.json.data.id); urgentCreated += 1 }

console.log('\n3. Denuncia desde un chat (mensaje concreto)')
check(Boolean(adminCredentials.email && adminCredentials.password), 'Credenciales de administrador para la prueba')
const adminLogin = await admin.call('POST', '/api/auth/admin/login', adminCredentials)
check(adminLogin.status === 200, 'Inicio de sesión del administrador', adminLogin.json)
// Las cuentas QA pueden estar suspendidas (sin pase). Se activan solo durante la prueba y se restauran al final.
const reporterOriginalStatus = login.json.data?.user?.status as string | undefined
if (reporterOriginalStatus === 'suspended') await admin.call('PATCH', `/api/admin/users/${reporterId}`, { status: 'active' })
const matchList = await reporter.call('GET', '/api/matches')
const match = (matchList.json.data ?? []).find((item: any) => item.status !== 'request') ?? matchList.json.data?.[0]
check(Boolean(match?.id), 'La cuenta QA tiene una conversación', matchList.json)

let chatReportId = ''
let partnerId = ''
if (match?.id) {
  partnerId = match.user.id
  const sent = await admin.call('POST', `/api/admin/users/${partnerId}/matches/${match.id}/messages`, { body: '[PRUEBA AUTOMÁTICA] Mensaje que será denunciado y eliminado.' })
  check(sent.status === 201 || sent.status === 200, 'Mensaje de prueba enviado por la otra cuenta QA', sent.json)
  const messages = await reporter.call('GET', `/api/matches/${match.id}/messages`)
  const testMessage = (messages.json.data ?? []).filter((message: any) => message.senderId === partnerId && String(message.body).includes('[PRUEBA AUTOMÁTICA]')).at(-1)
  check(Boolean(testMessage?.id), 'El denunciante ve el mensaje en su chat')
  check((await reporter.call('POST', '/api/safety-reports', { reason: 'harassment', description: 'Intento de denunciar un mensaje propio.', matchId: match.id, messageId: messages.json.data?.find((message: any) => message.senderId === reporterId)?.id ?? 'x' })).status >= 400, 'No se puede denunciar un mensaje propio')
  const chatReport = await reporter.call('POST', '/api/safety-reports', { reason: 'underage', description: '[PRUEBA AUTOMÁTICA] El mensaje sugiere que la persona podría ser menor de edad.', targetUserId: partnerId, matchId: match.id, messageId: testMessage?.id })
  check(chatReport.status === 201 && chatReport.json.data?.childSafety === true, 'Denuncia de chat (posible menor) guardada como urgente', chatReport.json)
  chatReportId = chatReport.json.data?.id ?? ''
  if (chatReportId) { created.push(chatReportId); urgentCreated += 1 }
}

if (partnerId) {
  const legacy = await reporter.call('POST', '/api/reports', { targetUserId: partnerId, reason: 'fake_profile', detail: '[PRUEBA AUTOMÁTICA] Ruta antigua de versiones anteriores de la app.' })
  check(legacy.status === 201, 'La ruta antigua /api/reports guarda en la nueva tabla', legacy.json)
  if (legacy.json.data?.id) created.push(legacy.json.data.id)
}

const mine = await reporter.call('GET', '/api/safety-reports')
check(created.every((id) => mine.json.data?.some((report: any) => report.id === id)), `"Mis denuncias" muestra las ${created.length} denuncias enviadas`)

console.log('\n4. Revisión administrativa')
const active = await admin.call('GET', '/api/admin/safety-reports?status=active')
check(created.every((id) => active.json.data?.some((report: any) => report.id === id)), 'El panel lista todas las denuncias nuevas')
const urgent = await admin.call('GET', '/api/admin/safety-reports?status=active&priority=urgent')
check(urgent.json.data?.length > 0 && urgent.json.data.every((report: any) => report.isChildSafety), 'Filtro Urgentes solo muestra seguridad infantil')
check(active.json.data?.[0]?.isChildSafety === true, 'Las denuncias de seguridad infantil aparecen primero')
const overview = await admin.call('GET', '/api/admin/overview')
check(overview.json.data?.openReports >= created.length && overview.json.data?.urgentReports >= urgentCreated, 'Resumen del admin cuenta denuncias activas y urgentes', overview.json.data)

if (chatReportId) {
  const detail = await admin.call('GET', `/api/admin/safety-reports/${chatReportId}`)
  check(detail.json.data?.reportedMessage?.body?.includes('[PRUEBA AUTOMÁTICA]') && detail.json.data?.messageStillExists === true, 'El detalle muestra el mensaje denunciado como evidencia', detail.json.data)
  check(detail.json.data?.targetAccount?.id === partnerId && Array.isArray(detail.json.data?.events), 'El detalle incluye la cuenta denunciada y el historial')
  const partnerOriginalStatus = detail.json.data?.targetAccount?.status as string | undefined
  const review = await admin.call('POST', `/api/admin/safety-reports/${chatReportId}/status`, { status: 'in_review', note: 'Revisando evidencia del chat.' })
  check(review.json.data?.status === 'in_review', 'Marcar "En revisión"')
  const removed = await admin.call('POST', `/api/admin/safety-reports/${chatReportId}/actions`, { action: 'remove_message', note: 'Prueba automática' })
  check(removed.json.data?.messageStillExists === false && removed.json.data?.reportedMessage, 'Eliminar el mensaje del chat conserva la copia en la denuncia', removed.json)
  const suspended = await admin.call('POST', `/api/admin/safety-reports/${chatReportId}/actions`, { action: 'suspend_target' })
  check(suspended.json.data?.targetAccount?.status === 'suspended', 'Suspender la cuenta denunciada')
  const reactivated = await admin.call('POST', `/api/admin/safety-reports/${chatReportId}/actions`, { action: 'reactivate_target', note: 'Cuenta QA: se reactiva tras la prueba.' })
  check(reactivated.json.data?.targetAccount?.status === 'active', 'Reactivar la cuenta denunciada')
  if (partnerOriginalStatus === 'suspended') await admin.call('PATCH', `/api/admin/users/${partnerId}`, { status: 'suspended' })
  check((await admin.call('POST', `/api/admin/safety-reports/${chatReportId}/status`, { status: 'resolved', note: '' })).status === 400, 'Resolver exige una nota de resolución')
  const userDetail = await admin.call('GET', `/api/admin/users/${partnerId}`)
  check(userDetail.json.data?.reports?.some((report: any) => report.id === chatReportId), 'La ficha del usuario muestra la denuncia recibida')
}

console.log('\n5. Cierre de las denuncias de prueba')
for (const id of created) {
  const closed = await admin.call('POST', `/api/admin/safety-reports/${id}/status`, { status: id === chatReportId ? 'resolved' : 'dismissed', note: 'Prueba funcional automática: no es un caso real.' })
  check(closed.json.data?.status === (id === chatReportId ? 'resolved' : 'dismissed'), `Denuncia ${closed.json.data?.reference ?? id} cerrada`)
}
const afterClose = await reporter.call('GET', '/api/safety-reports')
check(created.every((id) => ['resolved', 'dismissed'].includes(afterClose.json.data?.find((report: any) => report.id === id)?.status)), 'El usuario ve el estado final en "Mis denuncias"')

if (reporterOriginalStatus === 'suspended') {
  const restored = await admin.call('PATCH', `/api/admin/users/${reporterId}`, { status: 'suspended' })
  check(restored.json.data?.status === 'suspended', 'Estado original de la cuenta QA restaurado')
}

console.log(`\nResultado: ${passes} correctas, ${failures} fallidas.`)
if (failures) process.exitCode = 1
