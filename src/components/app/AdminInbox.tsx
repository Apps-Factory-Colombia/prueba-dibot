import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCheck, MessageCircle, Search, Send, UserRound, X } from 'lucide-react'
import { ApiError, apiRequest, photoFor, type BackendUser } from '../../lib/api'

type AdminInboxUser = BackendUser & { isTestAccount?: boolean; unreadCount?: number; lastActivityAt?: string | null; supportCount?: number; matchCount?: number }
type AdminMessage = { id: string; body: string; createdAt: string; senderRole?: 'admin' | 'user'; senderId?: string; matchId?: string }
type AdminActivity = {
  support: AdminMessage[]
  matches: Array<{ id: string; createdAt: string | null; user: BackendUser; messages: AdminMessage[] }>
  unreadCount: number
  lastActivityAt: string | null
}
type InboxFilter = 'all' | 'messages' | 'unread' | 'qa'

function time(value?: string | null) {
  if (!value) return ''
  return new Date(value).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
}

function AdminMessageList({ messages, selectedUserId, support = false }: { messages: AdminMessage[]; selectedUserId: string; support?: boolean }) {
  if (!messages.length) return <p className="chat-empty">{support ? 'Puedes iniciar la conversación con este usuario.' : 'No hay mensajes en este hilo.'}</p>
  return <div className="admin-thread-messages">{messages.map((message) => <div className={support ? (message.senderRole === 'admin' ? 'message message--me' : 'message') : message.senderId === selectedUserId ? 'message' : 'message message--me'} key={message.id}>{message.body}<small>{time(message.createdAt)}</small></div>)}</div>
}

export function AdminInbox({ onOpenQa }: { onOpenQa: (user: AdminInboxUser) => void }) {
  const [users, setUsers] = useState<AdminInboxUser[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [selected, setSelected] = useState<AdminInboxUser | null>(null)
  const [activity, setActivity] = useState<AdminActivity | null>(null)
  const [selectedThread, setSelectedThread] = useState('support')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const response = await apiRequest<{ data: AdminInboxUser[]; total: number }>(`/api/admin/inbox?filter=${filter}&q=${encodeURIComponent(query)}`)
      setUsers(response.data)
      setError('')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar la bandeja.')
    } finally { setLoading(false) }
  }, [filter, query])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const timer = window.setInterval(() => { void load() }, 20_000)
    return () => window.clearInterval(timer)
  }, [load])

  const open = async (user: AdminInboxUser) => {
    setSelected(user); setActivity(null); setSelectedThread('support'); setDraft(''); setError('')
    try {
      const response = await apiRequest<{ data: { activity: AdminActivity } }>(`/api/admin/users/${user.id}/activity`)
      setActivity(response.data.activity)
      await apiRequest(`/api/admin/users/${user.id}/read`, { method: 'POST' })
      setUsers((current) => current.map((item) => item.id === user.id ? { ...item, unreadCount: 0 } : item))
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo abrir la conversación.') }
  }

  const toggleStatus = async () => {
    if (!selected || statusBusy) return
    const nextStatus = selected.status === 'suspended' ? 'active' : 'suspended'
    if (nextStatus === 'suspended' && !window.confirm(`¿Suspender la cuenta de ${selected.name}?`)) return
    setStatusBusy(true); setError('')
    try {
      await apiRequest(`/api/admin/users/${selected.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) })
      setSelected((current) => current ? { ...current, status: nextStatus } : current)
      setUsers((current) => current.map((item) => item.id === selected.id ? { ...item, status: nextStatus } : item))
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo actualizar el estado de la cuenta.') }
    finally { setStatusBusy(false) }
  }

  const send = async () => {
    if (!selected || !draft.trim() || sending) return
    const activeMatch = activity?.matches.find((match) => `match:${match.id}` === selectedThread) ?? null
    const canWrite = selectedThread === 'support' || Boolean(selected.isTestAccount && activeMatch)
    if (!canWrite) return
    setSending(true); setError('')
    try {
      const path = selectedThread === 'support'
        ? `/api/admin/users/${selected.id}/messages`
        : `/api/admin/users/${selected.id}/matches/${activeMatch?.id}/messages`
      const response = await apiRequest<{ data: AdminMessage }>(path, { method: 'POST', body: JSON.stringify({ body: draft.trim() }) })
      setActivity((current) => {
        if (!current) return current
        if (selectedThread === 'support') return { ...current, support: [...current.support, response.data] }
        return { ...current, matches: current.matches.map((match) => match.id === activeMatch?.id ? { ...match, messages: [...match.messages, response.data] } : match) }
      })
      setDraft('')
      void load()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el mensaje.') }
    finally { setSending(false) }
  }

  const unreadTotal = useMemo(() => users.reduce((sum, user) => sum + (user.unreadCount ?? 0), 0), [users])
  const activeMatch = activity?.matches.find((match) => `match:${match.id}` === selectedThread) ?? null
  const canWriteSelectedThread = selectedThread === 'support' || Boolean(selected?.isTestAccount && activeMatch)

  if (selected) return <section className="admin-panel admin-inbox-panel admin-inbox-panel--detail">
    <header className="admin-inbox-detail-head">
      <button type="button" className="icon-button" onClick={() => { setSelected(null); setActivity(null) }} aria-label="Volver a la bandeja"><ArrowLeft size={18} /></button>
      <div className="admin-inbox-detail-identity"><div className="admin-inbox-avatar">{selected.photos?.[0]?.url ? <img src={photoFor(selected)} alt="" /> : <UserRound size={20} />}</div><div><span className="eyebrow">Panel del administrador</span><h2>{selected.name}</h2><small>{selected.email} · {selected.city}</small></div></div>
      <div className="admin-inbox-detail-actions"><button type="button" className="outline-button" onClick={() => void toggleStatus()} disabled={statusBusy}>{statusBusy ? 'Guardando…' : selected.status === 'suspended' ? 'Activar cuenta' : 'Suspender'}</button>{selected.isTestAccount && <button type="button" className="outline-button admin-qa-view-button" onClick={() => onOpenQa(selected)}>Ver cuenta QA <ArrowRight size={14} /></button>}</div>
    </header>
    {error && <p className="form-error">{error}</p>}
    {!activity ? <div className="loading-card">Cargando mensajes…</div> : <>
      <div className="admin-inbox-note"><CheckCheck size={15} /> Selecciona un hilo para abrir solo esa conversación.</div>
      <div className="admin-thread-picker" role="tablist" aria-label="Conversaciones del usuario">
        <button type="button" role="tab" aria-selected={selectedThread === 'support'} className={selectedThread === 'support' ? 'admin-thread-picker__item is-active' : 'admin-thread-picker__item'} onClick={() => setSelectedThread('support')}><MessageCircle size={15} /><span>Soporte</span><small>{activity.support.length}</small></button>
        {activity.matches.map((match) => <button type="button" role="tab" aria-selected={selectedThread === `match:${match.id}`} className={selectedThread === `match:${match.id}` ? 'admin-thread-picker__item is-active' : 'admin-thread-picker__item'} key={match.id} onClick={() => setSelectedThread(`match:${match.id}`)}><MessageCircle size={15} /><span>{match.user.name}</span><small>{match.messages.length}</small></button>)}
      </div>
      <article className={selectedThread === 'support' ? 'admin-inbox-thread admin-inbox-thread--support' : 'admin-inbox-thread'}>
        <div className="admin-thread-label"><MessageCircle size={15} /><b>{selectedThread === 'support' ? 'Soporte directo' : `Chat de match con ${activeMatch?.user.name ?? 'usuario'}`}</b><small>{selectedThread === 'support' ? `${activity.support.length} mensajes` : `${activeMatch?.messages.length ?? 0} mensajes`}</small></div>
        <AdminMessageList messages={selectedThread === 'support' ? activity.support : activeMatch?.messages ?? []} selectedUserId={selected.id} support={selectedThread === 'support'} />
      </article>
      <form className="composer admin-inbox-composer" onSubmit={(event) => { event.preventDefault(); void send() }}><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={selectedThread === 'support' ? 'Escribe al usuario…' : selected?.isTestAccount ? 'Escribe como esta cuenta QA…' : 'Los chats de match son de solo lectura'} aria-label={selectedThread === 'support' ? 'Mensaje de soporte' : 'Mensaje de cuenta QA'} disabled={!canWriteSelectedThread} /><button className="send-button" type="submit" disabled={!canWriteSelectedThread || !draft.trim() || sending} aria-label="Enviar mensaje">{sending ? <span className="send-spinner" /> : <Send size={17} />}</button></form>
    </>}
  </section>

  return <section className="admin-panel admin-inbox-panel"><div className="admin-panel-heading"><div><span className="eyebrow"><MessageCircle size={13} /> Bandeja administrativa</span><h2>Mensajes</h2></div><span className="admin-count">{unreadTotal}</span></div><p className="admin-inbox-intro">Selecciona un usuario para abrir un solo hilo. Usa Con mensajes para revisar actividad entrante.</p><label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar nombre, correo o ciudad" /></label><div className="admin-inbox-filters" role="group" aria-label="Filtros de mensajes">{([['all', 'Todos'], ['messages', 'Con mensajes'], ['unread', 'No leídos'], ['qa', 'QA']] as const).map(([value, label]) => <button type="button" key={value} className={filter === value ? 'admin-inbox-filter is-active' : 'admin-inbox-filter'} onClick={() => setFilter(value)}>{label}{value === 'unread' && unreadTotal > 0 ? <b>{unreadTotal}</b> : null}</button>)}</div>{error && <p className="form-error">{error}</p>}{loading ? <div className="loading-card">Cargando bandeja…</div> : <div className="admin-inbox-list">{users.length ? users.map((user) => <button type="button" className="admin-inbox-row" key={user.id} onClick={() => void open(user)}><div className="admin-inbox-avatar">{user.photos?.[0]?.url ? <img src={photoFor(user)} alt="" /> : <UserRound size={20} />}</div><span className="admin-inbox-row-copy"><b>{user.name}</b><small>{user.email}</small><small>{user.isTestAccount ? 'Cuenta QA' : 'Cuenta real'} · {user.lastActivityAt ? `Actividad ${time(user.lastActivityAt)}` : 'Sin mensajes'}</small></span>{(user.unreadCount ?? 0) > 0 && <span className="admin-unread-badge">{user.unreadCount}</span>}<ArrowRight size={16} /></button>) : <div className="admin-inbox-empty"><MessageCircle size={22} /><b>No hay usuarios con este filtro</b><span>Prueba con Todos o limpia la búsqueda.</span><button type="button" className="outline-button" onClick={() => { setQuery(''); setFilter('all') }}><X size={14} /> Limpiar</button></div>}</div>}</section>
}

export function AdminQaViewer({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [user, setUser] = useState<BackendUser | null>(null)
  const [activity, setActivity] = useState<AdminActivity | null>(null)
  const [selectedThread, setSelectedThread] = useState('support')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { apiRequest<{ data: { user: BackendUser; activity: AdminActivity } }>(`/api/admin/users/${userId}/activity`).then((response) => { setUser(response.data.user); setActivity(response.data.activity) }).catch((caught) => setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar la cuenta QA.')) }, [userId])
  const activeMatch = activity?.matches.find((match) => `match:${match.id}` === selectedThread) ?? null
  const send = async () => {
    if (!draft.trim() || sending) return
    setSending(true)
    setError('')
    try {
      const path = selectedThread === 'support'
        ? `/api/admin/users/${userId}/messages`
        : `/api/admin/users/${userId}/matches/${activeMatch?.id}/messages`
      const response = await apiRequest<{ data: AdminMessage }>(path, { method: 'POST', body: JSON.stringify({ body: draft.trim() }) })
      setActivity((current) => {
        if (!current) return current
        if (selectedThread === 'support') return { ...current, support: [...current.support, response.data] }
        return { ...current, matches: current.matches.map((match) => match.id === activeMatch?.id ? { ...match, messages: [...match.messages, response.data] } : match) }
      })
      setDraft('')
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el mensaje.') }
    finally { setSending(false) }
  }
  const canWrite = selectedThread === 'support' || Boolean(activeMatch)
  return <section className="admin-panel admin-qa-viewer"><header className="admin-inbox-detail-head"><button type="button" className="icon-button" onClick={onBack} aria-label="Volver"><ArrowLeft size={18} /></button><div><span className="eyebrow">Vista separada de QA</span><h2>{user?.name ?? 'Cuenta de prueba'}</h2><small>Mensajes enviados como esta cuenta de prueba</small></div></header>{error && <p className="form-error">{error}</p>}{!activity ? <div className="loading-card">Cargando cuenta QA…</div> : <><div className="admin-qa-viewer-card"><div className="admin-inbox-avatar">{user?.photos?.[0]?.url ? <img src={photoFor(user)} alt="" /> : <UserRound size={20} />}</div><div><b>{user?.name}</b><small>{user?.email}</small><small>{user?.city} · {user?.status === 'suspended' ? 'Suspendida' : 'Activa'}</small></div></div><div className="admin-thread-picker" role="tablist" aria-label="Hilos de la cuenta QA"><button type="button" role="tab" aria-selected={selectedThread === 'support'} className={selectedThread === 'support' ? 'admin-thread-picker__item is-active' : 'admin-thread-picker__item'} onClick={() => { setSelectedThread('support'); setDraft('') }}><MessageCircle size={15} /><span>Soporte</span><small>{activity.support.length}</small></button>{activity.matches.map((match) => <button type="button" role="tab" aria-selected={selectedThread === `match:${match.id}`} className={selectedThread === `match:${match.id}` ? 'admin-thread-picker__item is-active' : 'admin-thread-picker__item'} key={match.id} onClick={() => { setSelectedThread(`match:${match.id}`); setDraft('') }}><MessageCircle size={15} /><span>{match.user.name}</span><small>{match.messages.length}</small></button>)}</div><section className="admin-qa-message-thread"><h3>{selectedThread === 'support' ? 'Soporte' : `Match con ${activeMatch?.user.name ?? 'usuario'}`}</h3><AdminMessageList messages={selectedThread === 'support' ? activity.support : activeMatch?.messages ?? []} selectedUserId={userId} support={selectedThread === 'support'} /></section><form className="composer admin-inbox-composer" onSubmit={(event) => { event.preventDefault(); void send() }}><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={selectedThread === 'support' ? 'Escribe al usuario…' : 'Escribe como esta cuenta QA…'} aria-label="Mensaje de cuenta QA" disabled={!canWrite} /><button className="send-button" type="submit" disabled={!canWrite || !draft.trim() || sending} aria-label="Enviar mensaje">{sending ? <span className="send-spinner" /> : <Send size={17} />}</button></form></>}</section>
}
