import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowLeft, Check, ChevronRight, ExternalLink, Flag, Send, ShieldCheck, Trash2, UserRound, X } from 'lucide-react'
import { ApiError, apiRequest } from '../../lib/api'
import { childSafetyStandardsPath, safetyReasonOptions } from './safety-reasons'

type ReportResult = { id: string; reference: string; status: string; statusLabel: string; childSafety: boolean; blocked: boolean; notification: string; createdAt: string }
type OwnReport = { id: string; reference: string; reason: string; reasonLabel: string; context: string; targetName: string | null; status: string; statusLabel: string; createdAt: string | null; resolvedAt: string | null }
export type ReportableMessage = { id: string; body: string; createdAt: string }

function shortDate(value: string | null | undefined) {
  if (!value) return ''
  return new Date(value).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function errorMessage(caught: unknown, fallback: string) {
  return caught instanceof ApiError ? caught.message : fallback
}

/** Confirmación que se muestra cuando la denuncia quedó guardada en el servidor. */
function ReportConfirmation({ result, targetName, onDone }: { result: ReportResult; targetName?: string; onDone: () => void }) {
  return <div className="safety-confirmation" role="status" aria-live="polite">
    <span className="safety-confirmation__icon"><Check size={26} /></span>
    <h3>Denuncia enviada</h3>
    <p>Recibimos tu denuncia con la referencia <b>{result.reference}</b>. Nuestro equipo la revisará y puedes consultar su estado en <b>Perfil → Mis denuncias</b>.</p>
    {result.childSafety && <p className="safety-confirmation__urgent">Marcamos esta denuncia como <b>urgente de seguridad infantil</b> y avisamos al responsable de seguridad. Si un menor está en peligro inmediato, llama al <b>911</b>.</p>}
    {result.blocked && targetName && <p>También bloqueaste a {targetName}: ya no podrán verse ni conversar.</p>}
    <button type="button" className="button button--primary button--wide" onClick={onDone}>Listo</button>
  </div>
}

/**
 * Formulario de denuncia. Sin `target` funciona como "Reportar un problema" general;
 * con `target` denuncia un perfil y, con `matchId`, una conversación o un mensaje.
 */
export function SafetyReportForm({ target, matchId, messageOptions, allowBlock = false, onDone, onBlockedDone }: {
  target?: { id: string; name: string }
  matchId?: string
  messageOptions?: ReportableMessage[]
  allowBlock?: boolean
  onDone: () => void
  onBlockedDone?: () => void
}) {
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [messageId, setMessageId] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ReportResult | null>(null)
  const options = safetyReasonOptions.filter((option) => !target || !option.generalOnly)
  const selected = options.find((option) => option.value === reason)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reason) return setError('Elige el motivo de la denuncia.')
    if (description.trim().length < 10) return setError('Describe lo ocurrido con al menos 10 caracteres.')
    setBusy(true)
    setError('')
    try {
      const response = await apiRequest<{ data: ReportResult }>('/api/safety-reports', {
        method: 'POST',
        body: JSON.stringify({ reason, description: description.trim(), targetUserId: target?.id, matchId, messageId: messageId || undefined, alsoBlock: allowBlock && alsoBlock }),
      })
      setResult(response.data)
    } catch (caught) { setError(errorMessage(caught, 'No se pudo enviar la denuncia. Revisa tu conexión e inténtalo de nuevo.')) }
    finally { setBusy(false) }
  }

  if (result) return <ReportConfirmation result={result} targetName={target?.name} onDone={() => (result.blocked && onBlockedDone ? onBlockedDone() : onDone())} />

  return <form className="form-stack safety-form" onSubmit={(event) => void submit(event)}>
    <label className="field-label">Motivo
      <select className="text-input" value={reason} onChange={(event) => { setReason(event.target.value); setError('') }} disabled={busy}>
        <option value="">Elige un motivo</option>
        {options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
    {selected?.childSafety && <p className="safety-callout"><AlertTriangle size={16} /> <span>Las denuncias de seguridad infantil se atienden con prioridad. No adjuntes, descargues ni reenvíes imágenes de menores: describe lo ocurrido y nosotros conservaremos la evidencia del sistema.</span></p>}
    {messageOptions && messageOptions.length > 0 && <label className="field-label">Mensaje concreto <small className="optional">Opcional</small>
      <select className="text-input" value={messageId} onChange={(event) => setMessageId(event.target.value)} disabled={busy}>
        <option value="">Toda la conversación</option>
        {messageOptions.map((message) => <option value={message.id} key={message.id}>{shortDate(message.createdAt)} · {message.body.length > 60 ? `${message.body.slice(0, 60)}…` : message.body}</option>)}
      </select>
    </label>}
    <label className="field-label">Descripción
      <textarea className="text-input text-area" value={description} maxLength={2000} disabled={busy} onChange={(event) => { setDescription(event.target.value); setError('') }} placeholder={target ? `Cuéntanos qué pasó con ${target.name}.` : 'Cuéntanos qué pasó, dónde lo viste y, si aplica, el nombre del perfil.'} />
      <small className="safety-counter">{description.trim().length}/2000</small>
    </label>
    {allowBlock && target && <label className="consent-check"><input type="checkbox" checked={alsoBlock} disabled={busy} onChange={(event) => setAlsoBlock(event.target.checked)} /><span>Bloquear también a {target.name}</span></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button--primary button--wide" type="submit" disabled={busy}>{busy ? 'Enviando denuncia…' : <>Enviar denuncia <Send size={16} /></>}</button>
    <p className="safety-footnote">Si alguien está en peligro inmediato, llama al 911. <a href={childSafetyStandardsPath}>Estándares de seguridad infantil</a></p>
  </form>
}

function OwnReports() {
  const [reports, setReports] = useState<OwnReport[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: OwnReport[] }>('/api/safety-reports')
      .then((response) => { if (!cancelled) setReports(response.data) })
      .catch((caught) => { if (!cancelled) setError(errorMessage(caught, 'No se pudieron cargar tus denuncias.')) })
    return () => { cancelled = true }
  }, [])
  if (error) return <p className="form-error">{error}</p>
  if (!reports) return <p className="chat-empty">Cargando tus denuncias…</p>
  if (!reports.length) return <p className="chat-empty">Todavía no has enviado denuncias.</p>
  return <div className="safety-own-list">{reports.map((report) => <div className="safety-own-row" key={report.id}>
    <span><b>{report.reasonLabel}</b><small>{report.reference} · {shortDate(report.createdAt)}{report.targetName ? ` · ${report.targetName}` : ''}</small></span>
    <span className={`admin-tag admin-tag--${report.status}`}>{report.statusLabel}</span>
  </div>)}</div>
}

/** Hoja "Reportar un problema" que se abre desde Perfil. */
export function ReportProblemSheet({ initialView = 'new', onClose }: { initialView?: 'new' | 'mine'; onClose: () => void }) {
  const [view, setView] = useState<'new' | 'mine'>(initialView)
  return createPortal(<div className="overlay"><section className="safety-modal safety-sheet" role="dialog" aria-modal="true" aria-labelledby="report-problem-title">
    <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={19} /></button>
    <span className="eyebrow"><Flag size={13} /> Seguridad</span>
    <h2 id="report-problem-title">Reportar un problema</h2>
    <p>Denuncia contenido o conductas que incumplan nuestras normas, incluida la explotación y el abuso sexual infantil. Revisamos cada denuncia.</p>
    <div className="admin-scope safety-scope" role="tablist" aria-label="Denuncias">
      <button type="button" role="tab" aria-selected={view === 'new'} className={view === 'new' ? 'is-active' : ''} onClick={() => setView('new')}>Nueva denuncia</button>
      <button type="button" role="tab" aria-selected={view === 'mine'} className={view === 'mine' ? 'is-active' : ''} onClick={() => setView('mine')}>Mis denuncias</button>
    </div>
    {view === 'new' ? <SafetyReportForm onDone={onClose} /> : <OwnReports />}
  </section></div>, document.body)
}

/** Sección de Perfil con el acceso a denuncias y a los estándares de seguridad infantil. */
export function SafetySettingsCard() {
  const [open, setOpen] = useState<'new' | 'mine' | null>(null)
  return <div className="profile-preferences safety-settings">
    <h2>Seguridad y ayuda</h2>
    <button type="button" className="safety-settings__row" onClick={() => setOpen('new')}><span className="safety-settings__icon"><Flag size={17} /></span><span><b>Reportar un problema</b><small>Denuncia perfiles, mensajes o contenido, incluido el abuso infantil</small></span><ChevronRight size={18} /></button>
    <button type="button" className="safety-settings__row" onClick={() => setOpen('mine')}><span className="safety-settings__icon"><ShieldCheck size={17} /></span><span><b>Mis denuncias</b><small>Consulta el estado de lo que reportaste</small></span><ChevronRight size={18} /></button>
    <a className="safety-settings__row" href={childSafetyStandardsPath}><span className="safety-settings__icon"><AlertTriangle size={17} /></span><span><b>Estándares de seguridad infantil</b><small>Nuestra política contra la explotación y el abuso sexual infantil</small></span><ExternalLink size={16} /></a>
    {open && <ReportProblemSheet initialView={open} onClose={() => setOpen(null)} />}
  </div>
}

/* ----------------------------- Panel administrativo ----------------------------- */

type AdminSafetySummary = { id: string; reference: string; reason: string; reasonLabel: string; description: string | null; context: string; status: string; statusLabel: string; priority: string; isChildSafety: boolean; isTest: boolean; notificationStatus: string | null; hasMessage: boolean; target: { id: string; name: string; age: number; city: string } | null; reporter: string | null; createdAt: string | null; updatedAt: string | null; resolvedAt: string | null }
type AdminSafetyCounts = { open: number; in_review: number; resolved: number; dismissed: number; urgentActive: number; active: number }
type AdminSafetyDetail = AdminSafetySummary & {
  resolution: string | null
  actionTaken: string[]
  notifiedAt: string | null
  reviewedAt: string | null
  reportedMessage: { id: string; body: string; kind: string; createdAt: string | null } | null
  messageStillExists: boolean
  conversation: Array<{ id: string; body: string; kind: string; fromTarget: boolean; createdAt: string | null; reported: boolean }>
  reporterAccount: { id: string; name: string; email: string; status: string } | null
  targetAccount: { id: string; name: string; age: number; city: string; email: string; role: string; status: string; isTestAccount: boolean; photos: Array<{ id: string; url: string; moderationStatus: string }>; openReports: number } | null
  events: Array<{ id: string; actor: string; action: string; note: string | null; createdAt: string | null }>
}

const filterOptions = [
  ['active', 'Activas'],
  ['urgent', 'Urgentes'],
  ['resolved', 'Resueltas'],
  ['dismissed', 'Cerradas'],
  ['all', 'Todas'],
] as const
type AdminFilter = typeof filterOptions[number][0]

const contextLabels: Record<string, string> = { general: 'Reportar un problema', profile: 'Perfil', chat: 'Chat' }
const notificationLabels: Record<string, string> = { sent: 'Aviso enviado al responsable', failed: 'El aviso falló', not_configured: 'Correo de avisos sin configurar', pending: 'Aviso pendiente', not_required: 'No requiere aviso' }
const eventLabels: Record<string, string> = {
  created: 'Denuncia recibida', blocked_target: 'Bloqueo del denunciante', notification_sent: 'Aviso al responsable', notification_failed: 'Aviso no enviado',
  status_open: 'Reabierta', status_in_review: 'En revisión', status_resolved: 'Resuelta', status_dismissed: 'Cerrada sin infracción',
  suspend_target: 'Cuenta suspendida', reactivate_target: 'Cuenta reactivada', remove_message: 'Mensaje eliminado', remove_target_photos: 'Fotos eliminadas', block_for_reporter: 'Contacto bloqueado',
}
const actorLabels: Record<string, string> = { user: 'Usuario', admin: 'Administrador', system: 'Sistema' }

function AdminSafetyDetailView({ reportId, onBack, onChanged, onOpenUser }: { reportId: string; onBack: () => void; onChanged: () => void; onOpenUser: (userId: string) => void }) {
  const [detail, setDetail] = useState<AdminSafetyDetail | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showConversation, setShowConversation] = useState(false)

  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: AdminSafetyDetail }>(`/api/admin/safety-reports/${reportId}`)
      .then((response) => { if (!cancelled) setDetail(response.data) })
      .catch((caught) => { if (!cancelled) setError(errorMessage(caught, 'No se pudo cargar la denuncia.')) })
    return () => { cancelled = true }
  }, [reportId])

  const run = async (key: string, path: string, body: Record<string, unknown>, success: string, confirmation?: string) => {
    if (confirmation && !window.confirm(confirmation)) return
    setBusy(key)
    setError('')
    setNotice('')
    try {
      const response = await apiRequest<{ data: AdminSafetyDetail }>(path, { method: 'POST', body: JSON.stringify(body) })
      setDetail(response.data)
      setNotice(success)
      if (key.startsWith('status')) setNote('')
      onChanged()
    } catch (caught) { setError(errorMessage(caught, 'No se pudo completar la acción.')) }
    finally { setBusy('') }
  }

  if (!detail) return <section className="admin-panel safety-admin-detail"><button type="button" className="text-button safety-back" onClick={onBack}><ArrowLeft size={16} /> Volver</button>{error ? <p className="form-error">{error}</p> : <p className="chat-empty">Cargando denuncia…</p>}</section>

  const target = detail.targetAccount
  const closed = detail.status === 'resolved' || detail.status === 'dismissed'
  const action = (name: string, success: string, confirmation?: string) => run(name, `/api/admin/safety-reports/${detail.id}/actions`, { action: name, note: note.trim() || undefined }, success, confirmation)
  const setStatus = (status: string, success: string) => run(`status-${status}`, `/api/admin/safety-reports/${detail.id}/status`, { status, note: note.trim() }, success)

  return <section className="admin-panel safety-admin-detail">
    <button type="button" className="text-button safety-back" onClick={onBack}><ArrowLeft size={16} /> Volver a denuncias</button>
    <div className={detail.isChildSafety ? 'safety-admin-hero is-urgent' : 'safety-admin-hero'}>
      <span className="eyebrow">{detail.reference} · {contextLabels[detail.context] ?? detail.context}</span>
      <h2>{detail.reasonLabel}</h2>
      <div className="safety-tags">
        {detail.isChildSafety && <span className="admin-tag admin-tag--open">Urgente · Seguridad infantil</span>}
        <span className={`admin-tag admin-tag--${detail.status}`}>{detail.statusLabel}</span>
        {detail.isTest && <span className="admin-tag">Prueba</span>}
      </div>
      <small>Recibida {shortDate(detail.createdAt)}{detail.resolvedAt ? ` · Cerrada ${shortDate(detail.resolvedAt)}` : ''}</small>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="success-note" role="status">{notice}</p>}
    {detail.isChildSafety && <div className="safety-admin-block"><h3>Aviso al responsable</h3><p>{notificationLabels[detail.notificationStatus ?? ''] ?? detail.notificationStatus ?? 'Sin aviso'}{detail.notifiedAt ? ` · ${shortDate(detail.notifiedAt)}` : ''}</p><button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void run('notify', `/api/admin/safety-reports/${detail.id}/notify`, {}, 'Se intentó enviar de nuevo el aviso.')}>{busy === 'notify' ? 'Enviando…' : 'Reenviar aviso'}</button></div>}
    <div className="safety-admin-block"><h3>Descripción del denunciante</h3><p className="safety-pre">{detail.description || 'Sin descripción.'}</p></div>
    {target && <div className="safety-admin-block">
      <h3>Cuenta denunciada</h3>
      <div className="safety-account"><span><b>{target.name}, {target.age}</b><small>{target.email} · {target.city}</small><small>{target.status === 'suspended' ? 'Suspendida' : target.status === 'deleted' ? 'Cuenta eliminada' : 'Activa'} · {target.openReports} denuncias activas{target.isTestAccount ? ' · Prueba' : ''}</small></span>{target.status !== 'deleted' && <button type="button" className="outline-button" onClick={() => onOpenUser(target.id)}><UserRound size={14} /> Ficha</button>}</div>
      {target.photos.length > 0 && <div className="safety-photos">{target.photos.map((photo) => <img key={photo.id} src={photo.url} alt={`Foto de ${target.name}`} />)}</div>}
      {target.status !== 'deleted' && <div className="admin-actions safety-actions">
        {target.status === 'suspended'
          ? <button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void action('reactivate_target', 'Cuenta reactivada.', `¿Reactivar la cuenta de ${target.name}?`)}>{busy === 'reactivate_target' ? 'Reactivando…' : 'Reactivar cuenta'}</button>
          : <button type="button" className="outline-button admin-reject-button" disabled={busy !== ''} onClick={() => void action('suspend_target', 'Cuenta suspendida.', `¿Suspender la cuenta de ${target.name}? No podrá usar Sugar.`)}>{busy === 'suspend_target' ? 'Suspendiendo…' : 'Suspender cuenta'}</button>}
        {target.photos.length > 0 && <button type="button" className="outline-button admin-reject-button" disabled={busy !== ''} onClick={() => void action('remove_target_photos', 'Fotos eliminadas y cuenta suspendida.', `¿Eliminar las ${target.photos.length} fotos de ${target.name} y suspender la cuenta? Se borran también del almacenamiento.`)}><Trash2 size={14} /> {busy === 'remove_target_photos' ? 'Eliminando…' : 'Eliminar fotos'}</button>}
        {detail.reporterAccount && detail.reporterAccount.status !== 'deleted' && <button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void action('block_for_reporter', 'Contacto bloqueado entre ambas cuentas.')}>{busy === 'block_for_reporter' ? 'Bloqueando…' : 'Bloquear contacto'}</button>}
      </div>}
    </div>}
    {detail.reportedMessage && <div className="safety-admin-block">
      <h3>Mensaje denunciado</h3>
      <p className="safety-pre safety-quote">{detail.reportedMessage.body}</p>
      <small>{shortDate(detail.reportedMessage.createdAt)} · {detail.messageStillExists ? 'Sigue visible en el chat' : 'Ya no está en el chat (se conserva esta copia)'}</small>
      {detail.messageStillExists && <button type="button" className="outline-button admin-reject-button" disabled={busy !== ''} onClick={() => void action('remove_message', 'Mensaje eliminado del chat.', '¿Eliminar este mensaje del chat? La copia queda guardada en la denuncia.')}><Trash2 size={14} /> {busy === 'remove_message' ? 'Eliminando…' : 'Eliminar mensaje del chat'}</button>}
    </div>}
    {detail.conversation.length > 0 && <div className="safety-admin-block">
      <button type="button" className="text-button" onClick={() => setShowConversation((value) => !value)}>{showConversation ? 'Ocultar conversación' : `Ver conversación (${detail.conversation.length} mensajes recientes)`}</button>
      {showConversation && <div className="admin-thread-messages safety-conversation">{detail.conversation.map((message) => <div key={message.id} className={`${message.fromTarget ? 'message' : 'message message--me'}${message.reported ? ' is-reported' : ''}`}>{message.body}<small>{message.fromTarget ? 'Denunciado' : 'Denunciante'} · {shortDate(message.createdAt)}</small></div>)}</div>}
    </div>}
    {detail.reporterAccount && <div className="safety-admin-block"><h3>Denunciante</h3><div className="safety-account"><span><b>{detail.reporterAccount.name}</b><small>{detail.reporterAccount.email} · {detail.reporterAccount.status === 'deleted' ? 'Cuenta eliminada' : detail.reporterAccount.status === 'suspended' ? 'Suspendida' : 'Activa'}</small></span>{detail.reporterAccount.status !== 'deleted' && <button type="button" className="outline-button" onClick={() => onOpenUser(detail.reporterAccount!.id)}><UserRound size={14} /> Ficha</button>}</div></div>}
    <div className="safety-admin-block">
      <h3>Revisión y resolución</h3>
      {detail.resolution && <p className="safety-pre"><b>Resolución:</b> {detail.resolution}</p>}
      <label className="field-label">Nota de moderación<textarea className="text-input text-area" value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} placeholder="Qué revisaste y qué decidiste (obligatoria para resolver o cerrar)." /></label>
      <div className="admin-actions safety-actions">
        {detail.status === 'open' && <button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void setStatus('in_review', 'Denuncia marcada en revisión.')}>{busy === 'status-in_review' ? 'Guardando…' : 'Marcar en revisión'}</button>}
        {!closed && <button type="button" className="outline-button admin-approve-button" disabled={busy !== ''} onClick={() => void setStatus('resolved', 'Denuncia resuelta.')}><Check size={14} /> {busy === 'status-resolved' ? 'Guardando…' : 'Resolver'}</button>}
        {!closed && <button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void setStatus('dismissed', 'Denuncia cerrada sin infracción.')}>{busy === 'status-dismissed' ? 'Guardando…' : 'Cerrar sin infracción'}</button>}
        {closed && <button type="button" className="outline-button" disabled={busy !== ''} onClick={() => void setStatus('open', 'Denuncia reabierta.')}>{busy === 'status-open' ? 'Guardando…' : 'Reabrir'}</button>}
      </div>
    </div>
    <div className="safety-admin-block"><h3>Historial</h3><ol className="safety-timeline">{detail.events.map((event) => <li key={event.id}><b>{eventLabels[event.action] ?? event.action}</b><small>{actorLabels[event.actor] ?? event.actor} · {shortDate(event.createdAt)}</small>{event.note && <span>{event.note}</span>}</li>)}</ol></div>
  </section>
}

/** Sección "Denuncias" del panel administrativo. */
export function AdminSafetyReports({ onOpenUser, onCountsChanged }: { onOpenUser: (userId: string) => void; onCountsChanged?: () => void }) {
  const [filter, setFilter] = useState<AdminFilter>('active')
  const [reports, setReports] = useState<AdminSafetySummary[]>([])
  const [counts, setCounts] = useState<AdminSafetyCounts | null>(null)
  const [notificationsConfigured, setNotificationsConfigured] = useState(true)
  const [contactEmails, setContactEmails] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const load = useCallback(async (value: AdminFilter) => {
    setLoading(true)
    setError('')
    try {
      const query = value === 'urgent' ? 'status=active&priority=urgent' : `status=${value}`
      const response = await apiRequest<{ data: AdminSafetySummary[]; counts: AdminSafetyCounts; notificationsConfigured: boolean; contactEmails: string[] }>(`/api/admin/safety-reports?${query}`)
      setReports(response.data)
      setCounts(response.counts)
      setNotificationsConfigured(response.notificationsConfigured)
      setContactEmails(response.contactEmails)
    } catch (caught) { setError(errorMessage(caught, 'No se pudieron cargar las denuncias.')) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load(filter) }, [filter, load])

  if (selectedId) return <AdminSafetyDetailView reportId={selectedId} onBack={() => { setSelectedId(null); void load(filter) }} onChanged={() => onCountsChanged?.()} onOpenUser={onOpenUser} />

  const countFor = (value: AdminFilter) => !counts ? null : value === 'active' ? counts.active : value === 'urgent' ? counts.urgentActive : value === 'resolved' ? counts.resolved : value === 'dismissed' ? counts.dismissed : counts.open + counts.in_review + counts.resolved + counts.dismissed

  return <section className="admin-panel safety-admin-panel">
    <div className="admin-panel-heading"><div><span className="eyebrow"><Flag size={13} /> Seguridad</span><h2>Denuncias</h2></div><span className="admin-count">{counts?.active ?? 0}</span></div>
    {counts && counts.urgentActive > 0 && <p className="safety-callout safety-callout--urgent"><AlertTriangle size={16} /> <span>Hay {counts.urgentActive} {counts.urgentActive === 1 ? 'denuncia' : 'denuncias'} de seguridad infantil sin cerrar. Atiéndelas primero.</span></p>}
    {!notificationsConfigured && <p className="safety-callout"><AlertTriangle size={16} /> <span>Los avisos por correo al responsable ({contactEmails.join(', ')}) no están configurados en el servidor. Las denuncias se guardan y aparecen aquí.</span></p>}
    <div className="safety-filters" role="tablist" aria-label="Estado de las denuncias">{filterOptions.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? 'is-active' : ''} onClick={() => setFilter(value)}>{label}{countFor(value) !== null && <span>{countFor(value)}</span>}</button>)}</div>
    {error && <p className="form-error">{error}</p>}
    {loading ? <p className="chat-empty">Cargando denuncias…</p> : reports.length ? <div className="admin-list">{reports.map((report) => <button type="button" className={report.isChildSafety ? 'safety-admin-row is-urgent' : 'safety-admin-row'} key={report.id} onClick={() => setSelectedId(report.id)}>
      <span>
        <b>{report.reasonLabel}</b>
        <small>{report.reference} · {contextLabels[report.context] ?? report.context} · {shortDate(report.createdAt)}</small>
        <small>{report.target ? `Denunciado: ${report.target.name}, ${report.target.age}` : 'Sin cuenta denunciada'}{report.reporter ? ` · Por ${report.reporter}` : ''}{report.isTest ? ' · Prueba' : ''}</small>
        {report.description && <small className="safety-admin-row__excerpt">{report.description.length > 110 ? `${report.description.slice(0, 110)}…` : report.description}</small>}
      </span>
      <span className="safety-admin-row__side"><span className={`admin-tag admin-tag--${report.status}`}>{report.statusLabel}</span>{report.isChildSafety && <span className="admin-tag admin-tag--open">EASI</span>}<ChevronRight size={16} /></span>
    </button>)}</div> : <p className="chat-empty">No hay denuncias con este filtro.</p>}
  </section>
}
