import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, CheckCheck, ChevronRight, Crown, Gift, LifeBuoy, MessageCircle, Search, Send, SquarePen, UserRound, Users, X } from 'lucide-react'
import { ApiError, apiRequest } from '../../lib/api'

/**
 * Bandeja administrativa con dos buzones separados:
 * 1. Soporte técnico: mensajes directos de usuarios a "Soporte Sugar".
 * 2. Perfiles de prueba: el administrador actúa como cualquier cuenta QA, responde sus
 *    conversaciones y escribe a cualquier usuario real o de prueba.
 * El estado de navegación vive en memoria del módulo para que "Atrás" y el cambio de
 * pestaña regresen exactamente al mismo perfil, filtro y búsqueda.
 */

export type Person = { id: string; name: string; email: string; city: string; role: string; age: number; status: string; isTestAccount: boolean; qaPremium: boolean; photo: string | null }
export type MessagingSummary = { support: { unread: number; unreadConversations: number; unanswered: number }; qa: { unread: number; profilesWithUnread: number } }
export type MessagingIntent = { qaId?: string; target?: Person } | null

type SupportRow = { user: Person; lastMessage: { body: string; fromUser: boolean; createdAt: string | null }; total: number; unread: number; unanswered: boolean }
type SupportThread = { user: Person; messages: Array<{ id: string; body: string; fromAdmin: boolean; createdAt: string }> }
type QaProfile = Person & { unread: number; conversations: number; lastActivityAt: string | null }
type QaConversation = { matchId: string; status: string; direction: 'incoming' | 'outgoing' | null; other: Person; lastMessage: { body: string; mine: boolean; createdAt: string | null } | null; unread: number }
type QaThread = { matchId: string; status: string; direction: 'incoming' | 'outgoing' | null; other: Person | null; messages: Array<{ id: string; body: string; kind: string; mine: boolean; createdAt: string }>; canSend: boolean; reason: string | null; canGift?: boolean; giftReason?: string | null }
type GiftItem = { id: string; category: string; label: string; description: string }
type Contact = Person & { matchId: string | null }

type Box = 'support' | 'qa'
type SupportView = { kind: 'list' } | { kind: 'thread'; userId: string } | { kind: 'new' }
type QaView = { kind: 'list' } | { kind: 'profile'; qaId: string } | { kind: 'thread'; qaId: string; matchId: string } | { kind: 'compose'; qaId: string; target?: Person } | { kind: 'pick-sender'; target: Person }

const memory: {
  box: Box
  support: { view: SupportView; filter: 'unanswered' | 'unread' | 'all'; q: string }
  qa: { view: QaView; mode: 'qa' | 'real'; role: 'all' | 'man' | 'woman'; q: string; onlyUnread: boolean; contactScope: 'real' | 'test'; contactQ: string }
} = {
  box: 'support',
  support: { view: { kind: 'list' }, filter: 'unanswered', q: '' },
  qa: { view: { kind: 'list' }, mode: 'qa', role: 'all', q: '', onlyUnread: false, contactScope: 'real', contactQ: '' },
}

function errorText(caught: unknown, fallback: string) { return caught instanceof ApiError ? caught.message : fallback }

function when(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  const today = new Date()
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}

function Avatar({ person, size = 44 }: { person: Pick<Person, 'name' | 'photo'> | null; size?: number }) {
  return <span className="msg-avatar" style={{ width: size, height: size }}>{person?.photo ? <img src={person.photo} alt="" /> : person?.name ? person.name.charAt(0).toUpperCase() : <UserRound size={18} />}</span>
}

function useDebounced<T>(value: T, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), delay); return () => window.clearTimeout(timer) }, [value, delay])
  return debounced
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <label className="search-field msg-search"><Search size={16} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />{value && <button type="button" className="msg-search__clear" onClick={() => onChange('')} aria-label="Limpiar búsqueda"><X size={14} /></button>}</label>
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string; count?: number; tone?: 'alert' }>; onChange: (value: T) => void; label: string }) {
  return <div className="msg-chips" role="tablist" aria-label={label}>{options.map((option) => <button key={option.value} type="button" role="tab" aria-selected={value === option.value} className={value === option.value ? 'is-active' : ''} onClick={() => onChange(option.value)}>{option.label}{option.count !== undefined && <span className={option.tone === 'alert' && option.count > 0 ? 'is-alert' : ''}>{option.count}</span>}</button>)}</div>
}

function Header({ onBack, title, subtitle, avatar, actions }: { onBack: () => void; title: string; subtitle?: string; avatar?: ReactNode; actions?: ReactNode }) {
  return <header className="msg-head"><button type="button" className="icon-button" onClick={onBack} aria-label="Atrás"><ArrowLeft size={18} /></button>{avatar}<div className="msg-head__copy"><b>{title}</b>{subtitle && <small>{subtitle}</small>}</div>{actions && <div className="msg-head__actions">{actions}</div>}</header>
}

function Composer({ placeholder, disabled, onSend }: { placeholder: string; disabled?: boolean; onSend: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const submit = async () => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    try { await onSend(text); setDraft('') } finally { setSending(false) }
  }
  return <form className="composer msg-composer" onSubmit={(event) => { event.preventDefault(); void submit() }}><input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={placeholder} aria-label={placeholder} disabled={disabled || sending} maxLength={1000} /><button className="send-button" type="submit" disabled={disabled || sending || !draft.trim()} aria-label="Enviar">{sending ? <span className="send-spinner" /> : <Send size={17} />}</button></form>
}

function Bubbles({ items, emptyText }: { items: Array<{ id: string; body: string; mine: boolean; createdAt: string; note?: string }>; emptyText: string }) {
  const endRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [items.length])
  return <div className="msg-thread">{items.length ? items.map((item) => <div key={item.id} className={item.mine ? 'message message--me' : 'message'}>{item.body}<small>{item.note ? `${item.note} · ` : ''}{when(item.createdAt)}</small></div>) : <p className="chat-empty">{emptyText}</p>}<div ref={endRef} /></div>
}

/* --------------------------------- Soporte técnico --------------------------------- */

function SupportBox({ summary, onChanged, onOpenUser }: { summary: MessagingSummary | null; onChanged: () => void; onOpenUser: (userId: string) => void }) {
  const [view, setViewState] = useState<SupportView>(memory.support.view)
  const [filter, setFilterState] = useState(memory.support.filter)
  const [q, setQState] = useState(memory.support.q)
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<SupportRow[] | null>(null)
  const [thread, setThread] = useState<SupportThread | null>(null)
  const [error, setError] = useState('')
  const setView = (next: SupportView) => { memory.support.view = next; setViewState(next) }
  const setFilter = (next: typeof filter) => { memory.support.filter = next; setFilterState(next) }
  const setQ = (next: string) => { memory.support.q = next; setQState(next) }

  const loadList = useCallback(async () => {
    try {
      const response = await apiRequest<{ data: SupportRow[] }>(`/api/admin/support/conversations?filter=${filter}&q=${encodeURIComponent(debouncedQ)}`)
      setRows(response.data); setError('')
    } catch (caught) { setError(errorText(caught, 'No se pudo cargar Soporte técnico.')) }
  }, [filter, debouncedQ])

  const loadThread = useCallback(async (userId: string) => {
    try {
      const response = await apiRequest<{ data: SupportThread }>(`/api/admin/support/conversations/${userId}`)
      setThread(response.data); setError(''); onChanged()
    } catch (caught) { setError(errorText(caught, 'No se pudo abrir la conversación.')) }
  }, [onChanged])

  useEffect(() => {
    if (view.kind !== 'list') return
    void loadList()
    const timer = window.setInterval(() => { void loadList() }, 20_000)
    return () => window.clearInterval(timer)
  }, [view.kind, loadList])

  useEffect(() => {
    if (view.kind !== 'thread') return
    void loadThread(view.userId)
    const timer = window.setInterval(() => { void loadThread(view.userId) }, 15_000)
    return () => window.clearInterval(timer)
  }, [view, loadThread])

  const markAll = async () => {
    try { await apiRequest('/api/admin/messaging/read-all', { method: 'POST', body: JSON.stringify({ scope: 'support' }) }); onChanged(); await loadList() }
    catch (caught) { setError(errorText(caught, 'No se pudo marcar como leído.')) }
  }

  if (view.kind === 'new') return <NewSupportConversation onBack={() => setView({ kind: 'list' })} onPick={(userId) => setView({ kind: 'thread', userId })} />

  if (view.kind === 'thread') {
    const current = thread?.user.id === view.userId ? thread : null
    return <section className="msg-pane msg-pane--thread">
    <Header onBack={() => { setView({ kind: 'list' }); onChanged() }} avatar={<Avatar person={current?.user ?? null} size={40} />} title={current?.user.name ?? 'Cargando…'} subtitle={current ? `${current.user.email} · ${current.user.isTestAccount ? 'Cuenta QA' : 'Cuenta real'}` : undefined} actions={current && <button type="button" className="outline-button msg-small-button" onClick={() => onOpenUser(current.user.id)}><UserRound size={14} /> Ficha</button>} />
    <div className="msg-context msg-context--support"><LifeBuoy size={15} /> Respondes como <b>Soporte Sugar</b>. El usuario recibe un aviso.</div>
    {error && <p className="form-error">{error}</p>}
    {current ? <Bubbles items={current.messages.map((message) => ({ id: message.id, body: message.body, mine: message.fromAdmin, createdAt: message.createdAt }))} emptyText="Aún no hay mensajes. Escribe para iniciar la conversación." /> : <p className="chat-empty">Cargando conversación…</p>}
    <Composer placeholder="Responder como Soporte Sugar…" disabled={!current} onSend={async (text) => {
      try {
        const response = await apiRequest<{ data: SupportThread['messages'][number] }>(`/api/admin/support/conversations/${view.userId}/messages`, { method: 'POST', body: JSON.stringify({ body: text }) })
        setThread((value) => value ? { ...value, messages: [...value.messages, response.data] } : value)
        setError('')
      } catch (caught) { setError(errorText(caught, 'No se pudo enviar.')); throw caught }
    }} />
  </section>
  }

  return <section className="msg-pane">
    <div className="msg-toolbar"><SearchBox value={q} onChange={setQ} placeholder="Buscar usuario por nombre, correo o ciudad" /><button type="button" className="icon-button msg-compose" onClick={() => setView({ kind: 'new' })} aria-label="Escribir a un usuario"><SquarePen size={18} /></button></div>
    <div className="msg-toolbar msg-toolbar--chips">
      <Chips label="Filtro de soporte" value={filter} onChange={setFilter} options={[
        { value: 'unanswered', label: 'Sin responder', count: summary?.support.unanswered, tone: 'alert' },
        { value: 'unread', label: 'No leídos', count: summary?.support.unreadConversations, tone: 'alert' },
        { value: 'all', label: 'Todos' },
      ]} />
      {(summary?.support.unread ?? 0) > 0 && <button type="button" className="text-button msg-read-all" onClick={() => void markAll()}><CheckCheck size={14} /> Marcar leído</button>}
    </div>
    {error && <p className="form-error">{error}</p>}
    {!rows ? <p className="chat-empty">Cargando…</p> : rows.length ? <div className="msg-list">{rows.map((row) => <button type="button" key={row.user.id} className={row.unread ? 'msg-row is-unread' : 'msg-row'} onClick={() => setView({ kind: 'thread', userId: row.user.id })}>
      <Avatar person={row.user} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{row.user.name}</b>{row.user.isTestAccount && <i className="msg-tag">QA</i>}<time>{when(row.lastMessage.createdAt)}</time></span><small>{row.lastMessage.fromUser ? '' : 'Tú: '}{row.lastMessage.body}</small><small className="msg-row__meta">{row.user.email}{row.unanswered ? ' · Esperando respuesta' : ''}</small></span>
      {row.unread > 0 ? <span className="admin-unread-badge">{row.unread}</span> : <ChevronRight size={16} />}
    </button>)}</div> : <div className="admin-inbox-empty"><LifeBuoy size={22} /><b>{filter === 'unanswered' ? 'Todo respondido' : filter === 'unread' ? 'No hay mensajes sin leer' : 'Sin conversaciones de soporte'}</b><span>{filter === 'all' ? 'Cuando un usuario escriba a Soporte Sugar aparecerá aquí.' : 'Cambia a Todos para ver el historial.'}</span></div>}
  </section>
}

function NewSupportConversation({ onBack, onPick }: { onBack: () => void; onPick: (userId: string) => void }) {
  const [q, setQ] = useState('')
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<Array<{ id: string; name: string; email: string; city: string; isTestAccount?: boolean; photos?: Array<{ url: string }> }> | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: Array<{ id: string; name: string; email: string; city: string; isTestAccount?: boolean; photos?: Array<{ url: string }> }> }>(`/api/admin/users?scope=all&page=1&pageSize=50&q=${encodeURIComponent(debouncedQ)}`)
      .then((response) => { if (!cancelled) { setRows(response.data); setError('') } })
      .catch((caught) => { if (!cancelled) setError(errorText(caught, 'No se pudieron buscar usuarios.')) })
    return () => { cancelled = true }
  }, [debouncedQ])
  return <section className="msg-pane">
    <Header onBack={onBack} title="Escribir como Soporte" subtitle="Elige a quién escribir" />
    <SearchBox value={q} onChange={setQ} placeholder="Nombre, correo o ciudad" />
    {error && <p className="form-error">{error}</p>}
    {!rows ? <p className="chat-empty">Cargando…</p> : <div className="msg-list">{rows.map((row) => <button type="button" key={row.id} className="msg-row" onClick={() => onPick(row.id)}><Avatar person={{ name: row.name, photo: row.photos?.[0]?.url ?? null }} /><span className="msg-row__copy"><span className="msg-row__top"><b>{row.name}</b>{row.isTestAccount && <i className="msg-tag">QA</i>}</span><small>{row.email} · {row.city}</small></span><ChevronRight size={16} /></button>)}</div>}
  </section>
}

/* -------------------------------- Perfiles de prueba -------------------------------- */

function QaBox({ summary, intent, onIntentConsumed, onChanged, onOpenUser }: { summary: MessagingSummary | null; intent: MessagingIntent; onIntentConsumed: () => void; onChanged: () => void; onOpenUser: (userId: string) => void }) {
  const [view, setViewState] = useState<QaView>(() => {
    const initial: QaView = intent?.target ? { kind: 'pick-sender', target: intent.target } : intent?.qaId ? { kind: 'profile', qaId: intent.qaId } : memory.qa.view
    memory.qa.view = initial
    return initial
  })
  const setView = useCallback((next: QaView) => { memory.qa.view = next; setViewState(next) }, [])
  useEffect(() => { if (intent) onIntentConsumed() }, [intent, onIntentConsumed])

  if (view.kind === 'profile') return <QaProfileView qaId={view.qaId} onBack={() => { setView({ kind: 'list' }); onChanged() }} onOpenThread={(matchId) => setView({ kind: 'thread', qaId: view.qaId, matchId })} onCompose={(target) => setView({ kind: 'compose', qaId: view.qaId, target })} onChanged={onChanged} onOpenUser={onOpenUser} />
  if (view.kind === 'thread') return <QaThreadView qaId={view.qaId} matchId={view.matchId} onBack={() => setView({ kind: 'profile', qaId: view.qaId })} onChanged={onChanged} onOpenUser={onOpenUser} />
  if (view.kind === 'compose') return <QaCompose qaId={view.qaId} target={view.target} onBack={() => setView({ kind: 'profile', qaId: view.qaId })} onOpenThread={(matchId) => setView({ kind: 'thread', qaId: view.qaId, matchId })} />
  if (view.kind === 'pick-sender') return <QaProfileList summary={summary} pickFor={view.target} onBack={() => setView({ kind: 'list' })} onPick={(profile) => setView({ kind: 'compose', qaId: profile.id, target: view.target })} onChanged={onChanged} />
  return <QaProfileList summary={summary} onPick={(profile) => setView({ kind: 'profile', qaId: profile.id })} onPickReal={(person) => setView({ kind: 'pick-sender', target: person })} onChanged={onChanged} />
}

/** Todos los clientes reales: al elegir uno se escoge el perfil de prueba que le escribirá. */
function RealClientsList({ onPick }: { onPick: (person: Person) => void }) {
  const [role, setRole] = useState<'all' | 'man' | 'woman'>('all')
  const [q, setQ] = useState('')
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<Person[] | null>(null)
  const [counts, setCounts] = useState<{ all: number; man: number; woman: number } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: Person[]; roleCounts: { all: number; man: number; woman: number } }>(`/api/admin/qa/real-users?role=${role}&q=${encodeURIComponent(debouncedQ)}`)
      .then((response) => { if (!cancelled) { setRows(response.data); setCounts(response.roleCounts); setError('') } })
      .catch((caught) => { if (!cancelled) setError(errorText(caught, 'No se pudieron cargar los clientes reales.')) })
    return () => { cancelled = true }
  }, [role, debouncedQ])
  return <>
    <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente real por nombre, correo o ciudad" />
    <div className="msg-toolbar msg-toolbar--chips"><Chips label="Tipo de cliente" value={role} onChange={setRole} options={[{ value: 'all', label: 'Todos', count: counts?.all }, { value: 'man', label: 'Hombres', count: counts?.man }, { value: 'woman', label: 'Mujeres', count: counts?.woman }]} /></div>
    {error && <p className="form-error">{error}</p>}
    {!rows ? <p className="chat-empty">Cargando…</p> : rows.length ? <div className="msg-list">{rows.map((row) => <button type="button" key={row.id} className="msg-row" disabled={row.status === 'suspended'} onClick={() => onPick(row)}>
      <Avatar person={row} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{row.name}, {row.age}</b><i className="msg-tag msg-tag--real">Real</i>{row.status === 'pending_payment' && <i className="msg-tag msg-tag--muted">Sin pago</i>}{row.status === 'suspended' && <i className="msg-tag msg-tag--muted">Suspendida</i>}</span><small>{row.role === 'man' ? 'Hombre' : 'Mujer'} · {row.city}</small><small className="msg-row__meta">{row.email}</small></span>
      <span className="outline-button msg-small-button"><SquarePen size={13} /> Escribir</span>
    </button>)}</div> : <div className="admin-inbox-empty"><Users size={22} /><b>No hay clientes con este filtro</b></div>}
  </>
}

function QaProfileList({ summary, pickFor, onBack, onPick, onPickReal, onChanged }: { summary: MessagingSummary | null; pickFor?: Person; onBack?: () => void; onPick: (profile: QaProfile) => void; onPickReal?: (person: Person) => void; onChanged: () => void }) {
  const [mode, setModeState] = useState<'qa' | 'real'>(pickFor ? 'qa' : memory.qa.mode)
  const setMode = (next: 'qa' | 'real') => { memory.qa.mode = next; setModeState(next) }
  const forcedRole = pickFor ? (pickFor.role === 'man' ? 'woman' : 'man') : null
  const [role, setRoleState] = useState<'all' | 'man' | 'woman'>(forcedRole ?? memory.qa.role)
  const [q, setQState] = useState(pickFor ? '' : memory.qa.q)
  const [onlyUnread, setOnlyUnreadState] = useState(pickFor ? false : memory.qa.onlyUnread)
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<QaProfile[] | null>(null)
  const [counts, setCounts] = useState<{ all: number; man: number; woman: number; premium: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const setRole = (next: typeof role) => { if (!pickFor) memory.qa.role = next; setRoleState(next) }
  const setQ = (next: string) => { if (!pickFor) memory.qa.q = next; setQState(next) }
  const setOnlyUnread = (next: boolean) => { if (!pickFor) memory.qa.onlyUnread = next; setOnlyUnreadState(next) }

  const load = useCallback(async () => {
    try {
      const response = await apiRequest<{ data: QaProfile[]; roleCounts: { all: number; man: number; woman: number; premium: number } }>(`/api/admin/qa/profiles?role=${role}&q=${encodeURIComponent(debouncedQ)}${onlyUnread ? '&filter=unread' : ''}`)
      setRows(pickFor ? response.data.filter((row) => row.status === 'active') : response.data); setCounts(response.roleCounts); setError('')
    } catch (caught) { setError(errorText(caught, 'No se pudieron cargar los perfiles de prueba.')) }
  }, [role, debouncedQ, onlyUnread, pickFor])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, 20_000)
    return () => window.clearInterval(timer)
  }, [load])

  const markAll = async () => {
    setBusy(true)
    try { await apiRequest('/api/admin/messaging/read-all', { method: 'POST', body: JSON.stringify({ scope: 'qa' }) }); onChanged(); await load() }
    catch (caught) { setError(errorText(caught, 'No se pudo marcar como leído.')) }
    finally { setBusy(false) }
  }

  const modeTabs = !pickFor && onPickReal ? <Chips label="Lista" value={mode} onChange={setMode} options={[{ value: 'qa', label: 'Perfiles de prueba', count: counts?.all }, { value: 'real', label: 'Clientes reales' }]} /> : null
  if (!pickFor && onPickReal && mode === 'real') return <section className="msg-pane">{modeTabs}<RealClientsList onPick={onPickReal} /></section>
  return <section className="msg-pane">
    {pickFor && <Header onBack={onBack ?? (() => undefined)} avatar={<Avatar person={pickFor} size={40} />} title={`Escribir a ${pickFor.name}`} subtitle={`Elige el perfil de prueba (${forcedRole === 'woman' ? 'mujer' : 'hombre'}) que enviará el mensaje`} />}
    {modeTabs}
    <SearchBox value={q} onChange={setQ} placeholder="Buscar perfil de prueba" />
    <div className="msg-toolbar msg-toolbar--chips">
      {!pickFor && <Chips label="Tipo de perfil" value={role} onChange={setRole} options={[{ value: 'all', label: 'Todos', count: counts?.all }, { value: 'man', label: 'Hombres', count: counts?.man }, { value: 'woman', label: 'Mujeres', count: counts?.woman }]} />}
      {!pickFor && <button type="button" className={onlyUnread ? 'msg-toggle is-active' : 'msg-toggle'} aria-pressed={onlyUnread} onClick={() => setOnlyUnread(!onlyUnread)}>No leídos{(summary?.qa.profilesWithUnread ?? 0) > 0 && <span>{summary?.qa.profilesWithUnread}</span>}</button>}
      {!pickFor && (summary?.qa.unread ?? 0) > 0 && <button type="button" className="text-button msg-read-all" disabled={busy} onClick={() => void markAll()}><CheckCheck size={14} /> Marcar leído</button>}
    </div>
    {error && <p className="form-error">{error}</p>}
    {!rows ? <p className="chat-empty">Cargando…</p> : rows.length ? <div className="msg-list">{rows.map((row) => <button type="button" key={row.id} className={row.unread ? 'msg-row is-unread' : 'msg-row'} onClick={() => onPick(row)}>
      <Avatar person={row} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{row.name}, {row.age}</b>{row.qaPremium && <i className="msg-tag msg-tag--premium"><Crown size={10} /> Premium</i>}{row.status !== 'active' && <i className="msg-tag msg-tag--muted">Suspendida</i>}<time>{when(row.lastActivityAt)}</time></span><small>{row.role === 'man' ? 'Hombre' : 'Mujer'} · {row.city}</small><small className="msg-row__meta">{row.conversations} {row.conversations === 1 ? 'conversación' : 'conversaciones'} · {row.email}</small></span>
      {row.unread > 0 ? <span className="admin-unread-badge">{row.unread}</span> : <ChevronRight size={16} />}
    </button>)}</div> : <div className="admin-inbox-empty"><Users size={22} /><b>No hay perfiles con este filtro</b><span>Cambia el filtro o la búsqueda.</span></div>}
  </section>
}

function PremiumSwitch({ profile, onChanged }: { profile: Person; onChanged: (value: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toggle = async () => {
    setBusy(true); setError('')
    try {
      const response = await apiRequest<{ data: { qaPremium: boolean } }>(`/api/admin/qa/profiles/${profile.id}/premium`, { method: 'PATCH', body: JSON.stringify({ qaPremium: !profile.qaPremium }) })
      onChanged(response.data.qaPremium)
    } catch (caught) { setError(errorText(caught, 'No se pudo cambiar Premium.')) }
    finally { setBusy(false) }
  }
  return <div className="msg-premium"><button type="button" role="switch" aria-checked={profile.qaPremium} className={profile.qaPremium ? 'msg-premium__switch is-on' : 'msg-premium__switch'} disabled={busy} onClick={() => void toggle()}><Crown size={14} /> {profile.qaPremium ? 'Premium de prueba activo' : 'Activar Premium de prueba'}</button><small>{profile.qaPremium ? 'Regalos, chat ilimitado y contacto sin pagar.' : 'Sin Premium, esta cuenta tiene los límites normales.'}</small>{error && <p className="form-error">{error}</p>}</div>
}

/** Clientes reales del otro tipo para que el perfil de prueba les escriba directamente (sin esperar a que ellos escriban). */
function QaRealContacts({ qaId, onOpenThread, onCompose }: { qaId: string; onOpenThread: (matchId: string) => void; onCompose: (target: Person) => void }) {
  const [q, setQ] = useState('')
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<Contact[] | null>(null)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: Contact[] }>(`/api/admin/qa/profiles/${qaId}/contacts?scope=real&q=${encodeURIComponent(debouncedQ)}`)
      .then((response) => { if (!cancelled) { setRows(response.data); setError('') } })
      .catch((caught) => { if (!cancelled) setError(errorText(caught, 'No se pudieron cargar los clientes reales.')) })
    return () => { cancelled = true }
  }, [qaId, debouncedQ])
  const visible = rows ? (expanded || q ? rows : rows.slice(0, 15)) : null
  return <>
    <h3 className="msg-section-title">Clientes reales {rows && <span>{rows.length}</span>}</h3>
    <SearchBox value={q} onChange={setQ} placeholder="Buscar cliente real" />
    {error && <p className="form-error">{error}</p>}
    {!visible ? <p className="chat-empty">Cargando…</p> : visible.length ? <div className="msg-list">{visible.map((row) => <button type="button" key={row.id} className="msg-row" onClick={() => (row.matchId ? onOpenThread(row.matchId) : onCompose(row))}>
      <Avatar person={row} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{row.name}, {row.age}</b>{row.matchId ? <i className="msg-tag">Ya conversan</i> : <i className="msg-tag msg-tag--real">Real</i>}{row.status === 'pending_payment' && <i className="msg-tag msg-tag--muted">Sin pago</i>}</span><small>{row.city}</small><small className="msg-row__meta">{row.email}</small></span>
      <span className="outline-button msg-small-button">{row.matchId ? <><MessageCircle size={13} /> Abrir</> : <><SquarePen size={13} /> Escribir</>}</span>
    </button>)}</div> : <div className="admin-inbox-empty"><Users size={22} /><b>No hay clientes reales disponibles</b><span>Aparecen las cuentas reales del otro tipo de perfil, sin bloqueos.</span></div>}
    {rows && !expanded && !q && rows.length > 15 && <button type="button" className="text-button" onClick={() => setExpanded(true)}>Ver los {rows.length} clientes</button>}
  </>
}

function QaProfileView({ qaId, onBack, onOpenThread, onCompose, onChanged, onOpenUser }: { qaId: string; onBack: () => void; onOpenThread: (matchId: string) => void; onCompose: (target?: Person) => void; onChanged: () => void; onOpenUser: (userId: string) => void }) {
  const [data, setData] = useState<{ profile: Person; conversations: QaConversation[] } | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setData((await apiRequest<{ data: { profile: Person; conversations: QaConversation[] } }>(`/api/admin/qa/profiles/${qaId}/conversations`)).data); setError('') }
    catch (caught) { setError(errorText(caught, 'No se pudo cargar el perfil.')) }
  }, [qaId])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, 20_000)
    return () => window.clearInterval(timer)
  }, [load])
  const profile = data?.profile
  const pending = data?.conversations.filter((item) => item.unread > 0).length ?? 0
  return <section className="msg-pane">
    <Header onBack={onBack} avatar={<Avatar person={profile ?? null} size={44} />} title={profile ? `Actuando como ${profile.name}` : 'Cargando…'} subtitle={profile ? `${profile.role === 'man' ? 'Hombre' : 'Mujer'}, ${profile.age} · ${profile.city}${profile.status !== 'active' ? ' · Suspendida' : ''}` : undefined} actions={profile && <><button type="button" className="outline-button msg-small-button" onClick={() => onOpenUser(profile.id)}><UserRound size={14} /> Ficha</button><button type="button" className="button button--primary msg-small-button" onClick={() => onCompose()} disabled={profile.status !== 'active'}><SquarePen size={14} /> Nuevo</button></>} />
    {profile && <PremiumSwitch profile={profile} onChanged={(value) => { setData((current) => current ? { ...current, profile: { ...current.profile, qaPremium: value, status: value ? 'active' : current.profile.status } } : current); onChanged() }} />}
    {error && <p className="form-error">{error}</p>}
    <h3 className="msg-section-title">Conversaciones {pending > 0 && <span>{pending} con mensajes nuevos</span>}</h3>
    {!data ? <p className="chat-empty">Cargando…</p> : data.conversations.length ? <div className="msg-list">{data.conversations.map((item) => <button type="button" key={item.matchId} className={item.unread ? 'msg-row is-unread' : 'msg-row'} onClick={() => onOpenThread(item.matchId)}>
      <Avatar person={item.other} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{item.other.name}, {item.other.age}</b>{item.other.isTestAccount ? <i className="msg-tag">QA</i> : <i className="msg-tag msg-tag--real">Real</i>}{item.status === 'request' && <i className="msg-tag msg-tag--gold">{item.direction === 'incoming' ? 'Solicitud recibida' : 'Solicitud enviada'}</i>}<time>{when(item.lastMessage?.createdAt)}</time></span><small>{item.lastMessage ? `${item.lastMessage.mine ? 'Tú: ' : ''}${item.lastMessage.body}` : 'Sin mensajes todavía'}</small></span>
      {item.unread > 0 ? <span className="admin-unread-badge">{item.unread}</span> : <ChevronRight size={16} />}
    </button>)}</div> : <div className="admin-inbox-empty"><MessageCircle size={22} /><b>Este perfil aún no tiene conversaciones</b><span>Escribe a cualquier cliente real de la lista de abajo o toca Nuevo.</span></div>}
    {profile && profile.status === 'active' && <QaRealContacts qaId={qaId} onOpenThread={onOpenThread} onCompose={(target) => onCompose(target)} />}
  </section>
}

function QaThreadView({ qaId, matchId, onBack, onChanged, onOpenUser }: { qaId: string; matchId: string; onBack: () => void; onChanged: () => void; onOpenUser: (userId: string) => void }) {
  const [thread, setThread] = useState<QaThread | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setThread((await apiRequest<{ data: QaThread }>(`/api/admin/qa/profiles/${qaId}/conversations/${matchId}`)).data); setError(''); onChanged() }
    catch (caught) { setError(errorText(caught, 'No se pudo abrir la conversación.')) }
  }, [qaId, matchId, onChanged])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, 15_000)
    return () => window.clearInterval(timer)
  }, [load])
  const other = thread?.other
  const [giftOpen, setGiftOpen] = useState(false)
  const [catalog, setCatalog] = useState<GiftItem[] | null>(null)
  const [giftBusy, setGiftBusy] = useState('')
  const openGifts = async () => {
    setGiftOpen((value) => !value)
    if (catalog) return
    try { setCatalog((await apiRequest<{ data: GiftItem[] }>('/api/admin/qa/gifts')).data) }
    catch (caught) { setError(errorText(caught, 'No se pudo cargar el catálogo de regalos.')) }
  }
  const sendGift = async (gift: GiftItem) => {
    setGiftBusy(gift.id); setError('')
    try {
      await apiRequest(`/api/admin/qa/profiles/${qaId}/conversations/${matchId}/gifts`, { method: 'POST', body: JSON.stringify({ giftId: gift.id }) })
      setGiftOpen(false)
      await load()
    } catch (caught) { setError(errorText(caught, 'No se pudo enviar el regalo.')) }
    finally { setGiftBusy('') }
  }
  return <section className="msg-pane msg-pane--thread">
    <Header onBack={onBack} avatar={<Avatar person={other ?? null} size={40} />} title={other ? `${other.name}, ${other.age}` : 'Cargando…'} subtitle={other ? `${other.isTestAccount ? 'Cuenta QA' : 'Usuario real'} · ${other.city}` : undefined} actions={other && <button type="button" className="outline-button msg-small-button" onClick={() => onOpenUser(other.id)}><UserRound size={14} /> Ficha</button>} />
    <div className="msg-context"><Users size={15} /> Escribes como el perfil de prueba. {thread?.reason ?? ''}</div>
    {error && <p className="form-error">{error}</p>}
    {thread ? <Bubbles items={thread.messages.map((message) => ({ id: message.id, body: message.body, mine: message.mine, createdAt: message.createdAt, note: message.kind === 'gift' ? 'Regalo' : undefined }))} emptyText="Sin mensajes todavía." /> : <p className="chat-empty">Cargando conversación…</p>}
    {giftOpen && <div className="msg-gift-sheet"><header><b><Gift size={15} /> Enviar regalo a {other?.name ?? ''}</b><button type="button" className="icon-button" onClick={() => setGiftOpen(false)} aria-label="Cerrar regalos"><X size={16} /></button></header>
      {!catalog ? <p className="chat-empty">Cargando regalos…</p> : catalog.length ? <div className="msg-gift-grid">{catalog.map((gift) => <button type="button" key={gift.id} disabled={giftBusy !== ''} onClick={() => void sendGift(gift)}><b>{giftBusy === gift.id ? 'Enviando…' : gift.label}</b><small>{gift.category}</small></button>)}</div> : <p className="chat-empty">No hay regalos activos en el catálogo.</p>}
    </div>}
    {thread && thread.canGift === false && thread.giftReason && other?.role === 'woman' && <p className="msg-gift-note"><Gift size={12} /> {thread.giftReason}</p>}
    <div className="msg-composer-row">
      {thread?.canGift && <button type="button" className="msg-gift-button" onClick={() => void openGifts()} aria-label="Enviar regalo"><Gift size={19} /></button>}
      <Composer placeholder={thread && !thread.canSend ? thread.reason ?? 'No se puede escribir' : 'Escribe como el perfil de prueba…'} disabled={!thread?.canSend} onSend={async (text) => {
        try {
          await apiRequest(`/api/admin/qa/profiles/${qaId}/conversations/${matchId}/messages`, { method: 'POST', body: JSON.stringify({ body: text }) })
          await load()
        } catch (caught) { setError(errorText(caught, 'No se pudo enviar.')); throw caught }
      }} />
    </div>
  </section>
}

function QaCompose({ qaId, target, onBack, onOpenThread }: { qaId: string; target?: Person; onBack: () => void; onOpenThread: (matchId: string) => void }) {
  const [scope, setScopeState] = useState<'real' | 'test'>(memory.qa.contactScope)
  const [q, setQState] = useState(target ? target.name : memory.qa.contactQ)
  const debouncedQ = useDebounced(q)
  const [rows, setRows] = useState<Contact[] | null>(null)
  const [selected, setSelected] = useState<Contact | null>(target ? { ...target, matchId: null } : null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setScope = (next: 'real' | 'test') => { memory.qa.contactScope = next; setScopeState(next) }
  const setQ = (next: string) => { memory.qa.contactQ = next; setQState(next) }

  useEffect(() => {
    if (selected) return
    let cancelled = false
    apiRequest<{ data: Contact[] }>(`/api/admin/qa/profiles/${qaId}/contacts?scope=${scope}&q=${encodeURIComponent(debouncedQ)}`)
      .then((response) => { if (!cancelled) { setRows(response.data); setError('') } })
      .catch((caught) => { if (!cancelled) setError(errorText(caught, 'No se pudieron cargar los usuarios.')) })
    return () => { cancelled = true }
  }, [qaId, scope, debouncedQ, selected])

  const send = async () => {
    if (!selected || !draft.trim() || busy) return
    setBusy(true); setError('')
    try {
      const response = await apiRequest<{ data: { matchId: string } }>(`/api/admin/qa/profiles/${qaId}/start`, { method: 'POST', body: JSON.stringify({ targetUserId: selected.id, body: draft.trim() }) })
      onOpenThread(response.data.matchId)
    } catch (caught) { setError(errorText(caught, 'No se pudo enviar el mensaje.')) }
    finally { setBusy(false) }
  }

  if (selected) return <section className="msg-pane">
    <Header onBack={() => (target ? onBack() : setSelected(null))} avatar={<Avatar person={selected} size={40} />} title={`Nuevo mensaje a ${selected.name}`} subtitle={`${selected.isTestAccount ? 'Cuenta QA' : 'Usuario real'} · ${selected.city}`} />
    {selected.matchId ? <div className="msg-context">Ya existe una conversación con esta persona. <button type="button" className="text-button" onClick={() => onOpenThread(selected.matchId!)}>Abrir conversación</button></div>
      : <div className="msg-context">Se abrirá un <b>chat directo</b> con esta persona (no necesita haber escrito antes). Recibirá un aviso en la app, push y correo.</div>}
    <label className="field-label">Primer mensaje<textarea className="text-input text-area" value={draft} maxLength={1000} onChange={(event) => setDraft(event.target.value)} placeholder="Hola, ¿cómo estás?" /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="button" className="button button--primary button--wide" disabled={busy || !draft.trim()} onClick={() => void send()}>{busy ? 'Enviando…' : <>Enviar <Send size={16} /></>}</button>
  </section>

  return <section className="msg-pane">
    <Header onBack={onBack} title="Nuevo mensaje" subtitle="Elige a quién escribe este perfil de prueba" />
    <SearchBox value={q} onChange={setQ} placeholder="Nombre, correo o ciudad" />
    <Chips label="Tipo de usuario" value={scope} onChange={setScope} options={[{ value: 'real', label: 'Usuarios reales' }, { value: 'test', label: 'Perfiles de prueba' }]} />
    {error && <p className="form-error">{error}</p>}
    {!rows ? <p className="chat-empty">Cargando…</p> : rows.length ? <div className="msg-list">{rows.map((row) => <button type="button" key={row.id} className="msg-row" onClick={() => (row.matchId ? onOpenThread(row.matchId) : setSelected(row))}>
      <Avatar person={row} />
      <span className="msg-row__copy"><span className="msg-row__top"><b>{row.name}, {row.age}</b>{row.matchId && <i className="msg-tag">Ya conversan</i>}</span><small>{row.city}</small><small className="msg-row__meta">{row.email}</small></span><ChevronRight size={16} />
    </button>)}</div> : <div className="admin-inbox-empty"><Users size={22} /><b>No hay usuarios disponibles</b><span>Aparecen las cuentas del otro tipo de perfil (activas o sin pago) y sin bloqueos.</span></div>}
  </section>
}

/* ------------------------------------ Contenedor ------------------------------------ */

export function AdminMessaging({ intent, onIntentConsumed, onOpenUser, onSummary }: { intent: MessagingIntent; onIntentConsumed: () => void; onOpenUser: (userId: string) => void; onSummary?: (summary: MessagingSummary) => void }) {
  const [box, setBoxState] = useState<Box>(intent ? 'qa' : memory.box)
  const [summary, setSummary] = useState<MessagingSummary | null>(null)
  const setBox = (next: Box) => { memory.box = next; setBoxState(next) }
  const refreshSummary = useCallback(() => {
    void apiRequest<{ data: MessagingSummary }>('/api/admin/messaging/summary').then((response) => { setSummary(response.data); onSummary?.(response.data) }).catch(() => undefined)
  }, [onSummary])
  useEffect(() => {
    refreshSummary()
    const timer = window.setInterval(refreshSummary, 20_000)
    return () => window.clearInterval(timer)
  }, [refreshSummary])

  return <section className="admin-panel msg-panel">
    <div className="admin-panel-heading"><div><span className="eyebrow"><MessageCircle size={13} /> Bandeja administrativa</span><h2>Mensajes</h2></div></div>
    <div className="msg-boxes" role="tablist" aria-label="Buzones">
      <button type="button" role="tab" aria-selected={box === 'support'} className={box === 'support' ? 'msg-box is-active' : 'msg-box'} onClick={() => setBox('support')}>
        <span className="msg-box__icon msg-box__icon--support"><LifeBuoy size={20} /></span>
        <span className="msg-box__copy"><b>Soporte técnico</b><small>{summary ? `${summary.support.unanswered} sin responder` : '—'}</small></span>
        {(summary?.support.unread ?? 0) > 0 && <span className="admin-unread-badge">{summary?.support.unread}</span>}
      </button>
      <button type="button" role="tab" aria-selected={box === 'qa'} className={box === 'qa' ? 'msg-box is-active' : 'msg-box'} onClick={() => setBox('qa')}>
        <span className="msg-box__icon msg-box__icon--qa"><Users size={20} /></span>
        <span className="msg-box__copy"><b>Perfiles de prueba</b><small>{summary ? `${summary.qa.profilesWithUnread} perfiles con mensajes` : '—'}</small></span>
        {(summary?.qa.unread ?? 0) > 0 && <span className="admin-unread-badge">{summary?.qa.unread}</span>}
      </button>
    </div>
    {box === 'support'
      ? <SupportBox summary={summary} onChanged={refreshSummary} onOpenUser={onOpenUser} />
      : <QaBox summary={summary} intent={intent} onIntentConsumed={onIntentConsumed} onChanged={refreshSummary} onOpenUser={onOpenUser} />}
  </section>
}
