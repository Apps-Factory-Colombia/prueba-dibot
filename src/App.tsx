import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowLeft, Crown, Flag, ArrowRight, ArrowUp, BadgeCheck, Check, ChevronRight, Coffee, Compass, CreditCard, Eye, EyeOff, Flower2, Footprints, Gem, Gift, Heart, ImagePlus, LogOut, MapPin, MessageCircle, MessageSquare, Pencil, Plane, Plus, Search, Send, ShieldCheck, Shirt, ShoppingBag, Briefcase, Sparkles, Star, Trash2, UserRound, Users, Wallet, X } from 'lucide-react'
import { ApiError, apiRequest, photoFor, type BackendPhoto, type BackendUser, type Offer } from './lib/api'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { checkoutClient, isAndroidApp, openStripeCheckout } from './lib/stripe-checkout'
import { MexicanCitySelect } from './components/app/MexicanCitySelect'
import { enablePushNotifications, initPushNotifications, unregisterPushToken, type PushPermission } from './lib/push'
import { SugarLoader } from './components/app/SugarLoader'
import { AdminMessaging, type MessagingIntent, type MessagingSummary, type Person as MessagingPerson } from './components/app/AdminMessaging'
import { AdminSafetyReports, SafetyReportForm, SafetySettingsCard, type ReportableMessage } from './components/app/SafetyCenter'
import { childSafetyStandardsPath, safetyReasonLabels } from './components/app/safety-reasons'

type AppTab = 'discover' | 'matches' | 'chats' | 'gifts' | 'profile'
type AuthCredentials = { email: string; password: string; acceptedTerms: boolean }
type AuthMode = 'register' | 'login'
type ProfileIdentity = 'woman' | 'man' | 'prefer-not-to-say'
type RegistrationDraft = { step?: number; role?: 'man' | 'woman' | null; profileIdentity?: ProfileIdentity | null; name?: string | null; age?: number | null; city?: string | null; bio?: string | null; ageConfirmed?: boolean; occupation?: string | null; salary?: string | null }
type LegalKind = 'terms' | 'privacy' | 'delete' | 'child-safety'
type Match = { id: string; createdAt: string | null; user: BackendUser; status?: 'mutual' | 'request'; direction?: 'incoming' | 'outgoing' | null; unread?: number; lastActivityAt?: string | null; lastMessage?: { body: string; senderId: string; createdAt: string | null } | null }
type ChatsSummary = { unreadMessages: number; unreadConversations: number; latest: { id: string; matchId: string; senderId: string; senderName: string; senderPhoto: string | null; body: string; createdAt: string } | null }
type LikedProfile = BackendUser & { likedAt?: string | null }
type AppNotification = { id: string; kind: string; title: string; body: string; matchId: string | null; actorId: string | null; actorName: string | null; actorPhoto: string | null; readAt: string | null; createdAt: string | null }
type ChatMessage = { id: string; matchId: string; senderId: string; body: string; createdAt: string; kind?: string; giftId?: string | null }
type SupportMessage = { id: string; userId: string; senderRole: 'admin' | 'user'; body: string; createdAt: string }
const imageFileNamePattern = /\.(apng|avif|bmp|gif|heic|heif|jpe?g|jfif|png|svgz?|tiff?|webp)$/i
const monthlySalaryFormatter = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 })

function formattedSalaryInput(value: string): string {
  const digits = value.replace(/\D/g, '')
  return digits ? monthlySalaryFormatter.format(Number(digits)) : ''
}

function MxnSalaryInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <span className="mxn-input"><span className="mxn-input__prefix" aria-hidden="true">$</span><input className="text-input mxn-input__field" type="text" inputMode="numeric" value={formattedSalaryInput(value)} onChange={(event) => onChange(event.currentTarget.value.replace(/\D/g, ''))} placeholder="30,000" /><span className="mxn-input__suffix" aria-hidden="true">MXN</span></span>
}

const reportReasonLabels: Record<string, string> = safetyReasonLabels

const legalContent: Record<LegalKind, { title: string; updated: string; sections: { heading: string; paragraphs: string[] }[] }> = {
  terms: {
    title: 'Términos y condiciones',
    updated: 'Actualizados el 25 de octubre de 2026. Borrador pendiente de revisión legal y de completar la identificación del cliente operador.',
    sections: [
      { heading: 'El servicio y quién lo opera', paragraphs: ['Sugar es una aplicación social para que personas adultas descubran perfiles, indiquen interés mutuo y conversen. La opera el cliente que administra esta instancia de Sugar; ese cliente define las reglas de la comunidad y responde por la operación del servicio. Su razón social y contacto de privacidad deben publicarse aquí por el operador antes de la versión final.', 'El software fue desarrollado por APPS FACTORY GLOBAL, LLC, nombre comercial Apps Factory, una LLC constituida en Delaware, Estados Unidos. Apps Factory es el proveedor de desarrollo tecnológico, no el operador de Sugar ni quien decide los fines del tratamiento de los datos. Contacto del desarrollador: appsfactorycolombia@gmail.com, +1 (659) 209-6631.'] },
      { heading: 'Qué es Sugar y qué no es', paragraphs: ['Sugar permite que personas adultas descubran perfiles, hagan match y conversen. No es una agencia ni un intermediario de encuentros pagados, compañía o servicios sexuales.', 'Los regalos que aparecen en la app son mensajes simbólicos entre matches. Los valores que se muestran son solo referencias: Sugar no compra, cobra ni entrega esos artículos o viajes, y nadie está obligado a enviar o aceptar un regalo. Un regalo no compra compañía, citas, contenido ni servicios. La app no procesa pagos entre usuarios ni garantiza acuerdos privados. Está prohibido solicitar u ofrecer dinero, regalos, compañía o servicios sexuales a cambio de citas, contenido o cualquier otra prestación.'] },
      { heading: 'Edad y elegibilidad', paragraphs: ['Solo pueden crear una cuenta personas de 18 años o más. Durante el registro debes indicar tu edad real y confirmar expresamente que eres mayor de edad. Esta confirmación es una declaración del usuario, no una verificación documental de identidad; el operador puede revisar o suspender cuentas ante señales de minoría de edad o información falsa.'] },
      { heading: 'Cuenta y conductas prohibidas', paragraphs: ['Proporciona información veraz, usa una sola cuenta y mantén segura tu contraseña. Usa Sugar con respeto y solo para su finalidad social.', 'Está prohibido crear perfiles falsos, suplantar a otra persona, publicar contenido de terceros sin permiso, acosar, amenazar, discriminar, estafar, enviar spam, compartir desnudos o contenido sexual explícito, involucrar a menores, solicitar u ofrecer servicios sexuales o proponer acuerdos económicos a cambio de compañía, citas o contenido.', 'No uses Sugar para organizar prostitución, explotación, trata, coerción o cualquier actividad ilegal. No publiques datos personales de terceros sin autorización ni intentes acceder a cuentas o sistemas ajenos.'] },
      { heading: 'Contenido y moderación', paragraphs: ['Conservas tus derechos sobre tus fotos y textos y autorizas al operador a alojarlos y mostrarlos dentro de Sugar para prestar el servicio. Solo sube contenido propio o que tengas derecho a compartir.', 'El operador puede revisar y aprobar fotos, investigar reportes, retirar contenido y suspender cuentas para aplicar estos términos y proteger a la comunidad. Puedes reportar o bloquear perfiles desde la app.'] },
      { heading: 'Seguridad y encuentros', paragraphs: ['El operador no garantiza la identidad, conducta ni intenciones de cada usuario, ni que se produzcan matches o encuentros. Ten precaución al conversar y, si decides reunirte, elige un sitio público y avisa a alguien de confianza. No envíes dinero ni compartas documentos, contraseñas o datos financieros con otros usuarios.'] },
      { heading: 'Disponibilidad y responsabilidad', paragraphs: ['Sugar se ofrece para facilitar interacciones entre usuarios; el operador no es parte de sus conversaciones o encuentros y no promete resultados. Nada de estos términos limita derechos que no puedan excluirse conforme a la ley aplicable.'] },
      { heading: 'Suspensión, cierre y cambios', paragraphs: ['El operador puede limitar o suspender una cuenta si hay incumplimientos, riesgos de seguridad o requerimientos legales. Puedes eliminar tu cuenta desde Perfil; consulta también la página Eliminar mi cuenta. El operador puede actualizar estos términos y publicará la fecha de la versión vigente.'] },
      { heading: 'Contacto y legislación', paragraphs: ['Para soporte de cuenta o consultas sobre estos términos, usa Soporte Sugar dentro de la aplicación. Apps Factory es únicamente el desarrollador técnico y no resuelve decisiones de moderación ni solicitudes sobre cuentas. La ley aplicable y el contacto legal deben ser indicados por el cliente operador y respetarán las normas imperativas del lugar de residencia del usuario.'] },
    ],
  },
  privacy: {
    title: 'Política de privacidad',
    updated: 'Actualizada el 25 de octubre de 2026. Borrador pendiente de revisión legal y de completar la identificación del cliente operador.',
    sections: [
      { heading: 'Quién decide sobre tus datos', paragraphs: ['El responsable del servicio y de las decisiones sobre los datos es el cliente que opera Sugar. Su razón social y contacto de privacidad deben ser identificados por ese cliente antes de publicar la versión definitiva. Puedes contactar al operador desde la sección Soporte Sugar de la app.', 'APPS FACTORY GLOBAL, LLC (Apps Factory), constituida en Delaware, Estados Unidos, desarrolló el software por encargo. Apps Factory no es el operador de Sugar ni decide los fines del tratamiento. Para asuntos del desarrollo tecnológico: appsfactorycolombia@gmail.com, +1 (659) 209-6631.'] },
      { heading: 'Datos que trata Sugar', paragraphs: ['Datos de cuenta: correo y credencial de acceso (la contraseña se almacena como hash, no en texto legible). Datos de perfil: nombre o apodo, edad declarada, identidad de perfil, país, ciudad, biografía y fotos.', 'Si dejas el registro incompleto, Sugar guarda el hash de tu contraseña y los campos que hayas llenado para que puedas retomarlo al iniciar sesión. Ese borrador se elimina al completar el registro o tras 30 días sin actividad.', 'Datos de uso: likes y pases, matches, mensajes entre usuarios, mensajes enviados a Soporte Sugar, reportes y bloqueos, aprobación de fotos, preferencias de avisos y registros de envío. El servidor exige la confirmación de mayoría de edad y registra la fecha de creación de la cuenta y aceptación de términos tras completar ese paso. La sesión usa una cookie técnica protegida.'] },
      { heading: 'Usos de la información', paragraphs: ['Se usa para crear y proteger la cuenta, mostrar perfiles y fotos aprobadas, permitir descubrimiento, matches y conversaciones, brindar soporte, revisar reportes, moderar fotos, prevenir fraude o abuso, recordar tus preferencias y enviar avisos de match si están habilitados.'] },
      { heading: 'Qué información se muestra', paragraphs: ['A otros usuarios se les muestra tu nombre o apodo, edad, país, ciudad, biografía y fotos aprobadas, además de los mensajes que tú les envíes. A las mujeres que descubren perfiles de hombres también se les muestra el cargo y el salario mensual declarados. Los perfiles de ejemplo del entorno demo usan imágenes generadas por IA y se identifican como tales. El correo, la contraseña y los datos internos de cuenta no forman parte del perfil público. Fotos no aprobadas no se muestran en Descubrir.'] },
      { heading: 'Proveedores y divulgaciones', paragraphs: ['El operador utiliza proveedores técnicos para alojar el servicio, operar la base de datos, almacenar fotos de forma privada y enviar correos de notificación. El personal autorizado del operador puede acceder a datos cuando sea necesario para soporte, seguridad, moderación o cumplimiento legal. No se venden datos personales. También puede haber divulgación cuando la exija la ley, para responder a una solicitud válida de autoridad o para proteger derechos y seguridad.'] },
      { heading: 'Transferencias internacionales', paragraphs: ['Los proveedores de infraestructura pueden procesar o almacenar información en países distintos del tuyo. El operador debe aplicar las garantías exigidas por la legislación que corresponda y facilitar, a solicitud, información sobre los proveedores y transferencias aplicables.'] },
      { heading: 'Fotos, reportes y seguridad', paragraphs: ['Las fotos se guardan en almacenamiento privado y se sirven mediante enlaces temporales; las fotos nuevas requieren aprobación antes de mostrarse. Los reportes pueden incluir el perfil denunciado, el motivo y el detalle que escribiste, y se conservan para investigar incidentes y proteger a la comunidad.'] },
      { heading: 'Pagos', paragraphs: ['Sugar puede ofrecer un Paquete semanal de $49 MXN cada 7 días, con renovación automática semanal hasta que lo canceles desde Perfil → Administrar plan, para chat y acceso a todos los perfiles. Sugar Premium cuesta $199 MXN cada 30 días con renovación; incluye chat y perfiles ilimitados, enviar y recibir regalos, y compartir o recibir WhatsApp o teléfono. Los pagos se procesan con tarjeta por Stripe; Sugar no guarda números de tarjeta. Los valores de los regalos son referencias y no se cobran ni se transfieren entre usuarios.'] },
      { heading: 'Conservación y eliminación', paragraphs: ['La información de la cuenta se conserva mientras la cuenta esté activa. Puedes eliminarla desde Perfil o desde la página Eliminar mi cuenta; el sistema elimina el perfil, fotos, matches, mensajes, soporte, likes/pases, bloqueos y registros de notificaciones asociados. Los reportes de seguridad pueden conservarse después de eliminar una cuenta cuando sea necesario para investigar abuso, proteger a usuarios o cumplir la ley.'] },
      { heading: 'Tus derechos y cómo contactarnos', paragraphs: ['Según tu lugar de residencia, puedes solicitar acceso, copia, corrección, actualización, eliminación o limitación del tratamiento, o presentar una oposición/reclamación cuando corresponda. Para ejercer estos derechos, contacta al cliente operador desde Soporte Sugar. Si ya no puedes entrar a la app, solicita al desarrollador el canal vigente del operador: appsfactorycolombia@gmail.com. La solicitud debe permitir verificar que eres titular de la cuenta; no envíes contraseñas ni documentos sensibles por chat.'] },
      { heading: 'Seguridad y cookies', paragraphs: ['Las contraseñas se almacenan mediante hash y la sesión utiliza una cookie HttpOnly, firmada y con protección SameSite. Las fotos se guardan como privadas y el acceso se limita mediante enlaces temporales. Ningún sistema puede garantizar seguridad absoluta; si detectas un problema, avisa al operador por Soporte Sugar.'] },
      { heading: 'Personas menores de 18 años', paragraphs: ['Sugar no está dirigida a menores. El registro exige declarar una edad de al menos 18 años y marcar una confirmación expresa; actualmente no se solicita identificación oficial ni se realiza una verificación biométrica de edad. Si el operador detecta una cuenta de un menor, la suspenderá y eliminará sus datos de acuerdo con la ley aplicable.'] },
      { heading: 'Cambios', paragraphs: ['El operador puede actualizar esta política y publicará la fecha de la versión vigente. Los cambios materiales se comunicarán dentro de la app cuando corresponda.'] },
    ],
  },
  delete: {
    title: 'Eliminar mi cuenta',
    updated: 'Así puedes pedir la eliminación de tu cuenta de Sugar.',
    sections: [
      { heading: 'Desde la app', paragraphs: ['Entra a Perfil, toca Eliminar mi cuenta, escribe tu contraseña y confirma. Tu cuenta y tus datos se borran al confirmar.'] },
      { heading: 'Sin acceso a la app', paragraphs: ['Contacta a Soporte Sugar desde la app si aún tienes acceso. Si no puedes entrar, escribe a appsfactorycolombia@gmail.com para solicitar el canal actualizado del cliente operador; Apps Factory es el desarrollador técnico, no quien decide la solicitud.'] },
      { heading: 'Qué se borra', paragraphs: ['Tu cuenta, tu perfil, tus fotos, tus matches, tus mensajes, tus mensajes a soporte y tus avisos.'] },
      { heading: 'Qué se conserva', paragraphs: ['Los reportes de seguridad pueden conservarse para proteger a la comunidad, investigar incidentes o cumplir obligaciones legales.'] },
    ],
  },
  'child-safety': {
    title: 'Estándares de seguridad infantil',
    updated: 'Política de Sugar contra la explotación y el abuso sexual infantil (EASI). Vigente desde el 8 de diciembre de 2026.',
    sections: [
      { heading: 'Tolerancia cero', paragraphs: ['Sugar es exclusivamente para personas de 18 años o más. Prohibimos de forma explícita la explotación y el abuso sexual infantil (EASI, también conocido como CSAE) y el material de abuso sexual infantil (CSAM) en perfiles, fotos, mensajes, regalos y cualquier otra función.', 'Ninguna función de Sugar puede usarse para contactar, sexualizar, captar, explotar o poner en riesgo a una persona menor de 18 años.'] },
      { heading: 'Conductas prohibidas', paragraphs: ['Crear, pedir, publicar, enviar, compartir, almacenar o promover imágenes, videos, ilustraciones, textos o contenido generado por computadora que sexualice a menores.', 'El grooming o cualquier intento de ganarse la confianza de un menor con fines sexuales; la sextorsión, el chantaje, la trata o la explotación sexual de menores; pedir a un menor imágenes íntimas, encuentros o datos para localizarlo; y facilitar el acceso a CSAM o dirigir a otras personas hacia ese material.', 'Registrarse siendo menor de edad o ayudar a un menor a crear o usar una cuenta.'] },
      { heading: 'Cómo denunciar dentro de la app', paragraphs: ['Perfil → Seguridad y ayuda → Reportar un problema: elige el motivo "Explotación o abuso sexual infantil (EASI)" o "Posible persona menor de 18 años", describe lo ocurrido y envía. Verás una confirmación con un número de referencia y podrás seguir su estado en Mis denuncias.', 'También puedes denunciar desde un perfil en Descubrir (Reportar o bloquear) o desde un chat (botón Seguridad), donde además puedes señalar un mensaje concreto y bloquear a la otra persona.', 'No adjuntes, descargues ni reenvíes imágenes de menores: describe lo ocurrido y el sistema conserva la evidencia. Si un menor está en peligro inmediato, llama al 911 o a la autoridad de tu país.'] },
      { heading: 'Revisión, eliminación de contenido ilegal y medidas', paragraphs: ['Las denuncias de seguridad infantil se marcan como urgentes y generan un aviso inmediato al responsable de seguridad. El equipo de moderación las revisa con prioridad desde el panel administrativo.', 'Cuando se confirma contenido o conducta ilegal, eliminamos el contenido (mensajes y fotos), suspendemos la cuenta de forma definitiva e impedimos que vuelva a usar el servicio. La evidencia necesaria se conserva de forma segura y restringida.', 'Cuando corresponda o lo exija la ley, comunicamos el caso a las autoridades competentes (por ejemplo, la Fiscalía o la Policía Cibernética en México) y a organizaciones de protección infantil como el NCMEC, y atendemos sus solicitudes conforme al proceso legal aplicable.'] },
      { heading: 'Contacto del responsable de seguridad infantil', paragraphs: ['Responsable designado de seguridad infantil de Sugar: appsfactorycolombia@gmail.com (asunto: "Seguridad infantil — Sugar"). Este buzón se supervisa y es el punto de contacto para usuarios, autoridades y Google Play sobre nuestras prácticas de prevención de EASI.', 'Versión pública de estos estándares: https://appsfactory.com.co/child-safety/sugar'] },
    ],
  },
}

function fallbackImageToPng(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget
  if (image.dataset.fallback === 'png') return
  image.dataset.fallback = 'png'
  image.src = image.src.replace(/\.webp(?=([?#]|$))/i, '.png')
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? 'brand brand--compact' : 'brand'}><img src="/sugar-logo.webp" alt="Sugar" fetchPriority="high" decoding="async" /></div>
}

function LegalLinks() {
  return <nav className="legal-inline" aria-label="Documentos legales"><a href="/terminos">Términos y condiciones</a><span aria-hidden="true">·</span><a href="/privacidad">Política de privacidad</a></nav>
}

function LegalPage({ kind }: { kind: LegalKind }) {
  const content = legalContent[kind]
  return <main className="legal-screen"><header className="legal-header"><Brand compact /></header><article className="legal-card"><span className="eyebrow">Sugar</span><h1>{content.title}</h1><p className="legal-updated">{content.updated}</p>{content.sections.map((section) => <section key={section.heading}><h2>{section.heading}</h2>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</section>)}<nav className="legal-links" aria-label="Volver"><a href="/terminos">Términos y condiciones</a><a href="/privacidad">Política de privacidad</a><a href={childSafetyStandardsPath}>Seguridad infantil</a><a href="/">Volver a Sugar</a></nav></article></main>
}

function Welcome({ onStart }: { onStart: (mode: AuthMode) => void }) {
  const [pendingMode, setPendingMode] = useState<AuthMode | null>(null)
  const begin = (mode: AuthMode) => {
    if (pendingMode) return
    setPendingMode(mode)
    window.setTimeout(() => onStart(mode), 320)
  }
  return <main className="public-screen public-screen--welcome"><section className="welcome-card"><div className="welcome-photo"><img src="/hero-couple.webp" alt="Pareja adulta sonriendo" loading="eager" fetchPriority="high" decoding="async" onError={fallbackImageToPng} /><div className="welcome-photo__shade" /><div className="welcome-head"><Brand /><span className="age-pill"><ShieldCheck size={13} /> +18</span></div></div><div className="welcome-content"><h1>Conoce personas nuevas en todo México</h1><div className="welcome-phrases"><span><i className="phrase-emoji" aria-hidden="true">📸</i> Crea tu perfil con 3 fotos</span><span><i className="phrase-emoji" aria-hidden="true">💫</i> Descubre perfiles y envíales mensajes</span><span><i className="phrase-emoji" aria-hidden="true">💬</i> Crear tu perfil Es Gratis</span></div><div className="welcome-actions"><button type="button" className="button button--primary button--wide" onClick={() => begin('register')} disabled={pendingMode !== null} aria-busy={pendingMode === 'register'} aria-label={pendingMode === 'register' ? 'Cargando creación de cuenta' : 'Crear cuenta gratis'}>{pendingMode === 'register' && <span className="welcome-action__loader" aria-hidden="true"><SugarLoader compact /></span>}Crear cuenta gratis {pendingMode !== 'register' && <ArrowRight size={18} />}</button><button type="button" className="outline-button welcome-actions__login" onClick={() => begin('login')} disabled={pendingMode !== null} aria-busy={pendingMode === 'login'} aria-label={pendingMode === 'login' ? 'Cargando inicio de sesión' : 'Iniciar sesión'}>{pendingMode === 'login' && <span className="welcome-action__loader" aria-hidden="true"><SugarLoader compact /></span>}Iniciar sesión {pendingMode !== 'login' && <ArrowRight size={17} />}</button></div><small className="privacy-line"><ShieldCheck size={14} /> Solo para mayores de 18 años.</small><LegalLinks /></div></section></main>
}

function Auth({ onRegister, onLogin, initialMode }: { onRegister: (credentials: AuthCredentials) => void; onLogin: (credentials: AuthCredentials) => void; initialMode: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [error, setError] = useState('')
  const [checkingEmail, setCheckingEmail] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail.includes('@')) return setError('Escribe un correo válido.')
    if (password.length < 8) return setError('Usa al menos 8 caracteres.')
    if (mode === 'register' && password !== confirmPassword) return setError('Las contraseñas no coinciden. Vuelve a escribirla.')
    if (mode === 'register' && !acceptedTerms) return setError('Acepta los Términos y la Política de privacidad para continuar.')
    const credentials = { email: normalizedEmail, password, acceptedTerms: mode === 'register' && acceptedTerms }
    if (mode === 'login') return onLogin(credentials)
    setCheckingEmail(true)
    try {
      const response = await apiRequest<{ data: { available: boolean; resumeRegistration?: boolean } }>('/api/auth/check-email', { method: 'POST', body: JSON.stringify({ email: normalizedEmail }) })
      if (!response.data.available) {
        if (response.data.resumeRegistration) return onLogin(credentials)
        return setError('Este correo ya está registrado. Inicia sesión para continuar.')
      }
      await apiRequest('/api/auth/draft', { method: 'POST', body: JSON.stringify({ ...credentials, draft: { step: 0 } }) })
      onRegister(credentials)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo validar el correo.')
    } finally {
      setCheckingEmail(false)
    }
  }
  return (
    <main className="form-screen">
      <section className="auth-hero">
        <img src="/auth-hero.webp" alt="Persona adulta sonriendo" loading="eager" fetchPriority="high" decoding="async" onError={fallbackImageToPng} />
        <div className="auth-hero__shade" />
        <header className="simple-header"><Brand compact /><span className="age-pill"><ShieldCheck size={13} /> +18</span></header>
      </section>
      <section className="form-card">
        <div className="segmented">
          <button type="button" className={mode === 'register' ? 'is-active' : ''} onClick={() => { setMode('register'); setAcceptedTerms(false); setConfirmPassword(''); setError('') }}>Crear cuenta</button>
          <button type="button" className={mode === 'login' ? 'is-active' : ''} onClick={() => { setMode('login'); setAcceptedTerms(false); setConfirmPassword(''); setError('') }}>Iniciar sesión</button>
        </div>
        <div className="form-heading"><h2>{mode === 'register' ? 'Comienza con tu correo y crea una nueva contraseña' : 'Qué gusto verte'}</h2></div>
        <form className="form-stack" onSubmit={submit}>
          <label className="field-label">Correo electrónico<input className="text-input" type="email" value={email} onChange={(event) => { setEmail(event.target.value); if (error) setError('') }} placeholder="tu@correo.com" /></label>
          <label className="field-label">Contraseña<span className="password-field"><input className="text-input" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(event) => { setPassword(event.target.value); if (error) setError('') }} placeholder="Mínimo 8 caracteres" /><button type="button" className="password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>
          {mode === 'register' && <label className="field-label">Confirmar contraseña<span className="password-field"><input className="text-input" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(event) => { setConfirmPassword(event.target.value); if (error) setError('') }} placeholder="Escríbela otra vez" /></span>{confirmPassword && confirmPassword !== password && <small className="field-hint field-hint--error">Todavía no coincide con la contraseña.</small>}{confirmPassword && confirmPassword === password && <small className="field-hint">Las contraseñas coinciden.</small>}</label>}
          {mode === 'register' && <label className="consent-check auth-consent"><input type="checkbox" checked={acceptedTerms} onChange={(event) => { setAcceptedTerms(event.target.checked); if (error) setError('') }} /><span>He leído y acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer">Términos y condiciones</a> y la <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de privacidad</a>.</span></label>}
          {error && <p className="form-error">{error}</p>}
          <button className="button button--primary button--wide" type="submit" disabled={checkingEmail}>{checkingEmail ? 'Validando correo…' : mode === 'register' ? 'Continuar' : 'Entrar'} {!checkingEmail && <ArrowRight size={18} />}</button>
        </form>
        <div className="auth-footnote"><ShieldCheck size={15} /><span>Tu correo y tu contraseña no se muestran a otros usuarios. Si dejas el registro a medias, inicia sesión con los mismos datos para retomarlo.</span></div>
      </section>
    </main>
  )
}

function Setup({ credentials, registrationDraft, onComplete }: { credentials: AuthCredentials; registrationDraft: RegistrationDraft | null; onComplete: (user: BackendUser, offer?: Offer | null) => void }) {
  const totalSteps = 5
  const [step, setStep] = useState(Math.min(registrationDraft?.step ?? 0, 3))
  const [role, setRole] = useState<'man' | 'woman'>(registrationDraft?.role ?? 'woman')
  const [profileIdentity, setProfileIdentity] = useState<ProfileIdentity | ''>(registrationDraft?.profileIdentity ?? '')
  const [name, setName] = useState(registrationDraft?.name ?? '')
  const [age, setAge] = useState(registrationDraft?.age ? String(registrationDraft.age) : '')
  const [city, setCity] = useState(registrationDraft?.city ?? '')
  const [bio, setBio] = useState(registrationDraft?.bio ?? '')
  const [occupation, setOccupation] = useState(registrationDraft?.occupation ?? '')
  const [salary, setSalary] = useState(registrationDraft?.salary ?? '')
  const [ageConfirmed, setAgeConfirmed] = useState(registrationDraft?.ageConfirmed ?? false)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [registered, setRegistered] = useState<BackendUser | null>(null)
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files])
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])
  const chooseProfileIdentity = (identity: ProfileIdentity) => {
    setProfileIdentity(identity)
    setRole(identity === 'man' ? 'man' : 'woman')
  }
  const pickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? [])
    if (!selected.length) return
    if (selected.some((file) => !file.type.toLowerCase().startsWith('image/') && !imageFileNamePattern.test(file.name))) {
      setError('Solo puedes seleccionar imágenes.')
      event.currentTarget.value = ''
      return
    }
    if (files.length + selected.length > 3) {
      setError(`Solo necesitas 3 fotos. Te faltan ${3 - files.length}.`)
      event.currentTarget.value = ''
      return
    }
    setFiles((current) => [...current, ...selected])
    setError('')
    event.currentTarget.value = ''
  }
  const validateStep = () => {
    const numericAge = Number(age)
    if (step === 0 && !profileIdentity) return 'Elige el perfil que mejor te represente.'
    if (step === 1 && (!age.trim() || !Number.isInteger(numericAge) || numericAge < 18 || numericAge > 99 || !name.trim() || !city.trim())) return 'Completa tu nombre o apodo, edad y selecciona una ciudad de México. La edad debe estar entre 18 y 99 años.'
    if (step === 1 && role === 'man' && (!occupation.trim() || !salary.trim())) return 'Completa tu ocupación y tu salario.'
    if (step === 2 && !ageConfirmed) return 'Confirma que tienes 18 años o más para continuar.'
    if (step === 3 && files.length !== 3) return 'Sube exactamente 3 fotos para continuar.'
    return ''
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('')
    const stepError = validateStep()
    const saveDraft = (nextStep: number) => apiRequest('/api/auth/draft', { method: 'POST', body: JSON.stringify({ ...credentials, draft: { step: nextStep, role, profileIdentity, name, age, city, bio, ageConfirmed, occupation, salary } }) })
    if (step < totalSteps - 1) {
      if (stepError) return setError(stepError)
      setBusy(true)
      try { await saveDraft(step + 1); setStep((value) => value + 1) }
      catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar tu avance.') }
      finally { setBusy(false) }
      return
    }
    if (stepError) return setError(stepError)
    setBusy(true)
    try {
      if (!registered) await saveDraft(step)
      const user = registered ?? (await apiRequest<{ data: { user: BackendUser } }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ ...credentials, role, profileIdentity, name, age: Number(age), country: 'México', city, bio, ageConfirmed, occupation, salary }) })).data.user
      if (!registered) setRegistered(user)
      const form = new FormData(); files.forEach((file) => form.append('photos', file))
      await apiRequest('/api/profile/photos', { method: 'POST', body: form })
      const me = await apiRequest<{ data: { user: BackendUser }; offer?: Offer | null }>('/api/auth/me')
      onComplete(me.data.user, me.offer)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo completar el registro.') } finally { setBusy(false) }
  }
  const goBack = () => { if (busy) return; setError(''); setStep((value) => Math.max(0, value - 1)) }
  return <main className="form-screen setup-screen"><header className="setup-header"><button type="button" className={step === 0 ? 'icon-button setup-back is-hidden' : 'icon-button setup-back'} onClick={goBack} disabled={step === 0} aria-label="Paso anterior"><ArrowLeft size={19} /></button><Brand compact /><span className="step-label">Paso {step + 1} de {totalSteps}</span></header><div className="setup-progress" aria-label={`Progreso: paso ${step + 1} de ${totalSteps}`}>{Array.from({ length: totalSteps }).map((_, index) => <span className={index <= step ? 'is-active' : ''} key={index} />)}</div><form className="setup-flow" onSubmit={submit}><div className="setup-body">
    {step === 0 && <section className="setup-step setup-step--role"><span className="eyebrow"><Heart size={14} /> Tu perfil comienza aquí</span><h1>Elige el perfil que mejor te represente</h1><p>Selecciona la opción que prefieras para continuar.</p><div className="role-grid"><button type="button" className={profileIdentity === 'woman' ? 'role-choice is-active' : 'role-choice'} onClick={() => chooseProfileIdentity('woman')}><Heart size={22} /><b>Soy mujer</b></button><button type="button" className={profileIdentity === 'man' ? 'role-choice is-active' : 'role-choice'} onClick={() => chooseProfileIdentity('man')}><BadgeCheck size={22} /><b>Soy hombre</b></button><button type="button" className={profileIdentity === 'prefer-not-to-say' ? 'role-choice is-active' : 'role-choice'} onClick={() => chooseProfileIdentity('prefer-not-to-say')}><UserRound size={22} /><b>Prefiero no decirlo</b></button></div></section>}
    {step === 1 && <section className="setup-step"><span className="eyebrow"><UserRound size={14} /> Paso 2 · Datos básicos</span><h1>Lo esencial sobre ti.</h1><p>Estos datos ayudan a presentar tu perfil de forma clara.</p><div className="setup-fields two-col"><label className="field-label">Nombre o apodo<input className="text-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Cómo te llamamos" /></label><label className="field-label">Edad<input className="text-input" type="number" min="18" max="99" value={age} onChange={(event) => { setAge(event.target.value); setAgeConfirmed(false) }} placeholder="18+" /></label></div><div className="setup-fields"><div className="field-label">Ciudad en México<MexicanCitySelect value={city} onChange={setCity} /></div></div>{role === 'man' && <><div className="setup-fields two-col"><label className="field-label">Ocupación<input className="text-input" value={occupation} onChange={(event) => setOccupation(event.target.value)} placeholder="Tu trabajo" /></label><label className="field-label">Salario mensual<MxnSalaryInput value={salary} onChange={setSalary} /></label></div></>}</section>}
    {step === 2 && <section className="setup-step setup-step--age"><span className="eyebrow"><ShieldCheck size={14} /> Paso 3 · Confirmación de edad</span><h1>Confirma que tienes 18 años o más.</h1><p>Sugar es exclusivamente para personas adultas. La edad que indicaste en tu perfil debe ser verdadera.</p><div className="age-confirm-card"><ShieldCheck size={30} aria-hidden="true" /><b>Tu edad declarada: {age || '—'}</b><span>Este paso registra tu declaración; no solicita identificación oficial ni realiza una comprobación biométrica.</span></div><label className="consent-check age-confirm-check"><input type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} /><span>Declaro que tengo 18 años o más, que la edad de mi perfil es correcta y que no soy menor de edad.</span></label></section>}
    {step === 3 && <section className="setup-step setup-step--photos"><span className="eyebrow"><ImagePlus size={14} /> Paso 4 · Tus fotos</span><h1>Muéstrate tal como eres.</h1><p>Agrega 3 fotos reales para que las personas conozcan tu energía.</p><div className="photo-upload"><div className="photo-grid">{previews.map((preview, index) => <img key={preview} src={preview} alt={`Foto ${index + 1}`} />)}{Array.from({ length: 3 - previews.length }).map((_, index) => <label className="photo-slot" key={`slot-${index}`}><ImagePlus size={24} /><span>Foto {previews.length + index + 1}</span><input type="file" accept="image/*" multiple onChange={pickFiles} /></label>)}</div></div></section>}
    {step === 4 && <section className="setup-step setup-step--profile"><span className="eyebrow"><Sparkles size={14} /> Paso 5 · Tu historia</span><h1>Haz que te conozcan.</h1><p>Una frase auténtica puede iniciar una gran conversación.</p><label className="field-label">Sobre ti <small className="optional">Opcional</small><textarea className="text-input text-area" value={bio} onChange={(event) => setBio(event.target.value)} placeholder="Lo que te gustaría compartir..." /></label></section>}
    </div>
    {error && <p className="form-error setup-error">{error}</p>}<div className="setup-actions">{step > 0 && <button type="button" className="outline-button" onClick={goBack} disabled={busy}><ArrowLeft size={16} /> Atrás</button>}<button className="button button--primary" type="submit" disabled={busy}>{busy ? 'Guardando tu perfil…' : step === totalSteps - 1 ? 'Completar registro' : 'Continuar'} {step === totalSteps - 1 ? <Check size={18} /> : <ArrowRight size={18} />}</button></div></form></main>
}

function OfferModal({ offer, onClose, onUserUpdated }: { offer: Offer; onClose: () => void; onUserUpdated: (user: BackendUser) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const buy = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await apiRequest<{ data?: { active?: boolean; checkoutUrl?: string } }>('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ paymentMethod: 'card', platform: checkoutClient(), ...(premium ? { plan: 'premium_gifts' } : {}) }) })
      if (response.data?.active) {
        const account = await apiRequest<{ data: { user: BackendUser } }>('/api/auth/me')
        onUserUpdated(account.data.user)
        onClose()
      } else if (response.data?.checkoutUrl) await openStripeCheckout(response.data.checkoutUrl)
      else setError('No se pudo abrir el checkout de Stripe.')
    } catch (caught) { setError(caught instanceof ApiError ? `${caught.message}${caught.payload.requestId ? ` Código: ${caught.payload.requestId.slice(0, 8)}` : ''}` : 'No se pudo iniciar el pago.') }
    finally { setBusy(false) }
  }

  const premium = offer.kind === 'premium_gifts'
  const period = offer.billingPeriod ?? (premium ? 'mes' : 'semana')
  return createPortal(<div className="overlay overlay--offer"><section className="offer-modal" role="dialog" aria-modal="true" aria-labelledby="offer-title">
    <button className="modal-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button>
    <div className="offer-modal__hero"><div className="offer-icon"><Sparkles size={22} /></div><span className="offer-modal__badge">{premium ? 'SUGAR PREMIUM' : 'PAQUETE SEMANAL'}</span><h2 id="offer-title">{premium ? 'Sugar Premium' : 'Paquete semanal'}</h2><p>{offer.message || `Paga solo $${offer.launchPriceMxn} MXN por ${period}.`}</p></div>
    <div className="offer-price">{offer.regularPriceMxn > offer.launchPriceMxn && <s>${offer.regularPriceMxn}</s>}<strong>${offer.launchPriceMxn}</strong><span>MXN / {period}</span></div>
    <div className="offer-benefits"><span><Check size={15} /> {premium ? 'Chat y perfiles ilimitados por 30 días' : 'Chat y todos los perfiles por 7 días'}</span><span><Check size={15} /> {premium ? 'Regalos y compartir o recibir WhatsApp y teléfono' : 'Se renueva cada semana · cancela cuando quieras'}</span></div>
    <div className="payment-methods"><button type="button" className="is-active" disabled><CreditCard size={16} /> Pago con tarjeta</button></div>
    {error && <p className="form-error">{error}</p>}
    <button className="button button--primary button--wide" onClick={() => void buy()} disabled={busy}>{busy ? 'Abriendo Stripe…' : 'Continuar al pago'} <ArrowRight size={18} /></button>
    <button className="text-button" onClick={onClose} disabled={busy}>Ahora no</button>
  </section></div>, document.body)
}

function PaymentReturnModal({ result, sessionId, onClose, onUserUpdated }: { result: 'success' | 'cancelled'; sessionId: string | null; onClose: (confirmed: boolean) => void; onUserUpdated: (user: BackendUser) => void }) {
  const [status, setStatus] = useState<'checking' | 'active' | 'pending'>(result === 'cancelled' ? 'pending' : 'checking')
  const [checking, setChecking] = useState(false)
  const refresh = useCallback(async () => {
    const billingStatusUrl = sessionId
      ? `/api/billing/status?session_id=${encodeURIComponent(sessionId)}`
      : '/api/billing/status'
    const payment = await apiRequest<{ data: { paid: boolean } }>(billingStatusUrl)
    const response = await apiRequest<{ data: { user: BackendUser } | null }>('/api/auth/me')
    const latest = response.data?.user
    if (latest) {
      onUserUpdated(latest)
    }
    return payment.data.paid
  }, [onUserUpdated, sessionId])

  useEffect(() => {
    if (result !== 'success') return
    let cancelled = false
    let attempts = 0
    let timer: number | undefined
    const poll = async () => {
      try {
        const active = await refresh()
        if (cancelled) return
        if (active) { setStatus('active'); return }
      } catch { if (cancelled) return }
      attempts += 1
      if (attempts >= 15) { setStatus('pending'); return }
      timer = window.setTimeout(() => void poll(), 2000)
    }
    void poll()
    return () => { cancelled = true; if (timer) window.clearTimeout(timer) }
  }, [refresh, result])

  useEffect(() => {
    if (status !== 'active') return
    const timer = window.setTimeout(() => onClose(true), 700)
    return () => window.clearTimeout(timer)
  }, [onClose, status])

  const checkAgain = async () => {
    setChecking(true)
    try { setStatus(await refresh() ? 'active' : 'pending') }
    catch { setStatus('pending') }
    finally { setChecking(false) }
  }
  const title = result === 'cancelled' ? 'Pago cancelado' : status === 'active' ? 'Cuenta activada' : status === 'pending' ? 'Pago aún sin confirmar' : 'Confirmando tu pago'
  const message = result === 'cancelled'
    ? 'No se realizó el cobro y tu cuenta sigue sin activar. Puedes volver a intentarlo cuando quieras.'
    : status === 'active'
      ? 'Stripe confirmó el pago. Ya puedes usar las funciones incluidas en tu plan.'
      : status === 'pending'
        ? 'El servidor aún no puede verificar el pago con Stripe. No vuelvas a pagar todavía; comprueba de nuevo en un momento. Si el cobro aparece en tu cuenta y sigue igual, contacta a soporte.'
        : 'Estamos comprobando con el servidor que Stripe haya confirmado el pago.'

  return createPortal(<div className="overlay overlay--offer"><section className={result === 'cancelled' ? 'offer-modal payment-success payment-return--cancelled' : 'offer-modal payment-success'} role="dialog" aria-modal="true" aria-labelledby="payment-return-title">
    <div className="payment-success__icon">{result === 'cancelled' ? <X size={26} /> : status === 'checking' ? <SugarLoader compact /> : status === 'active' ? <Check size={26} /> : <CreditCard size={25} />}</div>
    <span className="offer-modal__badge">{result === 'cancelled' ? 'CHECKOUT DE STRIPE' : status === 'active' ? 'PAGO CONFIRMADO' : 'VERIFICACIÓN DE PAGO'}</span>
    <h2 id="payment-return-title">{title}</h2><p>{message}</p>
    {result === 'success' && status !== 'active' && <button className="outline-button" onClick={() => void checkAgain()} disabled={checking}>{checking ? 'Comprobando…' : 'Comprobar de nuevo'}</button>}
    <button className="button button--primary button--wide" onClick={() => onClose(status === 'active')}>{status === 'active' ? 'Continuar' : 'Volver a la app'} <ArrowRight size={18} /></button>
  </section></div>, document.body)
}



function Discover({ accessStatus, onMatch, onProfile }: { accessStatus?: string; onMatch: (candidate: BackendUser) => void; onProfile: () => void }) {
  // La baraja funciona como una cola: profiles[0] es la tarjeta visible.
  const [profiles, setProfiles] = useState<BackendUser[]>([])
  const [loading, setLoading] = useState(true)
  const [refilling, setRefilling] = useState(false)
  const [exhausted, setExhausted] = useState(false)
  const [error, setError] = useState('')
  const [needsProfile, setNeedsProfile] = useState(false)
  const [membershipOffer, setMembershipOffer] = useState<Offer | null>(null)
  const [drag, setDrag] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [reviewMessage, setReviewMessage] = useState('')
  const [safetyTarget, setSafetyTarget] = useState<BackendUser | null>(null)
  const [profileDetailOpen, setProfileDetailOpen] = useState(false)
  const [detailPhotoIndex, setDetailPhotoIndex] = useState(0)
  const [likedPrompt, setLikedPrompt] = useState<BackendUser | null>(null)
  const [chatRequestTarget, setChatRequestTarget] = useState<BackendUser | null>(null)
  const [notice, setNotice] = useState('')
  const pointerStart = useRef<{ x: number; y: number; pointerId: number; element: HTMLElement; horizontal: boolean } | null>(null)
  const leavingRef = useRef(false)
  const swipeTimer = useRef<number | null>(null)
  const swipeCompletion = useRef<(() => void) | null>(null)
  const dragFrame = useRef<number | null>(null)
  const requestSeq = useRef(0)
  const inFlight = useRef(false)
  const recentIds = useRef<string[]>([])
  const pendingDecisions = useRef(new Set<Promise<unknown>>())
  const likedPromptTimer = useRef<number | null>(null)
  const profilesRef = useRef<BackendUser[]>([])
  useEffect(() => { profilesRef.current = profiles }, [profiles])

  useEffect(() => () => {
    if (swipeTimer.current !== null) window.clearTimeout(swipeTimer.current)
    if (dragFrame.current !== null) window.cancelAnimationFrame(dragFrame.current)
    if (likedPromptTimer.current !== null) window.clearTimeout(likedPromptTimer.current)
    leavingRef.current = false
    swipeCompletion.current = null
    requestSeq.current += 1
  }, [])

  /**
   * Carga perfiles. initial = reemplaza la baraja; si no, agrega al final sin vaciar la pantalla.
   * Cada petición tiene un número: solo la más reciente actualiza el estado, y siempre se
   * apagan los indicadores de carga, así la pantalla no puede quedarse cargando para siempre.
   */
  const loadProfiles = useCallback(async (initial: boolean) => {
    if (inFlight.current && !initial) return
    const seq = ++requestSeq.current
    inFlight.current = true
    if (initial) setLoading(true)
    else setRefilling(true)
    try {
      // Espera a que se guarden los últimos swipes para que el servidor no devuelva esos perfiles otra vez.
      if (pendingDecisions.current.size) await Promise.allSettled([...pendingDecisions.current])
      const exclude = recentIds.current.slice(-50).join(',')
      const response = await apiRequest<{ data: BackendUser[] }>(`/api/discover${exclude ? `?exclude=${encodeURIComponent(exclude)}` : ''}`)
      if (seq !== requestSeq.current) return
      setError('')
      setNeedsProfile(false)
      setReviewMessage('')
      setMembershipOffer(null)
      if (initial) {
        setProfiles(response.data)
        setExhausted(response.data.length === 0)
      } else {
        const queued = new Set(profilesRef.current.map((profile) => profile.id))
        const fresh = response.data.filter((profile) => !queued.has(profile.id))
        if (fresh.length) setProfiles((queue) => { const ids = new Set(queue.map((profile) => profile.id)); return [...queue, ...fresh.filter((profile) => !ids.has(profile.id))] })
        // Si el servidor no trajo nada nuevo, no se vuelve a pedir hasta que la baraja se vacíe.
        setExhausted(fresh.length === 0)
      }
    } catch (caught) {
      if (seq !== requestSeq.current) return
      if (caught instanceof ApiError && caught.status === 402) { setProfiles([]); setMembershipOffer(caught.payload.offer ?? null) }
      else if (caught instanceof ApiError && caught.status === 400 && caught.payload.error === 'PHOTOS_PENDING_REVIEW') setReviewMessage(caught.payload.message ?? 'Tus fotos están en revisión.')
      else if (caught instanceof ApiError && caught.status === 400 && caught.payload.error === 'PROFILE_INCOMPLETE') setNeedsProfile(true)
      else { setError(caught instanceof ApiError ? caught.message : 'No pudimos cargar perfiles.'); setExhausted(true) }
    } finally {
      if (seq === requestSeq.current) {
        inFlight.current = false
        setLoading(false)
        setRefilling(false)
      }
    }
  }, [])

  useEffect(() => { void loadProfiles(true) }, [accessStatus, loadProfiles])

  // Precarga: cuando quedan 2 tarjetas o menos se piden más sin vaciar la pantalla.
  // Si la baraja se vacía, se pide de nuevo aunque la última respuesta no haya traído nada nuevo.
  useEffect(() => {
    if (loading || refilling || membershipOffer || needsProfile || reviewMessage) return
    if (profiles.length === 0 && exhausted) return
    if (profiles.length > 2 || (exhausted && profiles.length > 0)) return
    void loadProfiles(false)
  }, [exhausted, loadProfiles, loading, membershipOffer, needsProfile, profiles.length, refilling, reviewMessage])

  const advance = () => {
    const [seen, ...rest] = profilesRef.current
    if (seen) recentIds.current = [...recentIds.current.filter((id) => id !== seen.id), seen.id].slice(-60)
    profilesRef.current = rest
    setProfiles(rest)
    // Al vaciarse la baraja se permite volver a pedir perfiles (reciclados al azar si hace falta).
    if (rest.length === 0) setExhausted(false)
  }

  const current = profiles[0]
  const next = profiles[1]
  const detailPhotos = current?.photos?.filter((photo) => photo.url).map((photo) => photo.url) ?? []
  const rotation = Math.max(-14, Math.min(14, drag.x / 12))

  useEffect(() => {
    if (!profileDetailOpen) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setProfileDetailOpen(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [profileDetailOpen])

  const showLikedPrompt = (candidate: BackendUser) => {
    if (likedPromptTimer.current !== null) window.clearTimeout(likedPromptTimer.current)
    setLikedPrompt(candidate)
    likedPromptTimer.current = window.setTimeout(() => setLikedPrompt(null), 12000)
  }

  const decide = (action: 'like' | 'pass', candidate: BackendUser) => {
    const request = (async () => {
      try {
        const response = await apiRequest<{ data: { matched: boolean; canSendChatRequest?: boolean; offer?: Offer } }>('/api/swipes', { method: 'POST', body: JSON.stringify({ targetUserId: candidate.id, action }) })
        if (response.data.matched) onMatch(candidate)
        else if (action === 'like' && response.data.canSendChatRequest) showLikedPrompt(candidate)
        if (response.data.offer) {
          setMembershipOffer(response.data.offer)
          window.dispatchEvent(new CustomEvent<Offer>('dibot:payment-required', { detail: response.data.offer }))
        }
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 402) setMembershipOffer(caught.payload.offer ?? null)
        else setError(caught instanceof ApiError ? caught.message : 'No se pudo registrar tu decisión.')
      }
    })()
    pendingDecisions.current.add(request)
    void request.finally(() => pendingDecisions.current.delete(request))
  }

  const animateDecision = (action: 'like' | 'pass') => {
    if (!current || leavingRef.current) return
    const direction = action === 'like' ? 1 : -1
    leavingRef.current = true
    setLeaving(true)
    setDragging(false)
    const cardWidth = document.querySelector<HTMLElement>('.profile-card--front')?.offsetWidth ?? 420
    setDrag({ x: direction * Math.max(window.innerWidth, cardWidth) * 1.15, y: -20 })
    const candidate = current
    const complete = () => {
      if (!leavingRef.current) return
      leavingRef.current = false
      if (swipeTimer.current !== null) window.clearTimeout(swipeTimer.current)
      swipeTimer.current = null
      swipeCompletion.current = null
      advance()
      setDrag({ x: 0, y: 0 })
      setLeaving(false)
      decide(action, candidate)
    }
    swipeCompletion.current = complete
    swipeTimer.current = window.setTimeout(complete, 360)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (leavingRef.current) return
    if ((event.target as HTMLElement).closest('button')) return
    pointerStart.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, element: event.currentTarget, horizontal: false }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!pointerStart.current || leaving) return
    const start = pointerStart.current
    const deltaX = event.clientX - start.x
    const deltaY = event.clientY - start.y
    if (!start.horizontal) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 7) return
      if (Math.abs(deltaY) >= Math.abs(deltaX)) { pointerStart.current = null; return }
      start.horizontal = true
      start.element.setPointerCapture(start.pointerId)
      setDragging(true)
    }
    const nextDrag = { x: deltaX, y: Math.max(-22, Math.min(22, deltaY * .12)) }
    if (dragFrame.current !== null) window.cancelAnimationFrame(dragFrame.current)
    dragFrame.current = window.requestAnimationFrame(() => { setDrag(nextDrag); dragFrame.current = null })
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!pointerStart.current) return
    const start = pointerStart.current
    const deltaX = event.clientX - start.x
    pointerStart.current = null
    if (dragFrame.current !== null) { window.cancelAnimationFrame(dragFrame.current); dragFrame.current = null }
    if (!start.horizontal) return
    if (Math.abs(deltaX) > 90) animateDecision(deltaX > 0 ? 'like' : 'pass')
    else {
      setDragging(false)
      setDrag({ x: 0, y: 0 })
    }
  }

  const onPointerCancel = () => {
    if (!pointerStart.current) return
    pointerStart.current = null
    if (dragFrame.current !== null) { window.cancelAnimationFrame(dragFrame.current); dragFrame.current = null }
    setDragging(false)
    setDrag({ x: 0, y: 0 })
  }

  if (loading) return <Loading />
  return <section className="screen discover-screen">
    <header className="screen-header"><div><span className="eyebrow"><Compass size={14} /> Descubrir</span><h1>Conexiones para ti</h1></div><button className="icon-button" aria-label="Abrir mi perfil" onClick={onProfile}><UserRound size={19} /></button></header>
    {error && <p className="form-error">{error}</p>}
    {membershipOffer ? <div className="empty-card empty-card--profile"><div className="empty-card__icon"><Sparkles size={27} /></div><h2>Activa el pase de 7 días</h2><p>Ve más perfiles y chatea sin límites por $49.00 MXN a la semana. Cancela cuando quieras.</p><button className="button button--primary" onClick={() => window.dispatchEvent(new CustomEvent<Offer>('dibot:payment-required', { detail: membershipOffer }))}>Ver pase <ArrowRight size={17} /></button></div> : needsProfile ? <div className="empty-card empty-card--profile"><div className="empty-card__icon"><ImagePlus size={27} /></div><h2>Completa tu perfil</h2><p>Agrega tus 3 fotos para comenzar a descubrir conexiones.</p><button className="button button--primary" onClick={onProfile}>Completar perfil <ArrowRight size={17} /></button></div> : reviewMessage ? <div className="empty-card empty-card--profile"><div className="empty-card__icon"><ShieldCheck size={27} /></div><h2>Tus fotos están en revisión</h2><p>{reviewMessage}</p></div> : current ? <>
      <div className="swipe-deck" aria-label="Perfiles para descubrir">
        {next && <article className="profile-card profile-card--back" aria-hidden="true"><img src={photoFor(next)} alt="" /></article>}
        <article key={current.id} className={`profile-card profile-card--front ${dragging ? 'is-dragging' : ''} ${leaving ? 'is-leaving' : ''}`} style={{ transform: `translate3d(${drag.x}px, ${drag.y}px, 0) rotate(${rotation}deg)`, transition: dragging ? 'none' : undefined }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onTransitionEnd={(event) => { if (event.target === event.currentTarget && event.propertyName === 'transform') swipeCompletion.current?.() }} aria-label="Desliza para decidir">
          <img src={photoFor(current)} alt={`Perfil de ${current.name}`} draggable="false" /><div className="profile-gradient" />
          <div className="swipe-stamp swipe-stamp--like" style={{ opacity: drag.x > 0 ? Math.min(1, drag.x / 90) : 0 }}>ME GUSTA</div>
          <div className="swipe-stamp swipe-stamp--pass" style={{ opacity: drag.x < 0 ? Math.min(1, Math.abs(drag.x) / 90) : 0 }}>PASAR</div>
          <button type="button" className="profile-open-button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setDetailPhotoIndex(0); setProfileDetailOpen(true) }}><ImagePlus size={15} /> Ver perfil <ChevronRight size={15} /></button>
          <div className="profile-card__body"><div className="profile-name"><h2>{current.name}, {current.age}</h2><BadgeCheck size={19} /></div>{current.role === 'man' ? <><p><Briefcase size={14} /> {current.occupation || 'Cargo en la empresa'}</p><p><Wallet size={14} /> {current.salaryRange || 'Salario por confirmar'}</p></> : <p><MapPin size={14} /> {current.city}</p>}<p className="profile-bio">{current.bio || 'Busca una conexión auténtica.'}</p></div>
        </article>
      </div>
      <div className="decision-row"><button className="decision decision--pass" onClick={() => animateDecision('pass')} aria-label="Pasar" disabled={leaving}><X size={25} /></button><button className="decision decision--like" onClick={() => animateDecision('like')} aria-label="Me gusta" disabled={leaving}><Heart size={27} fill="currentColor" /></button></div>
      <p className="swipe-hint">Desliza la tarjeta para decidir</p>
      <button className="text-button safety-trigger" onClick={() => setSafetyTarget(current)}>Reportar o bloquear</button>
    </> : (refilling || loading) ? <Loading /> : <div className="discover-empty"><div className="discover-empty__visual"><span className="discover-empty__halo" /><img className="discover-empty__photo discover-empty__photo--back" src="/hero-man.webp" alt="" decoding="async" onError={fallbackImageToPng} /><img className="discover-empty__photo" src="/hero-woman.webp" alt="" decoding="async" onError={fallbackImageToPng} /><span className="discover-empty__spark">✦</span></div><div className="discover-empty__copy"><span className="empty-kicker">SIGUE DESCUBRIENDO</span><h2>Estamos buscando más perfiles</h2><p>Vuelve a intentarlo en un momento. Cada día se unen personas nuevas.</p></div><button className="button button--primary" onClick={() => { setError(''); void loadProfiles(true) }}>Buscar de nuevo <ArrowRight size={16} /></button><button className="text-button" onClick={onProfile}>Actualizar mi perfil</button></div>}
    {likedPrompt && !chatRequestTarget && <div className="liked-prompt" role="status"><img src={photoFor(likedPrompt)} alt="" /><span><b>Le diste me gusta a {likedPrompt.name}</b><small>¿Te gusta mucho? Envíale un mensaje.</small></span><button type="button" className="liked-prompt__action" onClick={() => { setChatRequestTarget(likedPrompt); setLikedPrompt(null) }}><Send size={15} /> Escribir</button><button type="button" className="liked-prompt__close" onClick={() => setLikedPrompt(null)} aria-label="Cerrar"><X size={15} /></button></div>}
    {notice && <div className="liked-prompt liked-prompt--notice" role="status"><Check size={16} /><span><b>{notice}</b></span><button type="button" className="liked-prompt__close" onClick={() => setNotice('')} aria-label="Cerrar"><X size={15} /></button></div>}
    {chatRequestTarget && <ChatRequestSheet target={chatRequestTarget} onClose={() => setChatRequestTarget(null)} onSent={(name) => { setChatRequestTarget(null); setNotice(`Solicitud enviada a ${name}. Te avisaremos cuando responda.`); window.setTimeout(() => setNotice(''), 5000) }} />}
    {profileDetailOpen && current && <ProfileDetailsModal profile={current} photos={detailPhotos.length ? detailPhotos : [photoFor(current)]} photoIndex={detailPhotoIndex} onPhotoChange={setDetailPhotoIndex} onClose={() => setProfileDetailOpen(false)} onPass={() => { setProfileDetailOpen(false); animateDecision('pass') }} onLike={() => { setProfileDetailOpen(false); animateDecision('like') }} />}
    {safetyTarget && <SafetyModal target={safetyTarget} onClose={() => setSafetyTarget(null)} onDone={() => { setSafetyTarget(null); advance() }} />}
  </section>
}

const chatRequestSuggestions = ['Hola, me encantó tu perfil. ¿Cómo va tu día?', 'Me gustaría conocerte mejor. ¿Qué planes te gustan?', 'Tu sonrisa me llamó la atención. ¿Platicamos?']

/** Solicitud de chat: un mensaje que la otra persona puede aceptar o ignorar antes del match. */
function ChatRequestSheet({ target, onClose, onSent }: { target: BackendUser; onClose: () => void; onSent: (name: string) => void }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (!body.trim() || busy) return
    setBusy(true); setError('')
    try {
      await apiRequest('/api/chat-requests', { method: 'POST', body: JSON.stringify({ targetUserId: target.id, body: body.trim() }) })
      onSent(target.name)
    } catch (caught) {
      // El 402 abre el modal de pago desde apiRequest; aquí solo se explica.
      if (caught instanceof ApiError && caught.status === 402) setError('Ya usaste tu mensaje gratis. Activa el pase para enviar más.')
      else setError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el mensaje.')
    } finally { setBusy(false) }
  }
  return createPortal(<div className="overlay overlay--sheet" onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <form className="gift-sheet chat-request-sheet" role="dialog" aria-modal="true" aria-labelledby="chat-request-title" onSubmit={(event) => void send(event)}>
      <span className="gift-sheet__handle" aria-hidden="true" />
      <header className="gift-sheet__header"><img src={photoFor(target)} alt="" /><div><span className="eyebrow"><Heart size={13} /> Te gusta mucho</span><h2 id="chat-request-title">Escríbele a {target.name}</h2></div><button type="button" className="gift-sheet__close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={18} /></button></header>
      <p className="chat-request-sheet__hint">Le llegará como solicitud de mensaje. Si la acepta, se convierte en match y pueden seguir conversando.</p>
      <div className="chat-request-sheet__chips">{chatRequestSuggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => setBody(suggestion)} disabled={busy}>{suggestion}</button>)}</div>
      <textarea className="text-input chat-request-sheet__input" value={body} onChange={(event) => setBody(event.target.value.slice(0, 1000))} placeholder={`Escribe algo para ${target.name}…`} rows={3} aria-label="Mensaje" disabled={busy} autoFocus />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button--primary button--wide" type="submit" disabled={busy || !body.trim()}>{busy ? 'Enviando…' : <>Enviar mensaje <Send size={16} /></>}</button>
      <button className="text-button" type="button" onClick={onClose} disabled={busy}>Ahora no</button>
    </form>
  </div>, document.body)
}

function ProfileDetailsModal({ profile, photos, photoIndex, onPhotoChange, onClose, onPass, onLike, onChat }: { profile: BackendUser; photos: string[]; photoIndex: number; onPhotoChange: (index: number) => void; onClose: () => void; onPass?: () => void; onLike?: () => void; onChat?: () => void }) {
  const currentPhoto = photos[photoIndex] ?? photos[0] ?? photoFor(profile)
  return createPortal(<div className="overlay overlay--profile-detail" onClick={onClose}>
    <section className="profile-detail" role="dialog" aria-modal="true" aria-labelledby="profile-detail-title" onClick={(event) => event.stopPropagation()}>
      <header className="profile-detail__header"><span className="eyebrow">Perfil</span><button className="icon-button" type="button" onClick={onClose} aria-label="Cerrar perfil"><X size={19} /></button></header>
      <div className="profile-detail__gallery">
        <img src={currentPhoto} alt={`Foto ${photoIndex + 1} de ${profile.name}`} />
        {photos.length > 1 && <>
          <div className="profile-detail__progress" aria-label={`Foto ${photoIndex + 1} de ${photos.length}`}>{photos.map((photo, index) => <span key={`${photo}-${index}`} className={index === photoIndex ? 'is-active' : ''} />)}</div>
          <button type="button" className="profile-detail__arrow profile-detail__arrow--previous" onClick={() => onPhotoChange((photoIndex - 1 + photos.length) % photos.length)} aria-label="Foto anterior"><ArrowLeft size={18} /></button>
          <button type="button" className="profile-detail__arrow profile-detail__arrow--next" onClick={() => onPhotoChange((photoIndex + 1) % photos.length)} aria-label="Foto siguiente"><ArrowRight size={18} /></button>
        </>}
      </div>
      <div className="profile-detail__content">
        <div><h2 id="profile-detail-title">{profile.name}, {profile.age}</h2><p className="profile-detail__location"><MapPin size={15} /> {profile.city}</p></div>
        {profile.role === 'man' && <div className="profile-detail__facts">{profile.occupation && <p><Briefcase size={16} /> {profile.occupation}</p>}{profile.salaryRange && <p><Wallet size={16} /> {profile.salaryRange}</p>}</div>}
        <section className="profile-detail__bio"><h3>Sobre {profile.name}</h3><p>{profile.bio || 'Busca una conexión auténtica.'}</p></section>
      </div>
      {onPass && onLike ? <footer className="profile-detail__actions"><button type="button" className="decision decision--pass" onClick={onPass} aria-label="Pasar"><X size={23} /></button><button type="button" className="decision decision--like" onClick={onLike} aria-label="Me gusta"><Heart size={25} fill="currentColor" /></button></footer>
        : onChat ? <footer className="profile-detail__actions profile-detail__actions--chat"><button type="button" className="button button--primary button--wide" onClick={onChat}><MessageCircle size={17} /> Enviar mensaje</button></footer> : null}
    </section>
  </div>, document.body)
}

function Matches({ onSelect, onDiscover, onMatch }: { onSelect: (match: Match) => void; onDiscover: () => void; onMatch: (candidate: BackendUser) => void }) {
  const [matches, setMatches] = useState<Match[]>([])
  const [likes, setLikes] = useState<LikedProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<LikedProfile | null>(null)
  const [detailPhoto, setDetailPhoto] = useState(0)
  const load = useCallback(async () => {
    const [matchList, likeList] = await Promise.allSettled([apiRequest<{ data: Match[] }>('/api/matches'), apiRequest<{ data: LikedProfile[] }>('/api/likes')])
    setMatches(matchList.status === 'fulfilled' ? matchList.value.data.filter((match) => (match.status ?? 'mutual') === 'mutual') : [])
    setLikes(likeList.status === 'fulfilled' ? likeList.value.data : [])
    setLoading(false)
  }, [])
  useEffect(() => {
    void load()
    void apiRequest('/api/notifications/read', { method: 'POST', body: JSON.stringify({ kinds: ['like', 'match'] }) }).then(() => window.dispatchEvent(new Event('sugar:notifications-changed'))).catch(() => undefined)
    // Se actualiza sola: nuevos matches, me gusta y mensajes aparecen sin recargar la app.
    const timer = window.setInterval(() => void load(), 15_000)
    const onChanged = () => void load()
    window.addEventListener('sugar:chats-changed', onChanged)
    return () => { window.clearInterval(timer); window.removeEventListener('sugar:chats-changed', onChanged) }
  }, [load])
  const [matchDetail, setMatchDetail] = useState<Match | null>(null)
  const [matchDetailPhoto, setMatchDetailPhoto] = useState(0)
  const respond = async (profile: LikedProfile, action: 'like' | 'pass') => {
    if (busyId) return
    setBusyId(profile.id); setError('')
    try {
      const response = await apiRequest<{ data: { matched: boolean } }>('/api/swipes', { method: 'POST', body: JSON.stringify({ targetUserId: profile.id, action }) })
      setLikes((current) => current.filter((item) => item.id !== profile.id))
      if (response.data.matched) { onMatch(profile); await load() }
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 402)) setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar tu respuesta.')
    } finally { setBusyId('') }
  }
  const detailPhotos = detail?.photos?.map((photo) => photo.url).filter(Boolean) ?? []
  return <section className="screen matches-screen"><PageTitle icon={<Heart size={14} />} eyebrow="Tu círculo" title="Matches" subtitle="Conexiones que también dijeron que sí." />
    {loading ? <Loading /> : <div className="matches-body">
      {error && <p className="form-error">{error}</p>}
      {likes.length > 0 && <section className="likes-section" aria-label="Personas a las que les gustas">
        <div className="likes-section__heading"><h2><Heart size={16} fill="currentColor" /> Les gustas</h2><span className="likes-section__count">{likes.length}</span></div>
        <p className="likes-section__hint">Dale me gusta de vuelta y será match al instante.</p>
        <div className="likes-strip">{likes.map((profile) => <article className="like-card" key={profile.id}>
          <button type="button" className="like-card__photo" onClick={() => { setDetail(profile); setDetailPhoto(0) }} aria-label={`Ver perfil de ${profile.name}`}><img src={photoFor(profile)} alt="" /><span className="like-card__name"><b>{profile.name}, {profile.age}</b><small><MapPin size={11} /> {profile.city}</small></span></button>
          <div className="like-card__actions"><button type="button" className="like-card__pass" onClick={() => void respond(profile, 'pass')} disabled={busyId === profile.id} aria-label={`Pasar a ${profile.name}`}><X size={18} /></button><button type="button" className="like-card__like" onClick={() => void respond(profile, 'like')} disabled={busyId === profile.id} aria-label={`Me gusta ${profile.name}`}><Heart size={18} fill="currentColor" /></button></div>
        </article>)}</div>
      </section>}
      {matches.length ? <div className="list-card">{matches.map((match) => <div className={(match.unread ?? 0) > 0 ? 'list-row list-row--split is-unread' : 'list-row list-row--split'} key={match.id}><button type="button" className="list-row__photo" onClick={() => { setMatchDetail(match); setMatchDetailPhoto(0) }} aria-label={`Ver perfil de ${match.user.name}`}><img src={photoFor(match.user)} alt={match.user.name} /></button><button type="button" className="list-row__main" onClick={() => onSelect(match)}><span><b>{match.user.name}, {match.user.age}</b><small>{match.lastMessage ? `${match.lastMessage.senderId === match.user.id ? '' : 'Tú: '}${match.lastMessage.body}` : <><MapPin size={12} /> {match.user.city}</>}</small></span>{(match.unread ?? 0) > 0 ? <i className="chat-unread-badge">{match.unread}</i> : <ChevronRight size={18} />}</button><button type="button" className="list-row__profile" onClick={() => { setMatchDetail(match); setMatchDetailPhoto(0) }}>Ver perfil</button></div>)}</div>
        : likes.length === 0 && <Empty title="Tu próxima conexión empieza aquí" text="Explora perfiles, conecta con alguien especial y los matches aparecerán en este espacio." icon={<Heart size={27} />} action={<button className="button button--primary" onClick={onDiscover}>Descubrir perfiles <ArrowRight size={16} /></button>} />}
    </div>}
    {detail && <ProfileDetailsModal profile={detail} photos={detailPhotos.length ? detailPhotos : [photoFor(detail)]} photoIndex={detailPhoto} onPhotoChange={setDetailPhoto} onClose={() => setDetail(null)} onPass={() => { const profile = detail; setDetail(null); void respond(profile, 'pass') }} onLike={() => { const profile = detail; setDetail(null); void respond(profile, 'like') }} />}
    {matchDetail && <ProfileDetailsModal profile={matchDetail.user} photos={matchDetail.user.photos?.map((photo) => photo.url).filter(Boolean).length ? matchDetail.user.photos!.map((photo) => photo.url).filter(Boolean) : [photoFor(matchDetail.user)]} photoIndex={matchDetailPhoto} onPhotoChange={setMatchDetailPhoto} onClose={() => setMatchDetail(null)} onChat={() => { const match = matchDetail; setMatchDetail(null); onSelect(match) }} />}
  </section>
}

function Chats({ user, selected, supportSelected, onBack, onSelect, onSupportSelect, onDiscover, onUserUpdated }: { user: BackendUser; selected: Match | null; supportSelected: boolean; onBack: () => void; onSelect?: (match: Match) => void; onSupportSelect?: () => void; onDiscover: () => void; onUserUpdated: (updated: BackendUser) => void }) {
  const [matches, setMatches] = useState<Match[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [messagesMatchId, setMessagesMatchId] = useState<string | null>(null)
  const [canSendMessage, setCanSendMessage] = useState(false)
  const [messageAccessLoaded, setMessageAccessLoaded] = useState(false)
  const [chatOffer, setChatOffer] = useState<Offer | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([])
  const [supportDraft, setSupportDraft] = useState('')
  const [supportSending, setSupportSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [safetyTarget, setSafetyTarget] = useState<BackendUser | null>(null)
  const [giftOpen, setGiftOpen] = useState(false)
  const [requestState, setRequestState] = useState<'incoming' | 'outgoing' | null>(selected?.direction ?? null)
  const [requestBusy, setRequestBusy] = useState(false)
  const catalog = useGiftCatalog()
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const supportEndRef = useRef<HTMLDivElement | null>(null)
  const selectedMatchId = selected?.id
  const [profileOpen, setProfileOpen] = useState(false)
  const [profilePhoto, setProfilePhoto] = useState(0)
  // Bandeja de chats: se actualiza sola cada 10 s y cuando llega un aviso (push o nuevo mensaje).
  const loadList = useCallback(async () => {
    try { setMatches((await apiRequest<{ data: Match[] }>('/api/matches')).data) } catch { /* se conserva la lista anterior */ } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    if (selectedMatchId || supportSelected) return
    void loadList()
    const timer = window.setInterval(() => void loadList(), 10_000)
    const onChanged = () => void loadList()
    window.addEventListener('sugar:chats-changed', onChanged)
    return () => { window.clearInterval(timer); window.removeEventListener('sugar:chats-changed', onChanged) }
  }, [loadList, selectedMatchId, supportSelected])
  // Conversación abierta: los mensajes nuevos aparecen solos (cada 5 s o al recibir un aviso).
  const knownMessageIds = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!selectedMatchId) return
    let cancelled = false
    knownMessageIds.current = new Set()
    setMessageAccessLoaded(false)
    setCanSendMessage(false)
    const fetchThread = async (initial: boolean) => {
      try {
        const response = await apiRequest<{ data: ChatMessage[]; canSendMessage?: boolean; direction?: 'incoming' | 'outgoing' | null }>(`/api/matches/${selectedMatchId}/messages`)
        if (cancelled) return
        const fresh = response.data.some((message) => !knownMessageIds.current.has(message.id))
        knownMessageIds.current = new Set(response.data.map((message) => message.id))
        if (initial || fresh) {
          setMessages(response.data); setMessagesMatchId(selectedMatchId)
          window.dispatchEvent(new Event('sugar:notifications-changed'))
        }
        setCanSendMessage(response.canSendMessage !== false); setRequestState(response.direction ?? null)
      } catch { if (!cancelled && initial) { setMessages([]); setCanSendMessage(true) } }
      finally { if (!cancelled && initial) setMessageAccessLoaded(true) }
    }
    void fetchThread(true)
    const timer = window.setInterval(() => void fetchThread(false), 5_000)
    const onChanged = () => void fetchThread(false)
    window.addEventListener('sugar:chats-changed', onChanged)
    return () => { cancelled = true; window.clearInterval(timer); window.removeEventListener('sugar:chats-changed', onChanged) }
  }, [selectedMatchId, user.id, user.status, user.plan, user.weeklyAccessUntil, user.premiumUntil])
  useEffect(() => { if (!supportSelected) return; apiRequest<{ data: SupportMessage[] }>(`/api/support/${user.id}/messages`).then((response) => setSupportMessages(response.data)).catch(() => setSupportMessages([])) }, [supportSelected, user.id])
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, messagesMatchId, selectedMatchId])
  useEffect(() => { supportEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [supportMessages, supportSelected])
  const visibleMessages = messagesMatchId === selectedMatchId ? messages : []
  const send = async () => {
    if (!selectedMatchId || !draft.trim() || sending) return
    setSending(true); setSendError('')
    try {
      const response = await apiRequest<{ data: ChatMessage & { offer?: Offer; canSendMessage?: boolean } }>(`/api/matches/${selectedMatchId}/messages`, { method: 'POST', body: JSON.stringify({ body: draft.trim() }) })
      setMessagesMatchId(selectedMatchId)
      knownMessageIds.current.add(response.data.id)
      setMessages((current) => [...current, response.data])
      setCanSendMessage(response.data.canSendMessage !== false)
      if (requestState === 'incoming') setRequestState(null)
      if (response.data.offer) window.dispatchEvent(new CustomEvent<Offer>('dibot:payment-required', { detail: response.data.offer }))
      setDraft('')
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && caught.payload.error === 'CHAT_REQUEST_PENDING') { setRequestState('outgoing'); setSendError('') }
      else if (caught instanceof ApiError && caught.status === 409 && caught.payload.error === 'CHAT_LIMIT_REACHED') { setCanSendMessage(false); setDraft(''); setSendError('') }
      else setSendError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el mensaje.')
    }
    finally { setSending(false) }
  }
  const respondRequest = async (decision: 'accept' | 'decline') => {
    if (!selectedMatchId || requestBusy) return
    if (decision === 'decline' && !window.confirm('¿Ignorar esta solicitud? La conversación desaparecerá de tus chats.')) return
    setRequestBusy(true); setSendError('')
    try {
      await apiRequest(`/api/matches/${selectedMatchId}/${decision}`, { method: 'POST' })
      if (decision === 'accept') {
        setRequestState(null)
        setMatches((current) => current.map((match) => match.id === selectedMatchId ? { ...match, status: 'mutual', direction: null } : match))
      } else {
        setMatches((current) => current.filter((match) => match.id !== selectedMatchId))
        onBack()
      }
    } catch (caught) { setSendError(caught instanceof ApiError ? caught.message : 'No se pudo responder la solicitud.') }
    finally { setRequestBusy(false) }
  }
  const sendSupport = async () => { if (!supportDraft.trim() || supportSending) return; setSupportSending(true); try { const response = await apiRequest<{ data: SupportMessage }>(`/api/support/${user.id}/messages`, { method: 'POST', body: JSON.stringify({ body: supportDraft.trim() }) }); setSupportMessages((current) => [...current, response.data]); setSupportDraft('') } catch { /* The chat remains usable if the request fails. */ } finally { setSupportSending(false) } }
  if (supportSelected) return <section className="chat-screen chat-screen--support"><header className="chat-header"><button className="icon-button" onClick={onBack} aria-label="Volver"><ArrowLeft size={19} /></button><div><b>Soporte Sugar</b><small><i className="live-dot" /> Estamos para ayudarte</small></div></header><div className="chat-profile chat-profile--support"><span className="support-avatar"><ShieldCheck size={21} /></span><span>Atención personalizada</span></div><div className="messages" aria-live="polite">{supportMessages.length ? supportMessages.map((message) => <div className={message.senderRole === 'user' ? 'message message--me' : 'message'} key={message.id}>{message.body}<small>{new Date(message.createdAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</small></div>) : <p className="chat-empty">Escribe a nuestro equipo y te responderemos aquí.</p>}<div ref={supportEndRef} /></div><form className="composer" onSubmit={(event) => { event.preventDefault(); void sendSupport() }}><input value={supportDraft} onChange={(event) => setSupportDraft(event.target.value)} placeholder="Escribe a soporte…" aria-label="Mensaje para soporte" /><button className="send-button" type="submit" disabled={supportSending || !supportDraft.trim()} aria-label="Enviar">{supportSending ? <span className="send-spinner" aria-hidden="true" /> : <Send size={17} />}</button></form></section>
  if (selected) return <section className="chat-screen"><header className="chat-header"><button className="icon-button" onClick={onBack} aria-label="Volver"><ArrowLeft size={19} /></button><button type="button" className="chat-header__person" onClick={() => { setProfilePhoto(0); setProfileOpen(true) }} aria-label={`Ver perfil de ${selected.user.name}`}><b>{selected.user.name}</b><small><i className="live-dot" /> Toca para ver su perfil</small></button><button className="text-button chat-safety" onClick={() => setSafetyTarget(selected.user)}>Seguridad</button></header><button type="button" className="chat-profile chat-profile--button" onClick={() => { setProfilePhoto(0); setProfileOpen(true) }}><img src={photoFor(selected.user)} alt={selected.user.name} /><span>{selected.user.name}, {selected.user.age}</span><span className="chat-profile__open">Ver perfil y fotos <ChevronRight size={14} /></span></button><div className="messages" aria-live="polite">{visibleMessages.length ? visibleMessages.map((message) => message.kind === 'gift' ? <GiftBubble key={message.id} message={message} gift={catalog.find((item) => item.id === message.giftId)} mine={message.senderId !== selected.user.id} partnerName={selected.user.name} /> : <div className={message.senderId === selected.user.id ? 'message' : 'message message--me'} key={message.id}>{message.body}<small>{new Date(message.createdAt).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</small></div>) : <p className="chat-empty">Escribe el primer mensaje y empieza la conversación.</p>}<div ref={messagesEndRef} /></div>{requestState === 'incoming' && messageAccessLoaded && <div className="chat-request-banner"><p><b>{selected.user.name} quiere conversar contigo.</b> Acepta para hacer match o responde directamente.</p><div><button type="button" className="button button--primary" onClick={() => void respondRequest('accept')} disabled={requestBusy}><Check size={16} /> Aceptar</button><button type="button" className="outline-button" onClick={() => void respondRequest('decline')} disabled={requestBusy}>Ignorar</button></div></div>}{sendError && <p className="form-error">{sendError}</p>}{requestState === 'outgoing' && messageAccessLoaded ? <div className="chat-limit chat-limit--pending"><p>Tu solicitud fue enviada a {selected.user.name}. Te avisaremos cuando la acepte para que sigan conversando.</p></div> : !canSendMessage && messageAccessLoaded ? <div className="chat-limit"><p>Tu primer mensaje ya fue enviado. Activa el Paquete semanal para seguir conversando sin límites.</p><button type="button" className="button button--primary" onClick={() => setChatOffer(weeklyPlanOffer)}>Ver paquete · $49 MXN</button></div> : <form className="composer" onSubmit={(event) => { event.preventDefault(); void send() }}>{user.role === 'man' && !requestState && <button type="button" className="gift-button" onClick={() => setGiftOpen(true)} aria-label="Enviar regalo"><Gift size={19} /></button>}<input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Escribe un mensaje…" aria-label="Mensaje" disabled={!messageAccessLoaded || sending} /><button className="send-button" type="submit" disabled={!messageAccessLoaded || sending || !draft.trim()} aria-label="Enviar">{sending ? <span className="send-spinner" aria-hidden="true" /> : <Send size={17} />}</button></form>}{safetyTarget && <SafetyModal target={selected.user} matchId={selected.id} messageOptions={visibleMessages.filter((message) => message.senderId === selected.user.id && message.kind !== 'gift').slice(-20).reverse().map((message) => ({ id: message.id, body: message.body, createdAt: message.createdAt }))} onClose={() => setSafetyTarget(null)} onDone={() => { setSafetyTarget(null); onBack() }} />}{giftOpen && <GiftSheet match={selected} catalog={catalog} onClose={() => setGiftOpen(false)} onSent={(message) => { setGiftOpen(false); setMessagesMatchId(selected.id); setMessages((current) => [...current, message]) }} />}{chatOffer && <OfferModal offer={chatOffer} onClose={() => setChatOffer(null)} onUserUpdated={(updated) => { onUserUpdated(updated); setChatOffer(null) }} />}{profileOpen && <ProfileDetailsModal profile={selected.user} photos={selected.user.photos?.map((photo) => photo.url).filter(Boolean).length ? selected.user.photos!.map((photo) => photo.url).filter(Boolean) : [photoFor(selected.user)]} photoIndex={profilePhoto} onPhotoChange={setProfilePhoto} onClose={() => setProfileOpen(false)} />}</section>
  return <section className="screen chats-screen"><PageTitle icon={<MessageSquare size={14} />} eyebrow="Tu bandeja" title="Chats" subtitle="Habla con tus matches y con nuestro equipo." /><div className="list-card chat-support-card"><button className="list-row chat-support-row" onClick={onSupportSelect} disabled={!onSupportSelect}><span className="support-avatar"><ShieldCheck size={21} /></span><span><b>Soporte Sugar</b><small>Estamos disponibles para ayudarte</small></span><span className="support-online">En línea</span><ChevronRight size={18} /></button></div>{loading ? <Loading /> : matches.length ? <div className="chat-sections">{(() => {
    const incoming = matches.filter((match) => match.status === 'request' && match.direction === 'incoming')
    const outgoing = matches.filter((match) => match.status === 'request' && match.direction === 'outgoing')
    const mutual = matches.filter((match) => (match.status ?? 'mutual') === 'mutual')
    const preview = (match: Match, fallback: string) => match.lastMessage ? `${match.lastMessage.senderId === user.id ? 'Tú: ' : ''}${match.lastMessage.body}` : fallback
    const row = (match: Match, fallback: string, badge?: string) => <button className={(match.unread ?? 0) > 0 ? 'list-row is-unread' : 'list-row'} key={match.id} onClick={() => onSelect?.(match)}><img src={photoFor(match.user)} alt={match.user.name} /><span><b>{match.user.name}</b><small>{preview(match, fallback)}</small></span>{badge && <span className="chat-request-pill">{badge}</span>}{(match.unread ?? 0) > 0 ? <i className="chat-unread-badge" aria-label={`${match.unread} mensajes sin leer`}>{match.unread}</i> : <ChevronRight size={18} />}</button>
    return <>
      {incoming.length > 0 && <><h2 className="chat-section-title">Solicitudes de mensaje <span>{incoming.length}</span></h2><div className="list-card">{incoming.map((match) => row(match, 'Quiere conversar contigo', 'Nueva'))}</div></>}
      {mutual.length > 0 && <><h2 className="chat-section-title">Conversaciones</h2><div className="list-card">{mutual.map((match) => row(match, 'Abre el match para conversar'))}</div></>}
      {outgoing.length > 0 && <><h2 className="chat-section-title">Solicitudes enviadas</h2><div className="list-card">{outgoing.map((match) => row(match, 'Esperando respuesta', 'Pendiente'))}</div></>}
    </>
  })()}</div> : <Empty title="Habla con alguien especial" text="Cuando haya un match, tu conversación aparecerá aquí para que puedan conocerse." icon={<MessageCircle size={27} />} action={<button className="button button--primary" onClick={onDiscover}>Conocer perfiles <ArrowRight size={16} /></button>} />}</section>
}

type GiftItem = { id: string; category: string; label: string; description: string; categoryId?: string | null; icon?: string; tone?: string }
type GiftMatch = Match & { giftsSent: number; lastGift: GiftItem | null; lastGiftAt: string | null; nextGiftAt: string | null }
type ReceivedGift = { id: string; matchId: string; createdAt: string | null; openedAt: string | null; sender: BackendUser; gift: GiftItem | null }
type SentGift = { id: string; matchId: string; createdAt: string | null; openedAt: string | null; recipient: BackendUser; gift: GiftItem | null }
type GiftOverview = { canSend: boolean; canReceive: boolean; premium?: boolean; matches: GiftMatch[]; received: ReceivedGift[]; sent: SentGift[]; unopened: number }

const giftCategoryStyles: Record<string, { icon: typeof Gift; tone: string }> = {
  viajes: { icon: Plane, tone: 'gift-tone--sky' },
  ropa: { icon: Shirt, tone: 'gift-tone--rose' },
  joyas: { icon: Gem, tone: 'gift-tone--lilac' },
  bolsas: { icon: ShoppingBag, tone: 'gift-tone--gold' },
}

const giftIconComponents: Record<string, typeof Gift> = { plane: Plane, shirt: Shirt, gem: Gem, bag: ShoppingBag, footprints: Footprints, gift: Gift, flower: Flower2, heart: Heart, sparkles: Sparkles, coffee: Coffee, star: Star }

/** Ícono y color de un regalo: vienen de la categoría que define el administrador. */
function giftStyle(meta?: string | { icon?: string; tone?: string; category?: string } | null) {
  if (meta && typeof meta === 'object' && meta.icon) return { icon: giftIconComponents[meta.icon] ?? Gift, tone: `gift-tone--${meta.tone ?? 'sky'}` }
  const name = typeof meta === 'string' ? meta : meta?.category
  return giftCategoryStyles[(name ?? '').trim().toLowerCase()] ?? { icon: Gift, tone: 'gift-tone--sky' }
}

function formatGiftDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : ''
}

function formatGiftTime(value: string | null) {
  return value ? new Date(value).toLocaleString('es-MX', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : ''
}

/** El catálogo viene de la base de datos: se puede cambiar sin publicar la app. */
function useGiftCatalog() {
  const [catalog, setCatalog] = useState<GiftItem[]>([])
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: GiftItem[] }>('/api/gifts/catalog').then((response) => { if (!cancelled) setCatalog(response.data) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [])
  return catalog
}

function GiftSheet({ match, catalog, onClose, onSent }: { match: Match; catalog: GiftItem[]; onClose: () => void; onSent: (message: ChatMessage, nextGiftAt: string) => void }) {
  const categories = useMemo(() => [...new Set(catalog.map((item) => item.category))], [catalog])
  const [category, setCategory] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const activeCategory = category || categories[0] || ''
  const items = catalog.filter((item) => item.category === activeCategory)
  const selectedGift = catalog.find((item) => item.id === selectedId)
  const send = async () => {
    if (!selectedGift || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await apiRequest<{ data: { message: ChatMessage; nextGiftAt: string } }>(`/api/matches/${match.id}/gifts`, { method: 'POST', body: JSON.stringify({ giftId: selectedGift.id }) })
      onSent(response.data.message, response.data.nextGiftAt)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el regalo.')
    } finally {
      setBusy(false)
    }
  }
  return createPortal(<div className="overlay overlay--sheet" onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <section className="gift-sheet" role="dialog" aria-modal="true" aria-labelledby="gift-sheet-title">
      <span className="gift-sheet__handle" aria-hidden="true" />
      <header className="gift-sheet__header">
        <img src={photoFor(match.user)} alt="" />
        <div><span className="eyebrow"><Gift size={13} /> Enviar regalo</span><h2 id="gift-sheet-title">Para {match.user.name}</h2></div>
        <button type="button" className="gift-sheet__close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={18} /></button>
      </header>
      {catalog.length === 0 ? <div className="gift-sheet__loading"><Loading /></div> : <>
        <div className="gift-tabs" role="tablist" aria-label="Categorías de regalo">{categories.map((name) => {
          const { icon: Icon } = giftStyle(catalog.find((entry) => entry.category === name))
          const active = name === activeCategory
          return <button type="button" role="tab" aria-selected={active} className={active ? 'gift-tab is-active' : 'gift-tab'} key={name} onClick={() => { setCategory(name); setSelectedId('') }}><Icon size={15} />{name}</button>
        })}</div>
        <div className="gift-options">{items.map((item) => {
          const { icon: Icon, tone } = giftStyle(item)
          const active = item.id === selectedId
          return <button type="button" className={`gift-option ${tone}${active ? ' is-selected' : ''}`} key={item.id} onClick={() => setSelectedId(item.id)} aria-pressed={active}>
            <span className="gift-option__icon"><Icon size={20} /></span>
            <span className="gift-option__text"><b>{item.label}</b><small>{item.description}</small></span>
            <span className="gift-option__check" aria-hidden="true">{active && <Check size={14} />}</span>
          </button>
        })}</div>
      </>}
      <p className="gift-sheet__note"><ShieldCheck size={14} /> Los valores son de referencia y no se cobran. El regalo llega como un mensaje en su chat.</p>
      {error && <p className="form-error">{error}</p>}
      <button type="button" className="button button--primary button--wide" onClick={() => void send()} disabled={!selectedGift || busy}>{busy ? 'Enviando…' : selectedGift ? `Enviar ${selectedGift.label.toLowerCase()}` : 'Elige un regalo'}{!busy && selectedGift && <Send size={16} />}</button>
    </section>
  </div>, document.body)
}

function GiftBubble({ message, gift, mine, partnerName }: { message: ChatMessage; gift?: GiftItem; mine: boolean; partnerName: string }) {
  const { icon: Icon, tone } = giftStyle(gift)
  return <div className={`message message--gift ${tone}${mine ? ' message--me' : ''}`}>
    <span className="gift-bubble__icon"><Icon size={20} /></span>
    <span className="gift-bubble__text"><small>{mine ? `Regalo para ${partnerName}` : 'Te envió un regalo'}</small><b>{gift?.label ?? message.body}</b>{gift?.description && <em>{gift.description}</em>}</span>
  </div>
}

const confettiPieces = Array.from({ length: 14 }, (_, index) => index)

function hoursLeft(value: string | null) {
  if (!value) return ''
  return `Disponible ${formatGiftTime(value)}`
}

/** Pantalla completa para abrir un regalo (tipo "We have a gift" / "Unwrap your reward"). */
function GiftReveal({ item, onClose, onOpened, onReply }: { item: ReceivedGift; onClose: () => void; onOpened: () => void; onReply: () => void }) {
  const [opened, setOpened] = useState(Boolean(item.openedAt))
  const [opening, setOpening] = useState(false)
  const { icon: Icon, tone } = giftStyle(item.gift)
  const open = async () => {
    if (opening || opened) return
    setOpening(true)
    window.setTimeout(() => setOpened(true), 650)
    try { await apiRequest(`/api/gifts/${item.id}/open`, { method: 'POST' }); onOpened() } catch { /* se reintenta la próxima vez */ }
  }
  return createPortal(<div className={`gift-reveal ${tone}${opened ? ' is-open' : ''}`} role="dialog" aria-modal="true" aria-labelledby="gift-reveal-title">
    <span className="gift-reveal__rays" aria-hidden="true" />
    <button type="button" className="gift-reveal__close" onClick={onClose} aria-label="Cerrar"><X size={20} /></button>
    <div className="gift-reveal__content">
      <span className="gift-reveal__from"><img src={photoFor(item.sender)} alt="" /> {item.sender.name} · {formatGiftDate(item.createdAt)}</span>
      <h2 id="gift-reveal-title">{opened ? item.gift?.label ?? 'Tu regalo' : `${item.sender.name} te envió un regalo`}</h2>
      <p>{opened ? item.gift?.description || 'Un detalle para ti.' : 'Ábrelo para descubrir qué es.'}</p>
      <button type="button" className={`reveal-box${opening && !opened ? ' is-shaking' : ''}${opened ? ' is-open' : ''}`} onClick={() => void open()} aria-label="Abrir regalo" disabled={opened}>
        <span className="reveal-box__glow" aria-hidden="true" />
        <span className="reveal-box__item" aria-hidden="true"><Icon size={46} /></span>
        <span className="reveal-box__lid" aria-hidden="true"><span className="reveal-box__bow" /></span>
        <span className="reveal-box__body" aria-hidden="true" />
        {opened && <span className="reveal-confetti" aria-hidden="true">{confettiPieces.map((piece) => <i key={piece} style={{ '--i': piece } as React.CSSProperties} />)}</span>}
      </button>
      {opened && item.gift && <span className="gift-reveal__chip"><Icon size={14} /> {item.gift.category}</span>}
    </div>
    <div className="gift-reveal__actions">
      {opened ? <><button type="button" className="button button--primary button--wide" onClick={onReply}><MessageCircle size={17} /> Agradecer en el chat</button><button type="button" className="text-button" onClick={onClose}>Cerrar</button></>
        : <button type="button" className="button button--primary button--wide" onClick={() => void open()} disabled={opening}>{opening ? 'Abriendo…' : 'Abrir regalo'} <Gift size={17} /></button>}
    </div>
  </div>, document.body)
}

function GiftSentCelebration({ name, gift, onClose, onChat }: { name: string; gift: GiftItem; onClose: () => void; onChat: () => void }) {
  const { icon: Icon, tone } = giftStyle(gift)
  return createPortal(<div className={`gift-reveal gift-celebrate ${tone} is-open`} role="dialog" aria-modal="true" aria-labelledby="gift-sent-title">
    <span className="gift-reveal__rays" aria-hidden="true" />
    <div className="gift-reveal__content">
      <div className="gift-fly" aria-hidden="true"><span className="gift-fly__icon"><Icon size={44} /></span>{confettiPieces.map((piece) => <i key={piece} style={{ '--i': piece } as React.CSSProperties} />)}</div>
      <h2 id="gift-sent-title">¡Regalo enviado!</h2>
      <p>{name} recibirá <b>{gift.label.toLowerCase()}</b> en su pestaña Regalos y en el chat.</p>
    </div>
    <div className="gift-reveal__actions"><button type="button" className="button button--primary button--wide" onClick={onChat}><MessageCircle size={17} /> Ir al chat</button><button type="button" className="text-button" onClick={onClose}>Listo</button></div>
  </div>, document.body)
}

function ReceivedGifts({ overview, catalog, onOpenChat, onChanged, onPremiumRequired, premiumUnlocked }: { overview: GiftOverview; catalog: GiftItem[]; onOpenChat: (match: Match) => void; onChanged: () => void; onPremiumRequired: () => void; premiumUnlocked: boolean }) {
  const [revealing, setRevealing] = useState<ReceivedGift | null>(null)
  const [filter, setFilter] = useState('Todos')
  const unopened = overview.received.filter((item) => !item.openedAt)
  const opened = overview.received.filter((item) => item.openedAt)
  const filters = ['Todos', ...new Set(opened.map((item) => item.gift?.category).filter((value): value is string => Boolean(value)))]
  const visible = filter === 'Todos' ? opened : opened.filter((item) => item.gift?.category === filter)
  const preview = catalog.slice(0, 8)
  const chatFor = (item: ReceivedGift): Match => ({ id: item.matchId, createdAt: null, user: item.sender })
  return <section className="screen gifts-screen gifts-v2">
    <div className="gifts-hero gifts-hero--receive">
      <div className="gifts-hero__text"><span className="eyebrow"><Gift size={13} /> Regalos</span><h1>Tus regalos</h1><p>Tus matches pueden enviarte detalles simbólicos.</p>
        <div className="gifts-hero__stats"><span><b>{overview.received.length}</b> recibidos</span><span><b>{unopened.length}</b> por abrir</span></div></div>
      <span className="gifts-hero__box" aria-hidden="true"><Gift size={34} />{unopened.length > 0 && <i>{unopened.length}</i>}</span>
    </div>
    {unopened.length > 0 && <>
      <h3 className="gifts-section-title"><Sparkles size={14} /> Por abrir</h3>
      <div className="wrapped-row">{unopened.map((item, index) => { const { tone } = giftStyle(item.gift); return <button type="button" className={`wrapped-gift ${tone}`} key={item.id} style={{ '--i': index } as React.CSSProperties} onClick={() => premiumUnlocked ? setRevealing(item) : onPremiumRequired()}>
        <span className="wrapped-gift__box" aria-hidden="true"><span className="wrapped-gift__ribbon" /><Gift size={28} /></span>
        <span className="wrapped-gift__from"><img src={photoFor(item.sender)} alt="" /> {item.sender.name}</span>
        <small>Toca para abrir</small>
      </button> })}</div>
    </>}
    {opened.length > 0 && <>
      <h3 className="gifts-section-title"><Check size={14} /> Abiertos</h3>
      {filters.length > 2 && <div className="gift-filter" role="tablist">{filters.map((name) => <button type="button" role="tab" aria-selected={filter === name} className={filter === name ? 'gift-filter__chip is-active' : 'gift-filter__chip'} key={name} onClick={() => setFilter(name)}>{name}</button>)}</div>}
      <div className="gift-list">{visible.map((item, index) => { const { icon: Icon, tone } = giftStyle(item.gift); return <article className="gift-card gift-card--in" key={item.id} style={{ '--i': index } as React.CSSProperties}>
        <button type="button" className={`gift-card__icon ${tone}`} onClick={() => premiumUnlocked ? setRevealing(item) : onPremiumRequired()} aria-label={`Ver ${item.gift?.label ?? 'regalo'}`}><Icon size={22} /></button>
        <span className="gift-card__body"><small>{item.gift?.category ?? 'Regalo'} · {formatGiftDate(item.createdAt)}</small><b>{item.gift?.label ?? 'Regalo'}</b><span className="gift-card__from"><img src={photoFor(item.sender)} alt="" /> De {item.sender.name}</span></span>
        <button type="button" className="gift-card__reply" onClick={() => onOpenChat(chatFor(item))}><MessageCircle size={16} /> Responder</button>
      </article> })}</div>
    </>}
    {overview.received.length === 0 && <div className="gifts-empty">
      <span className="gifts-empty__box" aria-hidden="true"><Gift size={34} /></span>
      <h2>Aún no tienes regalos</h2>
      <p>{overview.matches.length ? 'Cuando uno de tus matches te envíe un detalle, aparecerá aquí envuelto para que lo abras.' : 'Haz match con alguien para empezar a recibir regalos.'}</p>
      {preview.length > 0 && <div className="gift-marquee" aria-label="Regalos que puedes recibir"><div className="gift-marquee__track">{[...preview, ...preview].map((gift, index) => { const { icon: Icon, tone } = giftStyle(gift); return <span className={`gift-marquee__item ${tone}`} key={`${gift.id}-${index}`}><Icon size={15} /> {gift.label}</span> })}</div></div>}
    </div>}
    {revealing && <GiftReveal item={revealing} onClose={() => setRevealing(null)} onOpened={onChanged} onReply={() => { const match = chatFor(revealing); setRevealing(null); onOpenChat(match) }} />}
  </section>
}

function SendGifts({ overview, catalog, onOpenChat, onChanged, onPremiumRequired, premiumUnlocked }: { overview: GiftOverview; catalog: GiftItem[]; onOpenChat: (match: Match) => void; onChanged: () => void; onPremiumRequired: () => void; premiumUnlocked: boolean }) {
  const [recipientId, setRecipientId] = useState('')
  const [category, setCategory] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [celebrate, setCelebrate] = useState<{ match: GiftMatch; gift: GiftItem } | null>(null)
  const matches = overview.matches
  const recipient = matches.find((match) => match.id === recipientId) ?? matches.find((match) => !match.nextGiftAt) ?? matches[0] ?? null
  const categories = [...new Set(catalog.map((item) => item.category))]
  const activeCategory = categories.includes(category) ? category : categories[0] ?? ''
  const items = catalog.filter((item) => item.category === activeCategory)
  const selected = catalog.find((item) => item.id === selectedId) ?? null
  const blocked = Boolean(recipient?.nextGiftAt)
  const openedCount = overview.sent.filter((item) => item.openedAt).length
  const send = async () => {
    if (!premiumUnlocked) return onPremiumRequired()
    if (!recipient || !selected || busy || blocked) return
    setBusy(true); setError('')
    try {
      await apiRequest(`/api/matches/${recipient.id}/gifts`, { method: 'POST', body: JSON.stringify({ giftId: selected.id }) })
      setCelebrate({ match: recipient, gift: selected })
      setSelectedId('')
      onChanged()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo enviar el regalo.') } finally { setBusy(false) }
  }
  if (!matches.length) return <section className="screen gifts-screen gifts-v2"><div className="gifts-empty"><span className="gifts-empty__box" aria-hidden="true"><Gift size={34} /></span><h2>Primero haz match</h2><p>Los regalos se envían a personas con las que tienes un match mutuo.</p></div></section>
  return <section className="screen gifts-screen gifts-v2 gifts-send">
    <div className="gifts-hero gifts-hero--send">
      <div className="gifts-hero__text"><span className="eyebrow"><Gift size={13} /> Regalos</span><h1>Sorprende a tus matches</h1><p>Elige a quién y qué detalle enviarle. Llega a su chat al instante.</p>
        <div className="gifts-hero__stats"><span><b>{overview.sent.length}</b> enviados</span><span><b>{openedCount}</b> abiertos</span></div></div>
      <span className="gifts-hero__box" aria-hidden="true"><Send size={30} /></span>
    </div>
    <h3 className="gifts-section-title">1 · Para</h3>
    <div className="recipient-row">{matches.map((match, index) => <button type="button" key={match.id} style={{ '--i': index } as React.CSSProperties} className={recipient?.id === match.id ? 'recipient is-selected' : 'recipient'} onClick={() => { setRecipientId(match.id); setError('') }} aria-pressed={recipient?.id === match.id}>
      <span className="recipient__avatar"><img src={photoFor(match.user)} alt="" />{match.nextGiftAt && <i aria-label="Ya recibió un regalo hoy"><Check size={11} /></i>}</span>
      <b>{match.user.name.split(' ')[0]}</b><small>{match.nextGiftAt ? 'Enviado hoy' : 'Disponible'}</small>
    </button>)}</div>
    {recipient && blocked && <p className="gift-cooldown"><Sparkles size={15} /> Ya le enviaste un regalo a {recipient.user.name.split(' ')[0]}. {hoursLeft(recipient.nextGiftAt)}.</p>}
    <h3 className="gifts-section-title">2 · Tu regalo</h3>
    <div className="gift-filter" role="tablist">{categories.map((name) => { const { icon: Icon } = giftStyle(catalog.find((entry) => entry.category === name)); return <button type="button" role="tab" aria-selected={activeCategory === name} className={activeCategory === name ? 'gift-filter__chip is-active' : 'gift-filter__chip'} key={name} onClick={() => { setCategory(name); setSelectedId('') }}><Icon size={14} /> {name}</button> })}</div>
    <div className="gift-tiles" key={activeCategory}>{items.map((item, index) => { const { icon: Icon, tone } = giftStyle(item); const active = item.id === selectedId; return <button type="button" key={item.id} style={{ '--i': index } as React.CSSProperties} className={`gift-tile2 ${tone}${active ? ' is-selected' : ''}`} onClick={() => setSelectedId(active ? '' : item.id)} aria-pressed={active} disabled={blocked}>
      <span className="gift-tile2__icon"><Icon size={26} /></span><b>{item.label}</b><small>{item.description}</small>{active && <span className="gift-tile2__check"><Check size={13} /></span>}
    </button> })}</div>
    {error && <p className="form-error">{error}</p>}
    <div className="gift-send-bar"><button type="button" className="button button--primary button--wide" onClick={() => void send()} disabled={!selected || busy || blocked}>{busy ? 'Enviando…' : blocked ? 'Espera para enviar otro' : selected ? `Enviar ${selected.label.toLowerCase()} a ${recipient?.user.name.split(' ')[0]}` : 'Elige un regalo'} {!busy && selected && !blocked && <Send size={16} />}</button></div>
    {overview.sent.length > 0 && <>
      <h3 className="gifts-section-title">Enviados</h3>
      <div className="gift-list">{overview.sent.map((item, index) => { const { icon: Icon, tone } = giftStyle(item.gift); return <article className="gift-card gift-card--in" key={item.id} style={{ '--i': index } as React.CSSProperties}>
        <span className={`gift-card__icon ${tone}`}><Icon size={22} /></span>
        <span className="gift-card__body"><small>{formatGiftDate(item.createdAt)}</small><b>{item.gift?.label ?? 'Regalo'}</b><span className="gift-card__from"><img src={photoFor(item.recipient)} alt="" /> Para {item.recipient.name}</span></span>
        <span className={item.openedAt ? 'gift-status is-open' : 'gift-status'}>{item.openedAt ? 'Abierto' : 'Sin abrir'}</span>
      </article> })}</div>
    </>}
    {celebrate && <GiftSentCelebration name={celebrate.match.user.name.split(' ')[0]} gift={celebrate.gift} onClose={() => setCelebrate(null)} onChat={() => { const match = celebrate.match; setCelebrate(null); onOpenChat(match) }} />}
  </section>
}

function PremiumGiftModal({ role, onClose, onUnlocked }: { role: string; onClose: () => void; onUnlocked: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const buy = async () => {
    setBusy(true); setError('')
    try {
      const response = await apiRequest<{ data?: { active?: boolean; checkoutUrl?: string } }>('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ paymentMethod: 'card', platform: checkoutClient(), plan: 'premium_gifts' }) })
      if (response.data?.active) { onUnlocked(); return }
      if (response.data?.checkoutUrl) { await openStripeCheckout(response.data.checkoutUrl); return }
      setError('No se pudo abrir el checkout de Stripe.')
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo iniciar el pago.') }
    finally { setBusy(false) }
  }
  const woman = role === 'woman'
  return createPortal(<div className="overlay overlay--offer"><section className="premium-gift-modal" role="dialog" aria-modal="true" aria-labelledby="premium-gift-title">
    <button className="modal-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button>
    <div className="premium-gift-modal__icon"><Gift size={24} /></div>
    <span className="offer-modal__badge">SUGAR PREMIUM</span>
    <h2 id="premium-gift-title">{woman ? 'Recibe regalos' : 'Envía regalos'}</h2>
    <p>{woman ? 'Sugar Premium cuesta $199 MXN cada 30 días. Incluye abrir regalos, chat y perfiles ilimitados, y compartir o recibir WhatsApp y teléfono.' : 'Sugar Premium cuesta $199 MXN cada 30 días. Incluye enviar regalos, chat y perfiles ilimitados, y compartir o recibir WhatsApp y teléfono.'}</p>
    <div className="premium-gift-modal__price"><strong>$199.00</strong><span>MXN / 30 días</span></div>
    <small>Los valores de los regalos son de referencia y no se cobran.</small>
    {error && <p className="form-error">{error}</p>}
    <button className="button button--primary button--wide" onClick={() => void buy()} disabled={busy}>{busy ? 'Abriendo Stripe…' : 'Pagar Premium'} <ArrowRight size={18} /></button>
    <button className="text-button" onClick={onClose} disabled={busy}>Ahora no</button>
  </section></div>, document.body)
}

function GiftsSection({ user, onOpenChat, onChanged }: { user: BackendUser; onOpenChat: (match: Match) => void; onChanged: () => void }) {
  const catalog = useGiftCatalog()
  const [overview, setOverview] = useState<GiftOverview | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [premiumOpen, setPremiumOpen] = useState(true)
  const [premiumUnlocked, setPremiumUnlocked] = useState(user.premiumGifts === true)
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: GiftOverview }>('/api/gifts')
      .then((response) => { if (!cancelled) { setOverview(response.data); setError('') } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'No se pudieron cargar los regalos.') })
    return () => { cancelled = true }
  }, [reload])
  const refresh = () => { setReload((value) => value + 1); onChanged() }
  if (error) return <section className="screen gifts-screen"><p className="form-error">{error}</p></section>
  if (!overview) return <Loading />
  return <>
    {user.role === 'man'
      ? <SendGifts overview={overview} catalog={catalog} onOpenChat={onOpenChat} onChanged={refresh} premiumUnlocked={premiumUnlocked} onPremiumRequired={() => setPremiumOpen(true)} />
      : <ReceivedGifts overview={overview} catalog={catalog} onOpenChat={onOpenChat} onChanged={refresh} onPremiumRequired={() => setPremiumOpen(true)} premiumUnlocked={premiumUnlocked} />}
    {premiumOpen && !premiumUnlocked && <PremiumGiftModal role={user.role} onClose={() => setPremiumOpen(false)} onUnlocked={() => { setPremiumUnlocked(true); setPremiumOpen(false); setReload((value) => value + 1) }} />}
  </>
}

/** Avisa cuando se publicó una versión nueva para no seguir usando una pantalla vieja. */
export function UpdateBanner() {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    const current = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src')
    if (!current) return
    const check = async () => {
      try {
        const html = await (await fetch('/', { cache: 'no-store' })).text()
        const latest = html.match(/\/assets\/index-[^"']+\.js/)?.[0]
        if (latest && latest !== current) setAvailable(true)
      } catch { /* sin conexión: se vuelve a intentar */ }
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    const timer = window.setInterval(() => void check(), 60_000)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  if (!available) return null
  return createPortal(<button type="button" className="update-banner" onClick={() => window.location.reload()}><Sparkles size={15} /> Hay una versión nueva · Actualizar</button>, document.body)
}

function EditProfileModal({ user, onClose, onSaved }: { user: BackendUser; onClose: () => void; onSaved: (updated: BackendUser) => void }) {
  const [name, setName] = useState(user.name)
  const [age, setAge] = useState(String(user.age))
  const [city, setCity] = useState(user.city)
  const [bio, setBio] = useState(user.bio)
  const [occupation, setOccupation] = useState(user.occupation ?? '')
  const [salary, setSalary] = useState(user.salary ?? '')
  const [photoFiles, setPhotoFiles] = useState<Array<File | null>>([null, null, null])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const previews = useMemo(() => photoFiles.map((file, index) => file ? URL.createObjectURL(file) : user.photos?.find((photo) => photo.position === index)?.url || '/avatar-placeholder.svg'), [photoFiles, user.photos])
  useEffect(() => () => previews.forEach((preview, index) => { if (photoFiles[index]) URL.revokeObjectURL(preview) }), [photoFiles, previews])
  const selectPhoto = (position: number, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!file.type.toLowerCase().startsWith('image/') && !imageFileNamePattern.test(file.name)) return setError('Solo puedes seleccionar imágenes.')
    setPhotoFiles((current) => current.map((value, index) => index === position ? file : value))
    setError('')
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const numericAge = Number(age)
    if (user.role === 'man' && (!occupation.trim() || !salary.trim())) return setError('Completa tu ocupación y tu salario.')
    if (!name.trim() || !city.trim() || !Number.isInteger(numericAge) || numericAge < 18 || numericAge > 99) return setError('Completa nombre o apodo, selecciona una ciudad de México y escribe una edad entre 18 y 99 años.')
    setBusy(true); setError('')
    try {
      await apiRequest('/api/profile', { method: 'PATCH', body: JSON.stringify({ name, age: numericAge, country: 'México', city, bio, occupation, salary }) })
      for (const [position, file] of photoFiles.entries()) {
        if (!file) continue
        const form = new FormData(); form.append('photo', file)
        await apiRequest(`/api/profile/photos/${position}`, { method: 'POST', body: form })
      }
      const latest = await apiRequest<{ data: BackendUser }>('/api/profile')
      onSaved(latest.data)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo actualizar el perfil.')
    } finally { setBusy(false) }
  }
  return createPortal(
    <div className="overlay overlay--edit-profile">
      <section className="edit-profile-modal" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title">
        <header className="edit-profile-modal__header">
          <div><span className="eyebrow"><Pencil size={13} /> Tu información</span><h2 id="edit-profile-title">Editar perfil</h2><p>Actualiza tus datos y tus fotos.</p></div>
          <button className="modal-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button>
        </header>
        <form className="edit-profile-form" onSubmit={(event) => void save(event)}>
          <div className="edit-photos">
            <div className="edit-section-label"><b>Tus fotos</b><small>Elige una para cambiarla</small></div>
            <div className="edit-photo-grid">{previews.map((preview, index) => <label className="edit-photo" key={`${index}-${preview}`}><img src={preview} alt={`Foto ${index + 1}`} /><span><Pencil size={13} /> Cambiar</span><input type="file" accept="image/*" onChange={(event) => selectPhoto(index, event)} /></label>)}</div>
          </div>
          <div className="edit-fields">
            <div className="edit-fields__row">
              <label className="field-label">Nombre o apodo<input className="text-input" value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label className="field-label">Edad<input className="text-input" type="number" min="18" max="99" value={age} onChange={(event) => setAge(event.target.value)} /></label>
            </div>
            <div className="field-label">Ciudad en México<MexicanCitySelect value={city} onChange={setCity} /></div>
            {user.role === 'man' && <><label className="field-label">Ocupación o trabajo<input className="text-input" value={occupation} onChange={(event) => setOccupation(event.target.value)} /></label><label className="field-label">Salario mensual<MxnSalaryInput value={salary} onChange={setSalary} /></label></>}<label className="field-label">Sobre ti<textarea className="text-input text-area" value={bio} onChange={(event) => setBio(event.target.value)} /></label>
          </div>
          {error && <p className="form-error">{error}</p>}
          <footer className="edit-profile-actions"><button type="button" className="outline-button" onClick={onClose} disabled={busy}>Cancelar</button><button type="submit" className="button button--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'} {!busy && <Check size={16} />}</button></footer>
        </form>
      </section>
    </div>, document.body)
}

type BillingSummary = { mode: 'test' | 'live'; plan: string | null; planName: string; amountMxn: number; status: 'active' | 'none'; endsAt: string | null; cancelAtPeriodEnd: boolean; recurring: boolean; canManage: boolean; verified: boolean }

const weeklyPlanOffer: Offer = { regularPriceMxn: 49, launchPriceMxn: 49, currency: 'MXN', message: 'El Paquete semanal cuesta $49.00 MXN por 7 días e incluye chat ilimitado y acceso a todos los perfiles. Se renueva automáticamente cada semana; cancela cuando quieras.', paymentMethods: ['card'], recurring: true, billingPeriod: 'semana', billingInterval: 'week', kind: 'weekly_access' }
const premiumPlanOffer: Offer = { regularPriceMxn: 199, launchPriceMxn: 199, currency: 'MXN', message: 'Sugar Premium cuesta $199.00 MXN cada 30 días e incluye chat y perfiles ilimitados, regalos y compartir o recibir WhatsApp y teléfono.', paymentMethods: ['card'], recurring: true, billingPeriod: '30 días', billingInterval: '30days', kind: 'premium_gifts' }

function billingDate(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
}

function BillingPanel({ user, onUserUpdated }: { user: BackendUser; onUserUpdated: (updated: BackendUser) => void }) {
  const [summary, setSummary] = useState<BillingSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [offer, setOffer] = useState<Offer | null>(null)
  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try { setSummary((await apiRequest<{ data: BillingSummary }>('/api/billing/summary')).data) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo consultar tu plan.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void refresh() }, [refresh, user.id])

  const managePlan = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await apiRequest<{ data: { url: string } }>('/api/billing/portal', { method: 'POST', body: '{}' })
      window.location.assign(response.data.url)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo abrir Stripe Billing.') }
    finally { setBusy(false) }
  }

  const isPremium = summary?.plan === 'premium_gifts_199_mxn'
  const isWeekly = summary?.plan === 'weekly_49_mxn'
  const weeklyEligible = !(user.role === 'man' && (user.age >= 50 || user.plan === 'free_35_plus' || user.plan === 'free_50_plus'))
  const endsAt = billingDate(summary?.endsAt ?? null)
  return <section className="billing-card" aria-label="Tu plan y facturación">
    <header className="billing-card__header"><span className="billing-card__icon"><Wallet size={19} /></span><div><small>PLAN Y FACTURACIÓN</small><h2>{loading ? <span className="sr-only">Consultando tu plan</span> : summary?.planName ?? 'Estado de tu plan'}</h2></div><span className={`billing-mode billing-mode--${summary?.mode ?? 'test'}`}>{summary?.mode === 'live' ? 'Producción' : 'Test'}</span></header>
    <div className="billing-current">
      <p className="billing-card__copy">{loading ? <span className="billing-card__loading" role="status" aria-label="Consultando tu plan"><SugarLoader compact /></span> : summary?.status === 'active' && isPremium
        ? summary.cancelAtPeriodEnd ? `Sugar Premium está activo y se cancelará al terminar el periodo${endsAt ? `, el ${endsAt}` : ''}.` : `Sugar Premium está activo${endsAt ? ` hasta el ${endsAt}` : ''}.`
        : isWeekly ? summary?.cancelAtPeriodEnd ? `Paquete semanal activo; se cancelará al terminar el periodo${endsAt ? `, el ${endsAt}` : ''}.` : summary?.recurring ? `Paquete semanal activo; se renueva automáticamente${endsAt ? ` el ${endsAt}` : ''}.` : `Paquete semanal activo${endsAt ? ` hasta el ${endsAt}` : ''}. Este pago fue único; al vencer podrás activar la renovación semanal.`
          : summary?.planName === 'Acceso gratuito' ? 'Tu acceso gratuito está activo.'
            : 'No tienes un plan de pago activo en este modo de Stripe.'}</p>
      {summary?.canManage && <button className="outline-button billing-manage" onClick={() => void managePlan()} disabled={busy || loading}><CreditCard size={16} /> {busy ? 'Abriendo Stripe…' : 'Administrar plan'} <ArrowRight size={15} /></button>}
    </div>
    <div className="billing-plans" aria-label="Paquetes disponibles">
      <article className={`billing-plan ${isWeekly ? 'is-current' : ''}`}>
        <header><b>Paquete semanal</b><span className="billing-plan__state">{isWeekly ? 'Plan actual' : isPremium ? 'Incluido en Premium' : '7 días'}</span></header>
        <div className="billing-plan__price"><strong>$49</strong><span>MXN / 7 días</span></div>
        <p>Chat y acceso a todos los perfiles durante 7 días.</p>
        <small>{weeklyEligible ? 'Se cobra cada 7 días hasta que lo canceles.' : 'Tu cuenta tiene acceso gratuito a perfiles y chat.'}</small>
        <button type="button" className="outline-button" onClick={() => setOffer(weeklyPlanOffer)} disabled={loading || isWeekly || isPremium || !weeklyEligible}>{isWeekly ? 'Plan activo' : isPremium ? 'Incluido en Premium' : !weeklyEligible ? 'No requerido para tu cuenta' : 'Elegir paquete semanal'}</button>
      </article>
      <article className={`billing-plan billing-plan--premium ${isPremium ? 'is-current' : ''}`}>
        <header><b>Sugar Premium</b><span className="billing-plan__state">{isPremium ? 'Plan actual' : '30 días'}</span></header>
        <div className="billing-plan__price"><strong>$199</strong><span>MXN / 30 días</span></div>
        <p>Chat, perfiles, regalos y compartir o recibir WhatsApp y teléfono.</p>
        <small>Se renueva cada 30 días. Cancela desde Stripe.</small>
        <button type="button" className="button button--primary" onClick={() => setOffer(premiumPlanOffer)} disabled={loading || isPremium}>{isPremium ? 'Plan activo' : 'Elegir Sugar Premium'}</button>
      </article>
    </div>
    {summary?.mode && <small className="billing-card__note">Este perfil muestra pagos de Stripe en modo {summary.mode === 'live' ? 'producción' : 'prueba'}; los datos de prueba y producción son independientes.</small>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {offer && <OfferModal offer={offer} onClose={() => setOffer(null)} onUserUpdated={(updated) => { onUserUpdated(updated); void refresh() }} />}
  </section>
}

function Profile({ user, onLogout, onUserUpdated, onAccountDeleted }: { user: BackendUser; onLogout: () => void; onUserUpdated: (updated: BackendUser) => void; onAccountDeleted: () => void }) {
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  return <section className="screen profile-screen"><header className="profile-page-heading"><div><span className="eyebrow"><UserRound size={14} /> Cuenta</span><h1>Mi perfil</h1></div></header><div className="account-card profile-account-card"><div className="profile-account-card__identity"><img src={photoFor(user)} alt={user.name} /><div className="profile-account-card__name"><h2>{user.name}, {user.age}</h2><p><MapPin size={14} /> {user.city}</p><span className={user.status === 'suspended' ? 'status' : 'status status--active'}>{user.status === 'suspended' ? 'Cuenta suspendida' : 'Cuenta activa'}</span></div><button className="outline-button" onClick={() => setEditing(true)}><Pencil size={15} /> Editar perfil</button></div>{user.bio && <p className="profile-bio">{user.bio}</p>}<div className="profile-account-card__meta"><span><ImagePlus size={15} /> {user.photos?.length ?? 0} fotos</span><span><ShieldCheck size={15} /> Fotos privadas</span></div></div><BillingPanel user={user} onUserUpdated={onUserUpdated} /><div className="profile-preferences"><h2>Preferencias</h2><NotificationsToggle user={user} onUserUpdated={onUserUpdated} /></div><SafetySettingsCard /><div className="profile-account-actions"><LegalLinks /><button className="logout-button" onClick={onLogout}><LogOut size={16} /> Cerrar sesión</button><button className="text-button danger-text" onClick={() => setDeleting(true)}>Eliminar mi cuenta</button></div>{deleting && <DeleteAccountModal onClose={() => setDeleting(false)} onDeleted={onAccountDeleted} />}{editing && <EditProfileModal user={user} onClose={() => setEditing(false)} onSaved={(updated) => { onUserUpdated(updated); setEditing(false) }} />}</section>
}

function Shell({ user, onLogout, onUserUpdated, onAccountDeleted }: { user: BackendUser; onLogout: () => void; onUserUpdated: (updated: BackendUser) => void; onAccountDeleted: () => void }) {
  const [tab, setTab] = useState<AppTab>('discover')
  const [selected, setSelected] = useState<Match | null>(null)
  const [supportSelected, setSupportSelected] = useState(false)
  const [matched, setMatched] = useState<BackendUser | null>(null)
  const [giftBadge, setGiftBadge] = useState(0)
  const [giftRefresh, setGiftRefresh] = useState(0)
  const [unreadByKind, setUnreadByKind] = useState<Record<string, number>>({})
  const [toast, setToast] = useState<AppNotification | null>(null)
  const [chatsSummary, setChatsSummary] = useState<ChatsSummary | null>(null)
  const seenNotifications = useRef<Set<string> | null>(null)
  const lastChatMessageId = useRef<string | null | undefined>(undefined)
  const openMatchIdRef = useRef<string | null>(null)
  const toastTimer = useRef<number | null>(null)
  useEffect(() => { openMatchIdRef.current = selected?.id ?? null }, [selected])
  const showToast = useCallback((item: AppNotification) => {
    setToast(item)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 7000)
  }, [])
  // Avisos dentro de la app: "Le gustas a X", matches, solicitudes, regalos y mensajes nuevos.
  const refreshNotifications = useCallback(async () => {
    try {
      const response = await apiRequest<{ data: AppNotification[]; unreadByKind: Record<string, number>; chats?: ChatsSummary }>('/api/notifications')
      setUnreadByKind(response.unreadByKind ?? {})
      const firstLoad = seenNotifications.current === null
      const seen = seenNotifications.current ?? new Set<string>()
      const fresh = response.data.filter((item) => !seen.has(item.id) && !item.readAt && ['like', 'match', 'chat_request', 'gift'].includes(item.kind))
      response.data.forEach((item) => seen.add(item.id))
      seenNotifications.current = seen
      const chats = response.chats ?? null
      setChatsSummary(chats)
      const latestId = chats?.latest?.id ?? null
      const chatChanged = lastChatMessageId.current !== undefined && latestId !== lastChatMessageId.current
      lastChatMessageId.current = latestId
      if (chatChanged || fresh.length) window.dispatchEvent(new Event('sugar:chats-changed'))
      if (!firstLoad && fresh[0]) showToast(fresh[0])
      else if (chatChanged && chats?.latest && chats.latest.matchId !== openMatchIdRef.current) {
        const latest = chats.latest
        showToast({ id: latest.id, kind: 'message', title: `Nuevo mensaje de ${latest.senderName}`, body: latest.body, matchId: latest.matchId, actorId: latest.senderId, actorName: latest.senderName, actorPhoto: latest.senderPhoto, readAt: null, createdAt: latest.createdAt })
      }
    } catch { /* Los avisos son secundarios: si fallan, la app sigue funcionando. */ }
  }, [showToast])
  // Abre directamente la conversación indicada (desde un push o un aviso dentro de la app).
  const openMatchById = useCallback(async (matchId: string | null | undefined) => {
    setSupportSelected(false)
    setTab('chats')
    if (!matchId) { setSelected(null); return }
    try {
      const match = (await apiRequest<{ data: Match[] }>('/api/matches')).data.find((item) => item.id === matchId)
      setSelected(match ?? null)
    } catch { setSelected(null) }
  }, [])
  useEffect(() => {
    void refreshNotifications()
    const timer = window.setInterval(() => void refreshNotifications(), 12_000)
    const onChanged = () => void refreshNotifications()
    window.addEventListener('sugar:notifications-changed', onChanged)
    return () => { window.clearInterval(timer); window.removeEventListener('sugar:notifications-changed', onChanged); if (toastTimer.current !== null) window.clearTimeout(toastTimer.current) }
  }, [refreshNotifications, user.id])
  useEffect(() => { if (tab === 'chats') void apiRequest('/api/notifications/read', { method: 'POST', body: JSON.stringify({ kinds: ['chat_request'] }) }).then(() => refreshNotifications()).catch(() => undefined) }, [refreshNotifications, tab])
  useEffect(() => { if (tab === 'gifts') void apiRequest('/api/notifications/read', { method: 'POST', body: JSON.stringify({ kinds: ['gift'] }) }).then(() => refreshNotifications()).catch(() => undefined) }, [refreshNotifications, tab])
  // Notificaciones nativas: al tocar un aviso se abre la pestaña correspondiente.
  // Si aún no hay permiso se muestra una invitación propia antes del permiso del sistema,
  // también a quienes ya tenían la app instalada. Con la app anterior (sin módulo) se pide actualizar.
  const [pushPrompt, setPushPrompt] = useState<PushPermission | null>(null)
  useEffect(() => {
    let disposed = false
    void initPushNotifications((target) => {
      setSupportSelected(false)
      if (target.route === 'matches' || target.route === 'gifts') { setSelected(null); setTab(target.route === 'gifts' ? 'gifts' : 'matches'); return }
      void openMatchById(target.matchId)
    }, () => { void refreshNotifications(); window.dispatchEvent(new Event('sugar:chats-changed')) }).then((state) => {
      if (disposed || (state !== 'prompt' && state !== 'outdated')) return
      let snoozedUntil: number
      try { snoozedUntil = Number(localStorage.getItem(`sugar:push-prompt:${state}`) ?? 0) } catch { snoozedUntil = 0 }
      if (snoozedUntil > Date.now()) return
      window.setTimeout(() => { if (!disposed) setPushPrompt(state) }, 1500)
    })
    return () => { disposed = true }
  }, [refreshNotifications, openMatchById, user.id])
  const snoozePushPrompt = (state: PushPermission, days: number) => {
    try { localStorage.setItem(`sugar:push-prompt:${state}`, String(Date.now() + days * 24 * 60 * 60 * 1000)) } catch { /* opcional */ }
    setPushPrompt(null)
  }
  // La opción de regalos se muestra en ambos perfiles; la pantalla explica si aún no hay matches.
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: GiftOverview }>('/api/gifts').then((response) => { if (!cancelled) setGiftBadge(response.data.unopened ?? 0) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [user.id, user.status, tab, matched, giftRefresh])
  const clearChatSelection = () => { setSelected(null); setSupportSelected(false) }
  const goDiscover = () => { setTab('discover'); clearChatSelection() }
  const discoverEntitlement = `${user.status}:${user.plan ?? ''}:${user.weeklyAccessUntil ?? ''}:${user.premiumUntil ?? ''}`
  const content = supportSelected ? <Chats user={user} selected={null} supportSelected onBack={clearChatSelection} onDiscover={goDiscover} onUserUpdated={onUserUpdated} /> : selected ? <Chats user={user} selected={selected} supportSelected={false} onBack={clearChatSelection} onDiscover={goDiscover} onUserUpdated={onUserUpdated} /> : tab === 'discover' ? <Discover accessStatus={discoverEntitlement} onMatch={setMatched} onProfile={() => setTab('profile')} /> : tab === 'matches' ? <Matches onMatch={setMatched} onSelect={(match) => { setSelected(match); setSupportSelected(false); setTab('chats') }} onDiscover={goDiscover} /> : tab === 'chats' ? <Chats user={user} selected={null} supportSelected={false} onBack={clearChatSelection} onSelect={(match) => { setSelected(match); setSupportSelected(false) }} onSupportSelect={() => { setSelected(null); setSupportSelected(true) }} onDiscover={goDiscover} onUserUpdated={onUserUpdated} /> : tab === 'gifts' ? <GiftsSection user={user} onChanged={() => setGiftRefresh((value) => value + 1)} onOpenChat={(match) => { setSelected(match); setSupportSelected(false); setTab('chats') }} /> : <Profile user={user} onLogout={onLogout} onUserUpdated={onUserUpdated} onAccountDeleted={onAccountDeleted} />
  const allNavItems = [{ key: 'discover', label: 'Descubrir', icon: Compass }, { key: 'matches', label: 'Matches', icon: Heart }, { key: 'chats', label: 'Chats', icon: MessageCircle }, { key: 'gifts', label: user.role === 'man' ? 'Envía regalos' : 'Recibe regalos', icon: Gift }, { key: 'profile', label: 'Perfil', icon: UserRound }] as const
  const navItems = allNavItems
  return <main className="app-shell"><div className="app-content">{content}</div><nav className="bottom-nav bottom-nav--gifts">{navItems.map(({ key, label, icon: Icon }) => <button className={tab === key ? 'nav-item is-active' : 'nav-item'} key={key} onClick={() => { setTab(key); clearChatSelection() }}><Icon size={20} fill={key === 'matches' && tab === key ? 'currentColor' : 'none'} /><span>{label}</span>{key === 'gifts' && giftBadge > 0 && <i className="nav-badge">{giftBadge}</i>}{key === 'matches' && tab !== 'matches' && ((unreadByKind.like ?? 0) + (unreadByKind.match ?? 0)) > 0 && <i className="nav-badge">{(unreadByKind.like ?? 0) + (unreadByKind.match ?? 0)}</i>}{key === 'chats' && (tab !== 'chats' || Boolean(selected)) && ((unreadByKind.chat_request ?? 0) + (chatsSummary?.unreadConversations ?? 0)) > 0 && <i className="nav-badge">{(unreadByKind.chat_request ?? 0) + (chatsSummary?.unreadConversations ?? 0)}</i>}</button>)}</nav>{matched && <MatchPopup candidate={matched} onClose={() => setMatched(null)} onChat={() => { setMatched(null); clearChatSelection(); setTab('chats') }} />}{pushPrompt && <PushPermissionSheet state={pushPrompt} onLater={() => snoozePushPrompt(pushPrompt, pushPrompt === 'outdated' ? 2 : 3)} onDone={() => setPushPrompt(null)} />}{toast && <button type="button" className="app-toast" onClick={() => { const item = toast; setToast(null); if (item.kind === 'like') { clearChatSelection(); setTab('matches') } else if (item.kind === 'gift') { clearChatSelection(); setTab('gifts') } else void openMatchById(item.matchId) }}>{toast.actorPhoto ? <img src={toast.actorPhoto} alt="" /> : <span className="app-toast__icon"><Heart size={17} fill="currentColor" /></span>}<span><b>{toast.title}</b><small>{toast.body}</small></span></button>}</main>
}

/** Invitación a activar avisos (antes del permiso del sistema) o a actualizar la app anterior. */
function PushPermissionSheet({ state, onLater, onDone }: { state: PushPermission; onLater: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [denied, setDenied] = useState(false)
  const outdated = state === 'outdated'
  const activate = async () => {
    if (outdated) {
      window.open('https://play.google.com/store/apps/details?id=com.appsfactory.sugar', '_blank')
      onLater()
      return
    }
    setBusy(true)
    const result = await enablePushNotifications()
    setBusy(false)
    if (result === 'granted') onDone()
    else setDenied(true)
  }
  return createPortal(<div className="overlay overlay--sheet" onClick={(event) => { if (event.target === event.currentTarget && !busy) onLater() }}>
    <section className="gift-sheet push-sheet" role="dialog" aria-modal="true" aria-labelledby="push-sheet-title">
      <span className="gift-sheet__handle" aria-hidden="true" />
      <span className="push-sheet__icon"><Heart size={26} fill="currentColor" /></span>
      <h2 id="push-sheet-title">{outdated ? 'Actualiza Sugar' : 'Entérate cuando le gustas a alguien'}</h2>
      <p>{outdated ? 'La nueva versión de Sugar te avisa al instante cuando le gustas a alguien, cuando hay match y cuando te escriben.' : denied ? 'Las notificaciones quedaron desactivadas. Puedes activarlas en Ajustes del teléfono > Apps > Sugar > Notificaciones.' : 'Activa las notificaciones para saber al momento quién te dio me gusta, tus nuevos matches y los mensajes que recibes.'}</p>
      {!denied && <button className="button button--primary button--wide" type="button" onClick={() => void activate()} disabled={busy}>{outdated ? 'Actualizar en Google Play' : busy ? 'Activando…' : 'Activar notificaciones'}</button>}
      <button className="text-button" type="button" onClick={denied ? onDone : onLater} disabled={busy}>{denied ? 'Entendido' : 'Ahora no'}</button>
    </section>
  </div>, document.body)
}

function MatchPopup({ candidate, onClose, onChat }: { candidate: BackendUser; onClose: () => void; onChat: () => void }) { return createPortal(<div className="overlay"><section className="match-popup"><div className="match-stars"><Sparkles size={28} /></div><span className="eyebrow">Conexión mutua</span><h2>¡Es un match!</h2><p>A {candidate.name} también le gustó tu perfil.</p><img src={photoFor(candidate)} alt={candidate.name} /><button className="button button--primary button--wide" onClick={onChat}>Enviar un mensaje <Send size={16} /></button><button className="text-button" onClick={onClose}>Seguir descubriendo</button></section></div>, document.body) }

type AdminGiftCategory = { id: string; name: string; icon: string; tone: string; position: number; active: boolean; items: number; sent: number }
type AdminGiftItem = { id: string; categoryId: string | null; label: string; description: string; position: number; active: boolean; sent: number }
type AdminGiftData = { categories: AdminGiftCategory[]; items: AdminGiftItem[]; stats: { sentTotal: number; sent30d: number } }

const giftIconOptions = [
  { key: 'plane', label: 'Viaje', icon: Plane }, { key: 'shirt', label: 'Ropa', icon: Shirt }, { key: 'footprints', label: 'Zapatos', icon: Footprints }, { key: 'gem', label: 'Joya', icon: Gem },
  { key: 'bag', label: 'Bolsa', icon: ShoppingBag }, { key: 'gift', label: 'Regalo', icon: Gift }, { key: 'flower', label: 'Flores', icon: Flower2 },
  { key: 'heart', label: 'Corazón', icon: Heart }, { key: 'sparkles', label: 'Especial', icon: Sparkles }, { key: 'coffee', label: 'Café', icon: Coffee },
  { key: 'star', label: 'Estrella', icon: Star },
] as const
const giftToneOptions = [{ key: 'sky', label: 'Azul' }, { key: 'rose', label: 'Rosa' }, { key: 'lilac', label: 'Lila' }, { key: 'gold', label: 'Dorado' }, { key: 'mint', label: 'Menta' }] as const

function AdminSwitch({ checked, label, disabled, onChange }: { checked: boolean; label: string; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className={checked ? 'admin-switch is-on' : 'admin-switch'} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>
}

function AdminCategorySheet({ category, onClose, onSaved }: { category: AdminGiftCategory | null; onClose: () => void; onSaved: (data: AdminGiftData) => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? 'gift')
  const [tone, setTone] = useState(category?.tone ?? 'sky')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) return setError('Escribe el nombre de la categoría.')
    setBusy(true); setError('')
    try {
      const response = await apiRequest<{ data: AdminGiftData }>(category ? `/api/admin/gift-categories/${category.id}` : '/api/admin/gift-categories', { method: category ? 'PATCH' : 'POST', body: JSON.stringify({ name: name.trim(), icon, tone }) })
      onSaved(response.data)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar la categoría.') } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!category || !window.confirm(`¿Eliminar la categoría "${category.name}"?`)) return
    setBusy(true); setError('')
    try { onSaved((await apiRequest<{ data: AdminGiftData }>(`/api/admin/gift-categories/${category.id}`, { method: 'DELETE' })).data) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo eliminar.') } finally { setBusy(false) }
  }
  const Preview = giftIconOptions.find((option) => option.key === icon)?.icon ?? Gift
  return createPortal(<div className="overlay overlay--sheet" onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <form className="gift-sheet admin-sheet" role="dialog" aria-modal="true" aria-labelledby="category-sheet-title" onSubmit={(event) => void save(event)}>
      <span className="gift-sheet__handle" aria-hidden="true" />
      <header className="admin-sheet__header"><span className={`admin-cat-icon gift-tone--${tone}`}><Preview size={20} /></span><h2 id="category-sheet-title">{category ? 'Editar categoría' : 'Nueva categoría'}</h2><button type="button" className="gift-sheet__close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={18} /></button></header>
      <label className="field-label">Nombre<input className="text-input" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="Ej. Flores" /></label>
      <div className="admin-sheet__group"><span className="field-label">Ícono</span><div className="admin-icon-grid">{giftIconOptions.map((option) => { const Icon = option.icon; return <button type="button" key={option.key} className={icon === option.key ? 'admin-icon-option is-selected' : 'admin-icon-option'} onClick={() => setIcon(option.key)} aria-pressed={icon === option.key} aria-label={option.label}><Icon size={19} /></button> })}</div></div>
      <div className="admin-sheet__group"><span className="field-label">Color</span><div className="admin-tone-row">{giftToneOptions.map((option) => <button type="button" key={option.key} className={`admin-tone-option gift-tone--${option.key}${tone === option.key ? ' is-selected' : ''}`} onClick={() => setTone(option.key)} aria-pressed={tone === option.key}><span />{option.label}</button>)}</div></div>
      {error && <p className="form-error">{error}</p>}
      <div className="admin-sheet__actions">{category && <button type="button" className="admin-danger-button" onClick={() => void remove()} disabled={busy}><Trash2 size={16} /> Eliminar</button>}<button type="submit" className="button button--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
    </form>
  </div>, document.body)
}

function AdminGiftSheet({ gift, categories, defaultCategoryId, onClose, onSaved }: { gift: AdminGiftItem | null; categories: AdminGiftCategory[]; defaultCategoryId: string; onClose: () => void; onSaved: (data: AdminGiftData, archived?: boolean) => void }) {
  const [label, setLabel] = useState(gift?.label ?? '')
  const [description, setDescription] = useState(gift?.description ?? '')
  const [categoryId, setCategoryId] = useState(gift?.categoryId ?? defaultCategoryId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!label.trim()) return setError('Escribe el nombre del regalo.')
    setBusy(true); setError('')
    try {
      const response = await apiRequest<{ data: AdminGiftData }>(gift ? `/api/admin/gifts/${gift.id}` : '/api/admin/gifts', { method: gift ? 'PATCH' : 'POST', body: JSON.stringify({ categoryId, label: label.trim(), description: description.trim() }) })
      onSaved(response.data)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar el regalo.') } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!gift || !window.confirm(gift.sent ? `"${gift.label}" ya se envió ${gift.sent} vez/veces. Se ocultará del catálogo, pero seguirá en los chats. ¿Continuar?` : `¿Eliminar "${gift.label}"?`)) return
    setBusy(true); setError('')
    try { const response = await apiRequest<{ data: AdminGiftData; archived: boolean }>(`/api/admin/gifts/${gift.id}`, { method: 'DELETE' }); onSaved(response.data, response.archived) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo eliminar.') } finally { setBusy(false) }
  }
  return createPortal(<div className="overlay overlay--sheet" onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <form className="gift-sheet admin-sheet" role="dialog" aria-modal="true" aria-labelledby="gift-admin-title" onSubmit={(event) => void save(event)}>
      <span className="gift-sheet__handle" aria-hidden="true" />
      <header className="admin-sheet__header"><span className="admin-cat-icon gift-tone--gold"><Gift size={20} /></span><h2 id="gift-admin-title">{gift ? 'Editar regalo' : 'Nuevo regalo'}</h2><button type="button" className="gift-sheet__close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={18} /></button></header>
      <label className="field-label">Categoría<select className="text-input" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}{category.active ? '' : ' (oculta)'}</option>)}</select></label>
      <label className="field-label">Nombre<input className="text-input" value={label} maxLength={60} onChange={(event) => setLabel(event.target.value)} placeholder="Ej. Ramo de flores" /></label>
      <label className="field-label">Descripción<input className="text-input" value={description} maxLength={140} onChange={(event) => setDescription(event.target.value)} placeholder="Una frase corta que lo describa" /></label>
      <p className="gift-sheet__note"><ShieldCheck size={14} /> Los valores son referencias; no se cobra por los regalos.</p>
      {error && <p className="form-error">{error}</p>}
      <div className="admin-sheet__actions">{gift && <button type="button" className="admin-danger-button" onClick={() => void remove()} disabled={busy}><Trash2 size={16} /> {gift.sent ? 'Ocultar' : 'Eliminar'}</button>}<button type="submit" className="button button--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
    </form>
  </div>, document.body)
}

function AdminGifts() {
  const [data, setData] = useState<AdminGiftData | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [categorySheet, setCategorySheet] = useState<AdminGiftCategory | 'new' | null>(null)
  const [giftSheet, setGiftSheet] = useState<AdminGiftItem | 'new' | null>(null)
  const [busyId, setBusyId] = useState('')
  useEffect(() => {
    let cancelled = false
    apiRequest<{ data: AdminGiftData }>('/api/admin/gifts').then((response) => { if (!cancelled) setData(response.data) }).catch((caught) => { if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar el catálogo.') })
    return () => { cancelled = true }
  }, [])
  const patch = async (path: string, body: Record<string, unknown>, id: string) => {
    setBusyId(id); setError('')
    try { setData((await apiRequest<{ data: AdminGiftData }>(path, { method: 'PATCH', body: JSON.stringify(body) })).data) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar el cambio.') } finally { setBusyId('') }
  }
  if (!data) return error ? <p className="form-error">{error}</p> : <Loading />
  const selected = data.categories.find((category) => category.id === selectedId) ?? data.categories[0] ?? null
  const items = selected ? data.items.filter((item) => item.categoryId === selected.id) : []
  return <section className="admin-panel admin-gifts-panel">
    <div className="admin-gifts-head"><div><span className="eyebrow"><Gift size={13} /> Regalos</span><h2>Catálogo de regalos</h2><p>{data.categories.length} categorías · {data.items.length} regalos · {data.stats.sent30d} enviados en 30 días</p></div><button type="button" className="admin-add-button" onClick={() => setCategorySheet('new')}><Plus size={16} /> Categoría</button></div>
    {error && <p className="form-error">{error}</p>}
    {notice && <p className="gift-notice"><Check size={15} /> {notice}</p>}
    <h3 className="admin-section-title">Categorías</h3>
    <div className="admin-list">{data.categories.length ? data.categories.map((category, index) => {
      const Icon = giftIconOptions.find((option) => option.key === category.icon)?.icon ?? Gift
      return <div className={selected?.id === category.id ? 'admin-cat-row is-selected' : 'admin-cat-row'} key={category.id}>
        <button type="button" className="admin-cat-row__main" onClick={() => setSelectedId(category.id)}><span className={`admin-cat-icon gift-tone--${category.tone}`}><Icon size={19} /></span><span><b>{category.name}</b><small>{category.items} {category.items === 1 ? 'regalo' : 'regalos'} · {category.sent} enviados{category.active ? '' : ' · Oculta'}</small></span></button>
        <div className="admin-cat-row__tools"><button type="button" className="admin-mini-button" aria-label={`Subir ${category.name}`} disabled={index === 0 || busyId === category.id} onClick={() => void patch(`/api/admin/gift-categories/${category.id}`, { move: 'up' }, category.id)}><ArrowUp size={15} /></button><button type="button" className="admin-mini-button" aria-label={`Editar ${category.name}`} onClick={() => setCategorySheet(category)}><Pencil size={15} /></button><AdminSwitch checked={category.active} label={`Mostrar ${category.name}`} disabled={busyId === category.id} onChange={(value) => void patch(`/api/admin/gift-categories/${category.id}`, { active: value }, category.id)} /></div>
      </div>
    }) : <p className="admin-empty">Crea la primera categoría para empezar.</p>}</div>
    {selected && <>
      <div className="admin-subhead"><h3 className="admin-section-title">Regalos en {selected.name}</h3><button type="button" className="admin-add-button admin-add-button--soft" onClick={() => setGiftSheet('new')}><Plus size={16} /> Regalo</button></div>
      <div className="admin-list">{items.length ? items.map((item) => <div className="admin-gift-row" key={item.id}>
        <button type="button" className="admin-gift-row__main" onClick={() => setGiftSheet(item)}><span><b>{item.label}</b><small>{item.description || 'Sin descripción'}</small><em>{item.sent} {item.sent === 1 ? 'envío' : 'envíos'}{item.active ? '' : ' · Oculto'}</em></span><Pencil size={15} /></button>
        <AdminSwitch checked={item.active} label={`Mostrar ${item.label}`} disabled={busyId === item.id} onChange={(value) => void patch(`/api/admin/gifts/${item.id}`, { active: value }, item.id)} />
      </div>) : <p className="admin-empty">Esta categoría aún no tiene regalos.</p>}</div>
    </>}
    {categorySheet && <AdminCategorySheet category={categorySheet === 'new' ? null : categorySheet} onClose={() => setCategorySheet(null)} onSaved={(next) => { setData(next); setNotice(categorySheet === 'new' ? 'Categoría creada.' : 'Categoría actualizada.'); setCategorySheet(null) }} />}
    {giftSheet && selected && <AdminGiftSheet gift={giftSheet === 'new' ? null : giftSheet} categories={data.categories} defaultCategoryId={selected.id} onClose={() => setGiftSheet(null)} onSaved={(next, archived) => { setData(next); setNotice(archived ? 'El regalo ya se había enviado: quedó oculto.' : giftSheet === 'new' ? 'Regalo creado.' : 'Regalo actualizado.'); setGiftSheet(null) }} />}
  </section>
}

type AdminTestUser = Omit<BackendUser, 'photos'> & { isTestAccount: true; qaPremium?: boolean; salary?: string | null; photos?: Array<BackendPhoto & { key?: string }> }
// Filtros de la pestaña QA: se conservan al ir a Mensajes y volver.
const qaTabMemory: { scope: 'test' | 'real'; roleFilter: 'all' | 'woman' | 'man'; searchQuery: string; page: number } = { scope: 'test', roleFilter: 'all', searchQuery: '', page: 1 }
type AdminTestPhoto = NonNullable<AdminTestUser['photos']>[number]

function AdminTestPhotoSlot({ position, photo, file, onChange }: { position: number; photo?: AdminTestPhoto; file: File | null; onChange: (file: File | null) => void }) {
  const [dragging, setDragging] = useState(false)
  const preview = useMemo(() => file ? URL.createObjectURL(file) : photo?.url, [file, photo?.url])
  useEffect(() => () => { if (file && preview) URL.revokeObjectURL(preview) }, [file, preview])
  const acceptFile = (candidate?: File) => {
    if (!candidate) return
    onChange(candidate)
  }

  return <label className={`admin-test-image${dragging ? ' is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); acceptFile(event.dataTransfer.files[0]) }}>
    <span className="admin-test-image__preview">{preview ? <img src={preview} alt={`Foto ${position + 1} del perfil`} /> : <span className="admin-test-image__empty"><ImagePlus size={24} /><b>Foto {position + 1}</b></span>}<span className="admin-test-image__change">{file || photo ? 'Cambiar foto' : 'Elegir foto'}</span></span>
    <span className="admin-test-image__meta"><b>Foto {position + 1}</b><small>{file?.name ?? (photo ? 'Foto actual' : 'Desde tu dispositivo')}</small></span>
    <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/avif" aria-label={`${photo ? 'Cambiar' : 'Elegir'} foto ${position + 1}`} onChange={(event) => { acceptFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
  </label>
}

function AdminTestUsers({ onOpenMessages, onWriteToReal, onOpenUser }: { onOpenMessages?: (user: AdminTestUser) => void; onWriteToReal?: (person: MessagingPerson) => void; onOpenUser?: (userId: string) => void }) {
  const [users, setUsers] = useState<AdminTestUser[]>([])
  const [serverTotal, setServerTotal] = useState(0)
  const [serverRoleCounts, setServerRoleCounts] = useState({ all: 0, woman: 0, man: 0 })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formStep, setFormStep] = useState<1 | 2>(1)
  const [editing, setEditing] = useState<AdminTestUser | null>(null)
  const [roleFilter, setRoleFilter] = useState<'all' | 'woman' | 'man'>(qaTabMemory.roleFilter)
  const [searchQuery, setSearchQuery] = useState(qaTabMemory.searchQuery)
  const [page, setPage] = useState(qaTabMemory.page)
  const [scope, setScope] = useState<'test' | 'real'>(qaTabMemory.scope)
  const [realUsers, setRealUsers] = useState<MessagingPerson[] | null>(null)
  const [realCounts, setRealCounts] = useState({ all: 0, woman: 0, man: 0 })
  const [premiumBusy, setPremiumBusy] = useState('')
  const [realReload, setRealReload] = useState(0)
  const [convertBusy, setConvertBusy] = useState('')
  const convertToTest = async (person: MessagingPerson) => {
    if (!window.confirm(`¿Pasar a ${person.name} a Perfiles de prueba? Podrás escribir y enviar regalos desde esa cuenta en Mensajes → Perfiles de prueba.`)) return
    setConvertBusy(person.id); setError('')
    try { await apiRequest(`/api/admin/qa/users/${person.id}/test-account`, { method: 'PATCH', body: JSON.stringify({ isTestAccount: true }) }); setRealReload((value) => value + 1) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo cambiar la cuenta.') }
    finally { setConvertBusy('') }
  }
  useEffect(() => { Object.assign(qaTabMemory, { scope, roleFilter, searchQuery, page }) }, [scope, roleFilter, searchQuery, page])
  useEffect(() => {
    if (scope !== 'real') return
    let cancelled = false
    apiRequest<{ data: MessagingPerson[]; roleCounts: { all: number; woman: number; man: number } }>('/api/admin/qa/real-users?role=all')
      .then((response) => { if (!cancelled) { setRealUsers(response.data); setRealCounts(response.roleCounts) } })
      .catch((caught) => { if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'No se pudieron cargar los usuarios reales.') })
    return () => { cancelled = true }
  }, [scope, realReload])
  const [role, setRole] = useState<'man' | 'woman'>('woman')
  const [name, setName] = useState('')
  const [age, setAge] = useState('25')
  const [city, setCity] = useState('')
  const [bio, setBio] = useState('')
  const [occupation, setOccupation] = useState('')
  const [salary, setSalary] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<'active' | 'suspended'>('active')
  const [photoFiles, setPhotoFiles] = useState<Array<File | null>>([null, null, null])
  const formBodyRef = useRef<HTMLDivElement | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await apiRequest<{ data: AdminTestUser[]; total: number; roleCounts: { all: number; woman: number; man: number } }>('/api/admin/test-users')
      setUsers(response.data)
      setServerTotal(response.total)
      setServerRoleCounts(response.roleCounts)
      setError('')
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudieron cargar las cuentas de prueba.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { formBodyRef.current?.scrollTo({ top: 0 }) }, [formStep, formOpen])
  useEffect(() => {
    if (!formOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [formOpen])

  const pageSize = 10
  const togglePremium = async (user: AdminTestUser) => {
    setPremiumBusy(user.id); setError('')
    try {
      await apiRequest(`/api/admin/qa/profiles/${user.id}/premium`, { method: 'PATCH', body: JSON.stringify({ qaPremium: !user.qaPremium }) })
      setUsers((current) => current.map((item) => item.id === user.id ? { ...item, qaPremium: !user.qaPremium, status: !user.qaPremium ? 'active' : item.status } : item))
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo cambiar Premium de prueba.') }
    finally { setPremiumBusy('') }
  }
  const premiumForAll = async (enabled: boolean) => {
    const target = roleFilter === 'all' ? 'todas las cuentas de prueba' : roleFilter === 'man' ? 'todos los hombres de prueba' : 'todas las mujeres de prueba'
    if (!window.confirm(enabled ? `¿Activar Premium de prueba en ${target}? Podrán enviar regalos, chatear sin límite y compartir contacto sin pagar, y quedarán activas.` : `¿Quitar Premium de prueba a ${target}?`)) return
    setPremiumBusy('all'); setError('')
    try { await apiRequest('/api/admin/qa/premium-all', { method: 'POST', body: JSON.stringify({ qaPremium: enabled, role: roleFilter === 'all' ? undefined : roleFilter }) }); await load() }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo actualizar Premium de prueba.') }
    finally { setPremiumBusy('') }
  }
  const premiumCount = users.filter((user) => user.qaPremium && (roleFilter === 'all' || user.role === roleFilter)).length
  const filteredReal = (realUsers ?? []).filter((user) => (roleFilter === 'all' || user.role === roleFilter) && (!searchQuery.trim() || [user.name, user.email, user.city].some((value) => value.toLocaleLowerCase('es-MX').includes(searchQuery.trim().toLocaleLowerCase('es-MX')))))
  const realBlock = <div className="admin-test-browser">
    <label className="admin-test-search"><Search size={17} aria-hidden="true" /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Nombre, correo o ciudad" aria-label="Buscar usuarios reales" /><span>{filteredReal.length}</span></label>
    <div className="admin-test-filters" role="group" aria-label="Filtrar usuarios reales por tipo">{([['all', 'Todos'], ['woman', 'Mujeres'], ['man', 'Hombres']] as const).map(([filter, label]) => <button className={roleFilter === filter ? 'admin-test-filter is-active' : 'admin-test-filter'} type="button" key={filter} aria-pressed={roleFilter === filter} onClick={() => setRoleFilter(filter)}>{label}<span>{realCounts[filter]}</span></button>)}</div>
    {!realUsers ? <Loading /> : filteredReal.length ? <div className="admin-test-list">{filteredReal.map((user) => <article className="admin-test-user" key={user.id}><div className="admin-test-user__top"><div className="admin-test-user__avatar">{user.photo ? <img src={user.photo} alt={`Foto de ${user.name}`} /> : <UserRound size={22} aria-hidden="true" />}</div><div className="admin-test-user__identity"><b>{user.name}, {user.age}</b><small>{user.email}</small><small>{user.city}</small><div className="admin-test-user__badges"><span className="admin-test-user__role">{user.role === 'man' ? 'Hombre' : 'Mujer'}</span><span className="admin-test-user__role admin-test-user__role--real">Real</span><span className={user.status === 'active' ? 'status status--active' : 'status'}>{adminStatusLabel(user.status)}</span></div></div><div className="admin-test-user__actions">{onWriteToReal && user.status !== 'suspended' && <button type="button" className="outline-button" onClick={() => onWriteToReal(user)}><MessageSquare size={14} /> Escribir desde QA</button>}<button type="button" className="outline-button" disabled={convertBusy !== ''} onClick={() => void convertToTest(user)}><Users size={14} /> {convertBusy === user.id ? 'Guardando…' : 'Pasar a prueba'}</button>{onOpenUser && <button type="button" className="outline-button" onClick={() => onOpenUser(user.id)}><UserRound size={14} /> Ficha</button>}</div></div></article>)}</div> : <div className="admin-test-empty"><UserRound size={22} /><b>No hay usuarios reales con esos filtros</b></div>}
  </div>
  const localRoleCounts = users.reduce((counts, user) => {
    counts.all += 1
    counts[user.role === 'man' ? 'man' : 'woman'] += 1
    return counts
  }, { all: 0, woman: 0, man: 0 })
  const roleCounts = serverTotal ? serverRoleCounts : localRoleCounts
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('es-MX')
  const filteredUsers = users.filter((user) => {
    const matchesRole = roleFilter === 'all' || user.role === roleFilter
    const matchesQuery = !normalizedQuery || [user.name, user.email, user.city].some((value) => value?.toLocaleLowerCase('es-MX').includes(normalizedQuery))
    return matchesRole && matchesQuery
  })
  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageStart = filteredUsers.length ? (currentPage - 1) * pageSize : 0
  const visibleUsers = filteredUsers.slice(pageStart, pageStart + pageSize)

  const resetForm = () => {
    setFormStep(1); setEditing(null); setRole('woman'); setName(''); setAge('25'); setCity(''); setBio(''); setOccupation(''); setSalary(''); setEmail(''); setPassword(''); setStatus('active'); setPhotoFiles([null, null, null]); setError('')
  }
  const closeForm = () => { if (saving) return; setFormOpen(false); resetForm() }
  const openCreate = () => { resetForm(); setFormOpen(true); setCredentials(null) }
  const openEdit = (user: AdminTestUser) => {
    setFormStep(1); setEditing(user); setFormOpen(true); setRole(user.role === 'man' ? 'man' : 'woman'); setName(user.name); setAge(String(user.age)); setCity(user.city); setBio(user.bio); setOccupation(user.occupation ?? ''); setSalary(user.salary ?? ''); setStatus(user.status === 'suspended' ? 'suspended' : 'active'); setPassword(''); setEmail(user.email ?? ''); setPhotoFiles([null, null, null]); setError(''); setCredentials(null)
  }
  const continueToPhotos = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const invalidField = formBodyRef.current?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(':invalid')
    if (invalidField) {
      invalidField.focus()
      invalidField.reportValidity()
      return
    }
    setError('')
    setFormStep(2)
  }
  const changePhoto = (position: number, file: File | null) => {
    if (file && !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) && !/\.(jpe?g|png|webp|avif)$/i.test(file.name)) return setError('Usa una imagen JPG, PNG, WebP o AVIF.')
    if (file && file.size > 15 * 1024 * 1024) return setError('Cada imagen debe pesar máximo 15 MB.')
    setError('')
    setPhotoFiles((current) => current.map((item, index) => index === position ? file : item))
  }
  const save = async () => {
    if (!editing && photoFiles.some((file) => !file)) { setError('Elige las tres fotos del perfil desde tu dispositivo.'); return }
    setSaving(true); setError(''); setCredentials(null)
    try {
      const body = { role, name, age: Number(age), city, bio, occupation, salary, status, ...(password ? { password } : {}), ...(!editing && email ? { email } : {}) }
      if (editing) {
        await apiRequest<{ data: AdminTestUser }>(`/api/admin/test-users/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        for (const [position, file] of photoFiles.entries()) {
          if (!file) continue
          const photoBody = new FormData()
          photoBody.append('photo', file)
          await apiRequest(`/api/admin/test-users/${editing.id}/photos/${position}`, { method: 'POST', body: photoBody })
        }
      }
      else {
        const formData = new FormData()
        Object.entries(body).forEach(([key, value]) => formData.append(key, String(value)))
        photoFiles.forEach((file) => { if (file) formData.append('photos', file) })
        const response = await apiRequest<{ data: AdminTestUser; credentials: { email: string; password: string } }>('/api/admin/test-users', { method: 'POST', body: formData })
        setCredentials(response.credentials)
      }
      setFormOpen(false); resetForm(); await load()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar la cuenta de prueba.') }
    finally { setSaving(false) }
  }

  const form = formOpen && createPortal(<div className="overlay admin-test-overlay" onClick={(event) => { if (event.target === event.currentTarget) closeForm() }}><section className="admin-test-wizard" role="dialog" aria-modal="true" aria-labelledby="admin-test-wizard-title" onClick={(event) => event.stopPropagation()}>
    <header className="admin-test-wizard__header"><div><span className="eyebrow"><UserRound size={13} /> {editing ? 'Editar cuenta QA' : 'Nueva cuenta QA'}</span><h2 id="admin-test-wizard-title">{editing ? editing.email : 'Crear perfil de prueba'}</h2><p>{formStep === 1 ? 'Completa los datos básicos del perfil.' : 'Elige o reemplaza las fotos del perfil.'}</p></div><button type="button" className="modal-close" aria-label="Cerrar" onClick={closeForm} disabled={saving}><X size={18} /></button></header>
    <div className="admin-test-wizard__progress" aria-label={`Paso ${formStep} de 2`}><div className="admin-test-wizard__step is-complete"><span>1</span><b>Datos</b></div><i className={formStep === 2 ? 'is-complete' : ''} /><div className={formStep === 2 ? 'admin-test-wizard__step is-current' : 'admin-test-wizard__step'}><span>2</span><b>Fotos</b></div></div>
    <div className="admin-test-wizard__body" ref={formBodyRef} key={formStep}>
      {formStep === 1 ? <div className="admin-test-fields"><label className="field-label">Tipo de perfil<select className="text-input" value={role} onChange={(event) => setRole(event.target.value as 'man' | 'woman')}><option value="woman">Mujer</option><option value="man">Hombre</option></select></label><label className="field-label">Nombre<input className="text-input" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></label><label className="field-label">Edad<input className="text-input" type="number" min="18" max="99" value={age} onChange={(event) => setAge(event.target.value)} required /></label><label className="field-label admin-test-city admin-test-fields__wide">Ciudad<MexicanCitySelect value={city} onChange={setCity} /></label>
        {role === 'man' && <><label className="field-label">Cargo<input className="text-input" value={occupation} onChange={(event) => setOccupation(event.target.value)} /></label><label className="field-label">Salario mensual MXN<input className="text-input" inputMode="numeric" value={salary} onChange={(event) => setSalary(event.target.value.replace(/\D/g, ''))} placeholder="250000" /></label></>}
        <label className="field-label admin-test-fields__wide">Biografía<textarea className="text-input text-area" value={bio} onChange={(event) => setBio(event.target.value)} maxLength={600} /></label>
        {!editing && <label className="field-label">Correo de prueba<input className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Se genera automáticamente" /></label>}
        <label className="field-label">{editing ? 'Nueva contraseña (opcional)' : 'Contraseña (opcional)'}<input className="text-input" type="text" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Se genera automáticamente" /></label>
        {editing && <label className="field-label">Estado<select className="text-input" value={status} onChange={(event) => setStatus(event.target.value as 'active' | 'suspended')}><option value="active">Activa</option><option value="suspended">Suspendida</option></select></label>}
      </div> : <div className="admin-test-wizard__photos-step"><div className="admin-test-wizard__profile"><span>{name.trim().slice(0, 1).toLocaleUpperCase('es-MX') || <UserRound size={17} />}</span><div><b>{name || 'Nuevo perfil'}{age ? `, ${age}` : ''}</b><small>{role === 'man' ? 'Hombre' : 'Mujer'}{city ? ` · ${city}` : ''}</small></div><small>3 fotos</small></div><div className="admin-test-images"><div><b>Fotos del perfil</b><small>{editing ? 'Toca una foto para reemplazarla o arrastra una nueva.' : 'Elige o arrastra tus tres fotos.'} JPG, PNG, WebP o AVIF · máximo 15 MB por foto.</small></div><div className="admin-test-image-grid">{[0, 1, 2].map((position) => <AdminTestPhotoSlot key={position} position={position} photo={editing?.photos?.find((photo) => photo.position === position)} file={photoFiles[position] ?? null} onChange={(file) => changePhoto(position, file)} />)}</div></div></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
    <footer className="admin-test-wizard__actions"><button type="button" className="outline-button" onClick={formStep === 1 ? closeForm : () => setFormStep(1)} disabled={saving}>{formStep === 1 ? 'Cancelar' : 'Atrás'}</button>{formStep === 1 ? <button type="button" className="button button--primary" onClick={continueToPhotos}>Continuar <ChevronRight size={17} /></button> : <button className="button button--primary" type="button" onClick={() => void save()} disabled={saving}>{saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear cuenta de prueba'} <Check size={16} /></button>}</footer>
  </section></div>, document.body)

  return <section className="admin-panel admin-test-panel"><div className="admin-panel-heading"><div><span className="eyebrow"><ImagePlus size={13} /> QA aislado</span><h2>Usuarios de prueba</h2></div><span className="admin-count">{serverTotal}</span></div><p className="admin-test-intro">{scope === 'test' ? 'Crea perfiles para Descubrir, cambia sus fotos, activa Premium de prueba y escribe como ellos desde Mensajes.' : 'Usuarios reales registrados. Escríbeles desde cualquier perfil de prueba del otro tipo.'}</p><div className="admin-scope admin-test-scope" role="tablist" aria-label="Tipo de cuentas">{([['test', `De prueba (${serverTotal})`], ['real', `Reales (${realCounts.all || '…'})`]] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={scope === value} className={scope === value ? 'is-active' : ''} onClick={() => { setScope(value); setPage(1) }}>{label}</button>)}</div>{scope === 'test' && users.length > 0 && <div className="admin-test-premium-bar"><span><Crown size={15} /> Premium de prueba: <b>{premiumCount}</b> {roleFilter === 'all' ? 'cuentas' : roleFilter === 'man' ? 'hombres' : 'mujeres'}</span><div><button type="button" className="outline-button" disabled={premiumBusy !== ''} onClick={() => void premiumForAll(true)}>Activar a {roleFilter === 'all' ? 'todas' : roleFilter === 'man' ? 'hombres' : 'mujeres'}</button>{premiumCount > 0 && <button type="button" className="text-button" disabled={premiumBusy !== ''} onClick={() => void premiumForAll(false)}>Quitar</button>}</div></div>}{credentials && <div className="admin-test-credentials"><b>Cuenta creada. Guarda estos datos para iniciar sesión:</b><span>{credentials.email}</span><span>{credentials.password}</span></div>}{formOpen ? form : scope === 'test' && <button className="button button--primary admin-test-create" onClick={openCreate}><Plus size={17} /> Crear perfil de prueba</button>}{error && !formOpen && <p className="form-error" role="alert">{error}</p>}{scope === 'real' ? realBlock : loading ? <Loading /> : users.length ? <><div className="admin-test-browser"><label className="admin-test-search"><Search size={17} aria-hidden="true" /><input value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setPage(1) }} placeholder="Nombre, correo o ciudad" aria-label="Buscar usuarios de prueba" /><span>{filteredUsers.length}</span></label><div className="admin-test-filters" role="group" aria-label="Filtrar perfiles por tipo">{([['all', 'Todos'], ['woman', 'Mujeres'], ['man', 'Hombres']] as const).map(([filter, label]) => <button className={roleFilter === filter ? 'admin-test-filter is-active' : 'admin-test-filter'} type="button" key={filter} aria-pressed={roleFilter === filter} onClick={() => { setRoleFilter(filter); setPage(1) }}>{label}<span>{roleCounts[filter]}</span></button>)}</div></div>{visibleUsers.length ? <div className="admin-test-list">{visibleUsers.map((user) => { const firstPhoto = user.photos?.[0]; return <article className="admin-test-user" key={user.id}><div className="admin-test-user__top"><div className="admin-test-user__avatar">{firstPhoto ? <img src={firstPhoto.url} alt={`Foto de ${user.name}`} /> : <UserRound size={22} aria-hidden="true" />}<span>{user.photos?.length ?? 0} fotos</span></div><div className="admin-test-user__identity"><b>{user.name}, {user.age}</b><small>{user.email}</small><small>{user.city}</small><div className="admin-test-user__badges"><span className="admin-test-user__role">{user.role === 'man' ? 'Hombre' : 'Mujer'}</span><span className={user.status === 'suspended' ? 'status' : 'status status--active'}>{user.status === 'suspended' ? 'Suspendida' : 'Activa'}</span>{user.qaPremium && <span className="admin-test-user__premium"><Crown size={11} /> Premium</span>}</div></div><div className="admin-test-user__actions">{onOpenMessages && <button type="button" className="outline-button" onClick={() => onOpenMessages(user)}><MessageSquare size={14} /> Mensajes</button>}<button type="button" className={user.qaPremium ? 'outline-button admin-premium-toggle is-on' : 'outline-button admin-premium-toggle'} aria-pressed={Boolean(user.qaPremium)} disabled={premiumBusy !== ''} onClick={() => void togglePremium(user)}><Crown size={14} /> {premiumBusy === user.id ? 'Guardando…' : user.qaPremium ? 'Premium activo' : 'Dar Premium'}</button><button type="button" className="outline-button" onClick={() => openEdit(user)} aria-label={`Editar a ${user.name}`}><Pencil size={14} /> Editar</button></div></div></article> })}</div> : <div className="admin-test-empty"><UserRound size={22} /><b>No hay perfiles con esos filtros</b><span>Prueba otra búsqueda o cambia el tipo de perfil.</span><button className="outline-button" onClick={() => { setSearchQuery(''); setRoleFilter('all'); setPage(1) }}>Limpiar filtros</button></div>}{filteredUsers.length > 0 && <div className="admin-test-pagination"><span>{pageStart + 1}–{Math.min(pageStart + pageSize, filteredUsers.length)} de {filteredUsers.length} perfiles</span><div><button type="button" className="admin-test-page-button" aria-label="Página anterior" disabled={currentPage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}><ArrowLeft size={16} /></button><b>Página {currentPage} de {pageCount}</b><button type="button" className="admin-test-page-button" aria-label="Página siguiente" disabled={currentPage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}><ArrowRight size={16} /></button></div></div>}</> : <p className="chat-empty">No hay perfiles de prueba todavía. Crea el primero aquí.</p>}</section>
}

type AdminUserDetailData = {
  user: BackendUser & { isTestAccount?: boolean; termsAcceptedAt?: string | null; updatedAt?: string | null; premium?: boolean; weeklyAccess?: boolean }
  photos: Array<{ id: string; position: number; url: string; moderationStatus: string; moderationReason: string | null; createdAt: string | null }>
  stats: { likesSent: number; likesReceived: number; passesSent: number; matches: number; chatRequests: number; messagesSent: number; reportsReceived: number; reportsMade: number; blocksMade: number; blockedBy: number; pushDevices: number }
  matches: Array<{ id: string; status: string; requestedBy: string | null; createdAt: string | null; messageCount: number; other: { id: string; name: string; age: number; city: string; email: string; isTestAccount: boolean } }>
  reports: Array<{ id: string; reason: string; detail: string | null; status: string; createdAt: string | null }>
  payments: Array<{ id: string; type: string; status: string; amountMxn: number | null; provider: string; createdAt: string | null }>
  subscriptions: Array<{ id: string; plan: string; status: string; priceMxn: number; stripeMode: string; nextBillingAt: string | null; createdAt: string | null }>
}
type AdminActivityMessage = { id: string; senderId: string; body: string; kind?: string; createdAt: string }
type AdminActivityData = { matches: Array<{ id: string; status?: string; user: { id: string; name: string }; messages: AdminActivityMessage[] }> }

const adminDate = (value?: string | null) => value ? new Date(value).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const adminStatusLabel = (status?: string) => status === 'active' ? 'Activa' : status === 'suspended' ? 'Suspendida' : status === 'pending_payment' ? 'Pendiente de pago' : status ?? '—'
const photoStatusLabel: Record<string, string> = { approved: 'Aprobada', pending: 'Pendiente', review: 'En revisión', processing: 'Analizando', rejected: 'Rechazada' }

/** Ficha completa del usuario para el administrador: datos, fotos, actividad, pagos y acciones. */
function AdminUserDetail({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<AdminUserDetailData | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [activity, setActivity] = useState<AdminActivityData | null>(null)
  const [activityLoading, setActivityLoading] = useState(false)
  const [photoOpen, setPhotoOpen] = useState<string | null>(null)
  const load = useCallback(async () => {
    setError('')
    try { setData((await apiRequest<{ data: AdminUserDetailData }>(`/api/admin/users/${userId}`)).data) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar el usuario.') }
  }, [userId])
  useEffect(() => { void load() }, [load])
  const run = async (key: string, action: () => Promise<unknown>, confirmation?: string) => {
    if (confirmation && !window.confirm(confirmation)) return
    setBusy(key); setError('')
    try { await action(); await load(); onChanged() }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo completar la acción.') }
    finally { setBusy('') }
  }
  const loadActivity = async () => {
    setActivityLoading(true)
    try { setActivity((await apiRequest<{ data: { activity: AdminActivityData } }>(`/api/admin/users/${userId}/activity`)).data.activity) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudieron cargar los mensajes.') }
    finally { setActivityLoading(false) }
  }
  const user = data?.user
  const fact = (label: string, value?: string | number | null) => <div className="admin-detail__fact"><small>{label}</small><b>{value === undefined || value === null || value === '' ? '—' : value}</b></div>
  return createPortal(<div className="overlay admin-detail-overlay" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="admin-detail" role="dialog" aria-modal="true" aria-label="Ficha del usuario">
      <header className="admin-detail__header"><button className="icon-button" onClick={onClose} aria-label="Cerrar"><ArrowLeft size={18} /></button><b>Ficha del usuario</b><span /></header>
      {error && <p className="form-error">{error}</p>}
      {!data ? (error ? <button className="outline-button" onClick={() => void load()}>Reintentar</button> : <Loading />) : user && <div className="admin-detail__body">
        <div className="admin-detail__identity">
          {data.photos[0] ? <img src={data.photos[0].url} alt="" /> : <div className="avatar-placeholder">{user.name.charAt(0).toUpperCase()}</div>}
          <div><h2>{user.name}, {user.age}</h2><p>{user.role === 'woman' ? 'Mujer' : 'Hombre'} · {user.city}</p><p className="admin-detail__email">{user.email}</p>
            <div className="admin-detail__tags"><span className={`admin-tag admin-tag--${user.status}`}>{adminStatusLabel(user.status)}</span>{user.isTestAccount && <span className="admin-tag">Cuenta de prueba</span>}{user.premium && <span className="admin-tag admin-tag--gold">Premium</span>}{user.weeklyAccess && !user.premium && <span className="admin-tag admin-tag--mint">Acceso semanal</span>}</div>
          </div>
        </div>
        <div className="admin-detail__actions">
          {user.status === 'suspended'
            ? <button className="button button--primary" disabled={Boolean(busy)} onClick={() => void run('status', () => apiRequest(`/api/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) }), `¿Reactivar la cuenta de ${user.name}?`)}><ShieldCheck size={16} /> Reactivar cuenta</button>
            : <button className="outline-button danger-text" disabled={Boolean(busy)} onClick={() => void run('status', () => apiRequest(`/api/admin/users/${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'suspended' }) }), `¿Suspender la cuenta de ${user.name}? No podrá usar la app.`)}><X size={16} /> Suspender cuenta</button>}
          <button className="outline-button" disabled={activityLoading} onClick={() => void loadActivity()}><MessageSquare size={16} /> {activityLoading ? 'Cargando…' : 'Ver mensajes'}</button>
        </div>
        <h3 className="admin-section-title">Fotos ({data.photos.length})</h3>
        {data.photos.length ? <div className="admin-detail__photos">{data.photos.map((photo) => <div className="admin-detail__photo" key={photo.id}>
          <button type="button" onClick={() => setPhotoOpen(photo.url)} aria-label={`Ampliar foto ${photo.position + 1}`}><img src={photo.url} alt={`Foto ${photo.position + 1}`} /></button>
          <span className={`admin-tag admin-tag--${photo.moderationStatus}`}>{photoStatusLabel[photo.moderationStatus] ?? photo.moderationStatus}</span>
          {photo.moderationReason && <small>{photo.moderationReason}</small>}
          {photo.moderationStatus !== 'approved' && <button className="outline-button" disabled={Boolean(busy)} onClick={() => void run(`a-${photo.id}`, () => apiRequest(`/api/admin/photos/${photo.id}/approve`, { method: 'POST' }))}><Check size={14} /> Aprobar</button>}
          <button className="text-button danger-text" disabled={Boolean(busy)} onClick={() => void run(`r-${photo.id}`, () => apiRequest(`/api/admin/photos/${photo.id}/reject`, { method: 'POST' }), 'Rechazar elimina la foto del perfil y del almacenamiento. ¿Continuar?')}>Rechazar</button>
        </div>)}</div> : <p className="admin-detail__empty">Este usuario aún no sube fotos.</p>}
        <h3 className="admin-section-title">Datos del perfil</h3>
        <div className="admin-detail__facts">
          {fact('Identificación', user.profileIdentity === 'prefer-not-to-say' ? 'Prefiere no decir' : user.profileIdentity === 'woman' ? 'Mujer' : user.profileIdentity === 'man' ? 'Hombre' : user.profileIdentity)}
          {fact('País', user.country)}{fact('Ciudad', user.city)}{fact('Ocupación', user.occupation)}{fact('Salario declarado', user.salary)}{fact('Actividad económica', user.economicActivity)}
          {fact('Plan', user.plan)}{fact('Pase semanal hasta', adminDate(user.weeklyAccessUntil))}{fact('Premium hasta', adminDate(user.premiumUntil))}
          {fact('Registro', adminDate(user.createdAt))}{fact('Términos aceptados', adminDate(user.termsAcceptedAt))}{fact('Última actualización', adminDate(user.updatedAt))}
          {fact('Avisos por correo', user.notificationsEnabled ? 'Activados' : 'Desactivados')}{fact('Dispositivos con push', data.stats.pushDevices)}
        </div>
        {user.bio && <><h3 className="admin-section-title">Biografía</h3><p className="admin-detail__bio">{user.bio}</p></>}
        <h3 className="admin-section-title">Actividad</h3>
        <div className="admin-detail__stats">{([
          ['Me gusta dados', data.stats.likesSent], ['Me gusta recibidos', data.stats.likesReceived], ['Pasados', data.stats.passesSent], ['Matches', data.stats.matches],
          ['Solicitudes abiertas', data.stats.chatRequests], ['Mensajes enviados', data.stats.messagesSent], ['Reportes recibidos', data.stats.reportsReceived], ['Reportes hechos', data.stats.reportsMade],
          ['Bloqueó a', data.stats.blocksMade], ['Bloqueado por', data.stats.blockedBy],
        ] as const).map(([label, value]) => <div key={label}><b>{value}</b><small>{label}</small></div>)}</div>
        {data.matches.length > 0 && <><h3 className="admin-section-title">Conexiones ({data.matches.length})</h3><div className="admin-list">{data.matches.map((match) => <div className="admin-detail__row" key={match.id}><span><b>{match.other.name}, {match.other.age}</b><small>{match.other.email} · {match.other.city}</small></span><span className="admin-detail__row-meta"><span className={`admin-tag admin-tag--${match.status}`}>{match.status === 'mutual' ? 'Match' : match.status === 'request' ? (match.requestedBy === user.id ? 'Solicitud enviada' : 'Solicitud recibida') : 'Ignorada'}</span><small>{match.messageCount} mensajes</small></span></div>)}</div></>}
        {activity && <><h3 className="admin-section-title">Mensajes</h3>{activity.matches.filter((match) => match.messages.length).length ? activity.matches.filter((match) => match.messages.length).map((match) => <div className="admin-detail__thread" key={match.id}><b>Con {match.user.name}</b>{match.messages.map((message) => <p key={message.id} className={message.senderId === user.id ? 'is-user' : ''}><small>{message.senderId === user.id ? user.name : match.user.name} · {adminDate(message.createdAt)}</small>{message.kind === 'gift' ? 'Regalo enviado' : message.body}</p>)}</div>) : <p className="admin-detail__empty">Sin mensajes en sus conversaciones.</p>}</>}
        {data.reports.length > 0 && <><h3 className="admin-section-title">Reportes recibidos</h3><div className="admin-list">{data.reports.map((report) => <div className="admin-detail__row" key={report.id}><span><b>{reportReasonLabels[report.reason] ?? report.reason}</b><small>{report.detail || 'Sin detalle'} · {adminDate(report.createdAt)}</small></span><span className={`admin-tag admin-tag--${report.status}`}>{report.status === 'open' ? 'Recibida' : report.status === 'in_review' ? 'En revisión' : report.status === 'dismissed' ? 'Cerrada' : 'Resuelta'}</span></div>)}</div></>}
        <h3 className="admin-section-title">Pagos</h3>
        {data.payments.length || data.subscriptions.length ? <div className="admin-list">
          {data.subscriptions.map((row) => <div className="admin-detail__row" key={row.id}><span><b>Suscripción {row.plan}</b><small>{row.stripeMode} · ${row.priceMxn} MXN · próximo cobro {adminDate(row.nextBillingAt)}</small></span><span className="admin-tag">{row.status}</span></div>)}
          {data.payments.map((event) => <div className="admin-detail__row" key={event.id}><span><b>{event.type.replace(/_/g, ' ')}</b><small>{event.provider} · {event.amountMxn ? `$${event.amountMxn} MXN · ` : ''}{adminDate(event.createdAt)}</small></span><span className="admin-tag">{event.status}</span></div>)}
        </div> : <p className="admin-detail__empty">Sin pagos registrados.</p>}
      </div>}
    </section>
    {photoOpen && <div className="admin-photo-zoom" onClick={() => setPhotoOpen(null)}><img src={photoOpen} alt="Foto ampliada" /></div>}
  </div>, document.body)
}

function Admin({ onExit }: { onExit: () => void }) {
  type AdminTab = 'overview' | 'users' | 'qa' | 'reports' | 'moderation' | 'gifts' | 'support'
  type AdminOverview = { total: number; realTotal: number; active: number; activeReal: number; activeQa: number; qaTotal: number; suspended: number; suspendedReal: number; conversationsActive: number; pendingPhotos?: number; openReports?: number; urgentReports?: number; safetyNotificationsConfigured?: boolean; messaging?: MessagingSummary; giftsSent30d?: number; giftCategories?: number; newReal30d?: number; likes30d?: number; matchesTotal?: number; pushDevices?: number; pushConfigured?: boolean }
  type AdminUserRow = BackendUser & { photoCount?: number; approvedPhotoCount?: number }
  type AdminPhoto = { id: string; position: number; url: string; moderationStatus?: string; moderationReason?: string | null; owner: { id: string; name: string; age: number; city: string; email: string } | null }
  type AdminModerationCounts = { pending: number; review: number; processing: number }
  const [admin, setAdmin] = useState<BackendUser | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<AdminTab>('overview')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [userScope, setUserScope] = useState<'real' | 'qa' | 'all'>('real')
  const [userPage, setUserPage] = useState(1)
  const [usersLoading, setUsersLoading] = useState(false)
  const [detailUserId, setDetailUserId] = useState<string | null>(null)
  const [userTotal, setUserTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [messagingIntent, setMessagingIntent] = useState<MessagingIntent>(null)
  const [messagingSummary, setMessagingSummary] = useState<MessagingSummary | null>(null)
  const clearMessagingIntent = useCallback(() => setMessagingIntent(null), [])

  const [pendingPhotos, setPendingPhotos] = useState<AdminPhoto[]>([])
  const [moderationCounts, setModerationCounts] = useState<AdminModerationCounts>({ pending: 0, review: 0, processing: 0 })
  const [analyzingPhotos, setAnalyzingPhotos] = useState(false)
  const [moderationNotice, setModerationNotice] = useState('')
  const [moderationPolicyOpen, setModerationPolicyOpen] = useState(false)
  const [moderationPolicyAcknowledged, setModerationPolicyAcknowledged] = useState(false)

  const loadModeration = useCallback(async () => {
    try {
      const photoList = await apiRequest<{ data: AdminPhoto[]; counts: AdminModerationCounts }>('/api/admin/photos/pending')
      setPendingPhotos(photoList.data)
      setModerationCounts(photoList.counts)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar la moderación.') }
  }, [])

  const loadUsers = useCallback(async (options: { scope: 'real' | 'qa' | 'all'; q: string; page: number }) => {
    setUsersLoading(true)
    try {
      const response = await apiRequest<{ data: AdminUserRow[]; total: number }>(`/api/admin/users?scope=${options.scope}&page=${options.page}&pageSize=50&q=${encodeURIComponent(options.q)}`)
      setUsers((current) => options.page === 1 ? response.data : [...current, ...response.data.filter((row) => !current.some((item) => item.id === row.id))])
      setUserTotal(response.total)
      setUserPage(options.page)
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudieron cargar los usuarios.') }
    finally { setUsersLoading(false) }
  }, [])

  const load = useCallback(async () => {
    setError('')
    try { setOverview((await apiRequest<{ data: AdminOverview }>('/api/admin/overview')).data) }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar el resumen.') }
    await loadUsers({ scope: 'real', q: '', page: 1 })
  }, [loadUsers])

  useEffect(() => {
    apiRequest<{ data: { user: BackendUser } | null }>('/api/auth/me')
      .then((response) => { if (response.data?.user.role === 'admin') { setAdmin(response.data.user); void load() } })
      .catch(() => undefined)
  }, [load])

  useEffect(() => {
    if (!admin || tab !== 'moderation') return
    let cancelled = false
    apiRequest<{ data: AdminPhoto[]; counts: AdminModerationCounts }>('/api/admin/photos/pending')
      .then((photoList) => {
        if (cancelled) return
        setPendingPhotos(photoList.data)
        setModerationCounts(photoList.counts)
      })
      .catch((caught) => { if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'No se pudo cargar la moderación.') })
    return () => { cancelled = true }
  }, [admin, tab])

  useEffect(() => {
    if (!admin) return
    const timer = window.setInterval(() => { void apiRequest<{ data: AdminOverview }>('/api/admin/overview').then((response) => setOverview(response.data)).catch(() => undefined) }, 30_000)
    return () => window.clearInterval(timer)
  }, [admin])

  useEffect(() => {
    if (admin && tab === 'moderation' && !moderationPolicyAcknowledged) setModerationPolicyOpen(true)
  }, [admin, moderationPolicyAcknowledged, tab])

  const moderate = async (path: string, confirmation?: string) => {
    if (confirmation && !window.confirm(confirmation)) return
    setError('')
    setModerationNotice('')
    try {
      await apiRequest(path, { method: 'POST' })
      await loadModeration()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo completar la acción.') }
  }

  const analyzePhotos = async () => {
    if (analyzingPhotos) return
    setAnalyzingPhotos(true)
    setError('')
    setModerationNotice('')
    try {
      const response = await apiRequest<{ data: { processed: number; approved: number; rejected: number; review: number; remaining: number } }>('/api/admin/photos/analyze', { method: 'POST', body: JSON.stringify({ limit: 100 }), signal: AbortSignal.timeout(180_000) })
      setModerationNotice(`Se analizaron ${response.data.processed} fotos: ${response.data.approved} aprobadas, ${response.data.rejected} rechazadas y ${response.data.review} en revisión. Quedan ${response.data.remaining} fotos en la cola.`)
      await loadModeration()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudieron analizar las fotos.') }
    finally { setAnalyzingPhotos(false) }
  }

  const login = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    try {
      const response = await apiRequest<{ data: { user: BackendUser } }>('/api/auth/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) })
      setAdmin(response.data.user)
      setTab('overview')
      await load()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo iniciar sesión.') }
  }

  const exit = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    onExit()
  }

  const search = async (value: string) => {
    setQuery(value)
    await loadUsers({ scope: userScope, q: value, page: 1 })
  }

  const tabButton = (value: AdminTab, label: string, icon: typeof Sparkles, badge = 0) => { const Icon = icon; return <button className={tab === value ? 'admin-tab is-active' : 'admin-tab'} onClick={() => setTab(value)} key={value}><Icon size={18} /><span>{label}</span>{badge > 0 && <b className="admin-tab__badge">{badge > 99 ? '99+' : badge}</b>}</button> }
  const messaging = messagingSummary ?? overview?.messaging ?? null
  const messagingBadge = (messaging?.support.unread ?? 0) + (messaging?.qa.unread ?? 0)


  if (!admin) return <main className="admin-app admin-app--login"><div className="admin-login-brand"><Brand compact /></div><form className="admin-login-card" onSubmit={login}><span className="eyebrow"><ShieldCheck size={14} /> Área privada</span><h1>Administración</h1><p>Gestiona usuarios y soporte desde un solo lugar.</p><label className="field-label">Correo<input className="text-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" /></label><label className="field-label">Contraseña<input className="text-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>{error && <p className="form-error">{error}</p>}<button className="button button--primary button--wide" type="submit">Entrar al panel <ArrowRight size={18} /></button></form></main>

  return <main className="admin-app"><header className="admin-app__header"><div className="admin-app__brand"><Brand compact /><span>Panel de control</span></div><button className="icon-button" onClick={() => void exit()} aria-label="Salir del administrador"><LogOut size={17} /></button></header><section className="admin-app__content">
    {tab === 'overview' && <section className="admin-panel admin-overview-panel"><div className="admin-hero admin-hero--compact"><span className="eyebrow">Centro de control</span><h1>Hola, administrador</h1><p>Datos en vivo de usuarios reales. Las cuentas de prueba se cuentan aparte en QA.</p></div><h3 className="admin-section-title">Resumen</h3><div className="admin-stats">{([
       ['Usuarios reales', overview?.realTotal ?? 0, UserRound, 'sky', 'users'],
       ['Nuevos (30 días)', overview?.newReal30d ?? 0, Sparkles, 'lilac', 'users'],
       ['Usuarios activos', overview?.activeReal ?? 0, ShieldCheck, 'mint', 'users'],
       ['Suspendidos', overview?.suspendedReal ?? 0, X, 'rose', 'users'],
       ['Matches', overview?.matchesTotal ?? 0, Heart, 'rose', 'users'],
       ['Me gusta (30 días)', overview?.likes30d ?? 0, Heart, 'gold', 'users'],
       ['Soporte sin responder', overview?.messaging?.support.unanswered ?? 0, MessageSquare, 'lilac', 'support'],
       ['Denuncias activas', overview?.openReports ?? 0, Flag, (overview?.urgentReports ?? 0) > 0 ? 'rose' : 'gold', 'reports'],
       ['Fotos por moderar', overview?.pendingPhotos ?? 0, ImagePlus, 'gold', 'moderation'],
       ['QA', overview?.qaTotal ?? 0, ImagePlus, 'sky', 'qa'],
    ] as const).map(([label, value, Icon, tone, target]) => <button type="button" className="admin-stat" key={label} onClick={() => setTab(target)}><span className={`admin-stat__icon gift-tone--${tone}`}><Icon size={17} /></span><b>{value}</b><small>{label}</small></button>)}</div><h3 className="admin-section-title">Accesos rápidos</h3><div className="admin-list">{([
      ['Denuncias', (overview?.urgentReports ?? 0) > 0 ? `${overview?.urgentReports} urgentes de seguridad infantil · ${overview?.openReports ?? 0} activas` : `${overview?.openReports ?? 0} denuncias activas por revisar`, Flag, 'reports'],
      ['Moderación de fotos', `${overview?.pendingPhotos ?? 0} fotos pendientes`, ShieldCheck, 'moderation'],
      ['Regalos', 'Crea categorías y administra el catálogo', Gift, 'gifts'],
      ['Mensajes', `${overview?.messaging?.support.unread ?? 0} sin leer en Soporte técnico · ${overview?.messaging?.qa.unread ?? 0} en perfiles de prueba`, MessageSquare, 'support'],
      ['Notificaciones push', overview?.pushConfigured ? `Firebase conectado · ${overview?.pushDevices ?? 0} dispositivos` : `Falta la cuenta de servicio de Firebase · ${overview?.pushDevices ?? 0} dispositivos`, Send, 'overview'],
    ] as const).map(([label, detail, Icon, target]) => <button type="button" className="admin-action-row" key={label} onClick={() => setTab(target)}><span className="admin-action-row__icon"><Icon size={18} /></span><span><b>{label}</b><small>{detail}</small></span><ChevronRight size={18} /></button>)}</div></section>}
     {tab === 'users' && <section className="admin-panel admin-users-panel"><div className="admin-panel-heading"><div><span className="eyebrow"><UserRound size={13} /> Comunidad</span><h2>Usuarios</h2></div><span className="admin-count">{userTotal}</span></div>
       <div className="admin-scope" role="tablist" aria-label="Tipo de cuenta">{([['real', 'Reales'], ['qa', 'Prueba'], ['all', 'Todos']] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={userScope === value} className={userScope === value ? 'is-active' : ''} onClick={() => { setUserScope(value); void loadUsers({ scope: value, q: query, page: 1 }) }}>{label}</button>)}</div>
       <label className="search-field"><Search size={16} /><input value={query} onChange={(event) => void search(event.target.value)} placeholder="Buscar nombre, correo o ciudad" /></label>
       {error && <p className="form-error">{error}</p>}
       <div className="admin-list">{users.map((user) => <button className="admin-user" key={user.id} onClick={() => setDetailUserId(user.id)}>{user.photos?.[0]?.url ? <img className="admin-user__photo" src={user.photos[0].url} alt="" /> : <div className="avatar-placeholder">{user.name.charAt(0).toUpperCase()}</div>}<span><b>{user.name}, {user.age}</b><small>{user.email} · {user.role === 'woman' ? 'Mujer' : 'Hombre'} · {user.city}</small><small>{adminStatusLabel(user.status)} · {user.approvedPhotoCount ?? 0}/{user.photoCount ?? 0} fotos aprobadas{user.isTestAccount ? ' · Prueba' : ''}</small></span><ChevronRight size={16} /></button>)}</div>
       {!usersLoading && users.length === 0 && <p className="admin-detail__empty">No hay usuarios con ese filtro.</p>}
       {usersLoading ? <Loading /> : users.length < userTotal && <button className="outline-button" onClick={() => void loadUsers({ scope: userScope, q: query, page: userPage + 1 })}>Cargar más ({userTotal - users.length} restantes)</button>}
     </section>}
     {tab === 'qa' && <AdminTestUsers onOpenMessages={(user) => { setMessagingIntent({ qaId: user.id }); setTab('support') }} onWriteToReal={(person) => { setMessagingIntent({ target: person }); setTab('support') }} onOpenUser={(userId) => setDetailUserId(userId)} />}
     {tab === 'moderation' && <section className="admin-panel admin-moderation-panel"><button type="button" className="admin-action-row" onClick={() => setTab('reports')}><span className="admin-action-row__icon"><Flag size={18} /></span><span><b>Denuncias de usuarios</b><small>{overview?.openReports ?? 0} activas · se revisan en la pestaña Denuncias</small></span><ChevronRight size={18} /></button>{error && <p className="form-error">{error}</p>}<div className="admin-panel-heading"><div><span className="eyebrow"><ImagePlus size={13} /> Fotos</span><h2>Fotos marcadas</h2></div><div className="admin-moderation-heading-actions"><span className="admin-count">{moderationCounts.pending + moderationCounts.review + moderationCounts.processing}</span><button type="button" className="outline-button" onClick={() => void analyzePhotos()} disabled={analyzingPhotos || moderationCounts.pending + moderationCounts.review + moderationCounts.processing === 0}>{analyzingPhotos ? 'Analizando…' : moderationCounts.pending ? 'Analizar hasta 100' : moderationCounts.review ? 'Reanalizar hasta 100' : 'Sin fotos nuevas'}</button></div></div>{moderationNotice && <p className="success-note">{moderationNotice}</p>}<p className="admin-test-intro">{moderationCounts.pending ? `Hay ${moderationCounts.pending} fotos nuevas para analizar. El lote admite hasta 100.` : moderationCounts.review ? `Hay ${moderationCounts.review} fotos en revisión. Puedes volver a analizarlas; seguirán esperando aprobación o rechazo manual.` : 'No hay fotos nuevas ni fotos en revisión.'} Las fotos rechazadas se eliminan del perfil y del almacenamiento.</p><div className="admin-photo-grid">{pendingPhotos.length ? pendingPhotos.map((photo) => <div className="admin-photo-card" key={photo.id}><img src={photo.url} alt={`Foto de ${photo.owner?.name ?? 'usuario'}`} /><small>{photo.owner ? `${photo.owner.name}, ${photo.owner.age} · ${photo.owner.city}` : 'Usuario eliminado'}</small>{photo.moderationReason && <small>{photo.moderationReason}</small>}<div className="admin-actions"><button className="outline-button admin-approve-button" onClick={() => void moderate(`/api/admin/photos/${photo.id}/approve`)}><Check size={14} /> Aprobar imagen</button><button className="outline-button admin-reject-button" onClick={() => void moderate(`/api/admin/photos/${photo.id}/reject`, '¿Rechazar y eliminar esta imagen? Esta acción también la retira del almacenamiento.') }><Trash2 size={14} /> Rechazar imagen</button></div></div>) : <p className="chat-empty">No hay fotos pendientes.</p>}</div></section>}
     {tab === 'reports' && <AdminSafetyReports onOpenUser={(userId) => setDetailUserId(userId)} onCountsChanged={() => { void apiRequest<{ data: AdminOverview }>('/api/admin/overview').then((response) => setOverview(response.data)).catch(() => undefined) }} />}
    {tab === 'gifts' && <AdminGifts />}
     {tab === 'support' && <AdminMessaging intent={messagingIntent} onIntentConsumed={clearMessagingIntent} onOpenUser={(userId) => setDetailUserId(userId)} onSummary={setMessagingSummary} />}
   </section>{detailUserId && <AdminUserDetail userId={detailUserId} onClose={() => setDetailUserId(null)} onChanged={() => { void loadUsers({ scope: userScope, q: query, page: 1 }); void apiRequest<{ data: AdminOverview }>('/api/admin/overview').then((response) => setOverview(response.data)).catch(() => undefined) }} />}{moderationPolicyOpen && <ModerationPolicyModal onClose={() => { setModerationPolicyOpen(false); setModerationPolicyAcknowledged(true) }} />}<nav className="admin-tabs" aria-label="Navegación administrativa">{tabButton('overview', 'Inicio', Sparkles)}{tabButton('users', 'Usuarios', UserRound)}{tabButton('qa', 'QA', ImagePlus)}{tabButton('reports', 'Denuncias', Flag, overview?.urgentReports ?? 0)}{tabButton('moderation', 'Fotos', ShieldCheck)}{tabButton('gifts', 'Regalos', Gift)}{tabButton('support', 'Mensajes', MessageSquare, messagingBadge)}</nav></main>
}

function ModerationPolicyModal({ onClose }: { onClose: () => void }) {
  return createPortal(<div className="overlay admin-policy-overlay"><section className="safety-modal admin-policy-modal" role="dialog" aria-modal="true" aria-labelledby="moderation-policy-title"><div className="admin-policy-modal__icon"><AlertTriangle size={23} /></div><span className="eyebrow">Aviso de cumplimiento</span><h2 id="moderation-policy-title">Revisa cada foto antes de aprobarla</h2><p>No apruebes desnudez, contenido sexual explícito, menores ni material ilegal. La moderación automática ayuda, pero la decisión final requiere revisión humana.</p><p>Si las tiendas detectan contenido de desnudez, pueden cancelar Sugar y retirarla de sus tiendas. Usa <b>Rechazar imagen</b> cuando tengas dudas.</p><button type="button" className="button button--primary button--wide" onClick={onClose}>Entendido, continuar</button></section></div>, document.body)
}

function SafetyModal({ target, matchId, messageOptions, onClose, onDone }: { target: BackendUser; matchId?: string; messageOptions?: ReportableMessage[]; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const block = async () => {
    if (!window.confirm(`¿Bloquear a ${target.name}? Ya no verás su perfil y no podrán conversar.`)) return
    setBusy(true); setError('')
    try {
      await apiRequest('/api/blocks', { method: 'POST', body: JSON.stringify({ targetUserId: target.id }) })
      onDone()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo bloquear a esta persona.') }
    finally { setBusy(false) }
  }
  return createPortal(<div className="overlay"><section className="safety-modal" role="dialog" aria-modal="true" aria-labelledby="safety-title">
    <button className="modal-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button>
    <span className="eyebrow"><Flag size={13} /> Denunciar o bloquear</span>
    <h2 id="safety-title">{target.name}</h2>
    <p>Tu denuncia es confidencial: {target.name} no sabrá quién la envió.</p>
    <SafetyReportForm target={{ id: target.id, name: target.name }} matchId={matchId} messageOptions={messageOptions} allowBlock onDone={onClose} onBlockedDone={onDone} />
    {error && <p className="form-error">{error}</p>}
    <div className="safety-block"><p>¿No quieres volver a ver a esta persona?</p><button className="outline-button" onClick={() => void block()} disabled={busy}>{busy ? 'Bloqueando…' : `Bloquear a ${target.name}`}</button></div>
  </section></div>, document.body)
}

function DeleteAccountModal({ onClose, onDeleted }: { onClose: () => void; onDeleted: () => void }) {
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const remove = async (event: FormEvent) => {
    event.preventDefault()
    if (!password) return setError('Escribe tu contraseña para confirmar.')
    if (!confirmed) return setError('Confirma que entiendes que tus datos se borrarán.')
    setBusy(true); setError('')
    try {
      await apiRequest('/api/profile', { method: 'DELETE', body: JSON.stringify({ password }) })
      onDeleted()
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'No se pudo eliminar la cuenta.') }
    finally { setBusy(false) }
  }
  return createPortal(<div className="overlay"><section className="safety-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title">
    <button className="modal-close" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={19} /></button>
    <span className="eyebrow"><ShieldCheck size={13} /> Eliminar cuenta</span>
    <h2 id="delete-title">¿Eliminar tu cuenta?</h2>
    <p>Se borrarán tu perfil, tus fotos, tus matches y tus mensajes. Esta acción no se puede deshacer.</p>
    <form className="form-stack" onSubmit={(event) => void remove(event)}>
      <label className="field-label">Contraseña<input className="text-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>
      <label className="consent-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>Entiendo que mis datos se borrarán y que no podré recuperarlos.</span></label>
      {error && <p className="form-error">{error}</p>}
      <button className="button button--primary button--wide" type="submit" disabled={busy}>{busy ? 'Eliminando…' : 'Eliminar mi cuenta'}</button>
    </form>
  </section></div>, document.body)
}

function NotificationsToggle({ user, onUserUpdated }: { user: BackendUser; onUserUpdated: (updated: BackendUser) => void }) {
  const [enabled, setEnabled] = useState(user.notificationsEnabled ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toggle = async (value: boolean) => {
    setBusy(true); setError(''); setEnabled(value)
    try {
      const response = await apiRequest<{ data: BackendUser }>('/api/profile', { method: 'PATCH', body: JSON.stringify({ notificationsEnabled: value }) })
      setEnabled(response.data.notificationsEnabled ?? value)
      onUserUpdated(response.data)
    } catch (caught) {
      setEnabled(!value)
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar tu preferencia.')
    } finally { setBusy(false) }
  }
  return <div className="profile-toggle"><label className="consent-check"><input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => void toggle(event.target.checked)} /><span>Recibir avisos por correo cuando tenga un nuevo match.</span></label>{error && <p className="form-error">{error}</p>}</div>
}

function PageTitle({ icon, eyebrow, title, subtitle }: { icon: React.ReactNode; eyebrow: string; title: string; subtitle: string }) { return <header className="page-title"><span className="eyebrow">{icon} {eyebrow}</span><h1>{title}</h1><p>{subtitle}</p></header> }
function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) { return <div className="empty-card empty-card--rich"><div className="empty-card__icon">{icon}</div><div className="empty-card__copy"><h2>{title}</h2><p>{text}</p></div>{action}</div> }
function Loading() { return <div className="loading-card" role="status" aria-label="Cargando"><SugarLoader /></div> }

const pendingCheckoutStorageKey = 'sugar:checkout-pending'
function hasPendingCheckout(): boolean {
  try { return window.sessionStorage.getItem(pendingCheckoutStorageKey) === '1' }
  catch { return false }
}
function setPendingCheckout(pending: boolean) {
  try {
    if (pending) window.sessionStorage.setItem(pendingCheckoutStorageKey, '1')
    else window.sessionStorage.removeItem(pendingCheckoutStorageKey)
  } catch { /* Storage can be disabled; the in-memory guard still applies. */ }
}

export default function App() {
  const pathname = window.location.pathname
  const isAdminPath = pathname === '/admin'
  const legalKind: LegalKind | null = pathname === '/terminos' ? 'terms' : pathname === '/privacidad' ? 'privacy' : pathname === '/eliminar-cuenta' ? 'delete' : pathname === childSafetyStandardsPath ? 'child-safety' : null
  const [user, setUser] = useState<BackendUser | null>(null)
  const [stage, setStage] = useState<'welcome' | 'auth' | 'setup'>('welcome')
  const [authMode, setAuthMode] = useState<AuthMode>('register')
  const [credentials, setCredentials] = useState<AuthCredentials | null>(null)
  const [registrationDraft, setRegistrationDraft] = useState<RegistrationDraft | null>(null)
  const [offer, setOffer] = useState<Offer | null>(null)
  const [paymentReturn, setPaymentReturn] = useState<'success' | 'cancelled' | null>(() => {
    const value = new URLSearchParams(window.location.search).get('payment')
    return value === 'success' || value === 'cancelled' ? value : null
  })
  const [paymentSessionId, setPaymentSessionId] = useState(() => new URLSearchParams(window.location.search).get('session_id'))
  const suppressOfferAfterCheckout = useRef(paymentReturn === 'success' || hasPendingCheckout())
  const [booting, setBooting] = useState(!isAdminPath && !legalKind)
  const receiveNativePaymentReturn = useCallback((rawUrl: string) => {
    let url: URL
    try { url = new URL(rawUrl) } catch { return }
    if (url.protocol !== 'sugar:' || url.hostname !== 'payment' || url.pathname !== '/return') return
    const result = url.searchParams.get('payment')
    if (result !== 'success' && result !== 'cancelled') return
    setPaymentSessionId(url.searchParams.get('session_id'))
    setPaymentReturn(result)
    void Browser.close().catch(() => undefined)
  }, [])
  useEffect(() => {
    if (isAndroidApp()) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('native_return') !== '1') return
    const result = params.get('payment')
    if (result !== 'success' && result !== 'cancelled') return
    const appReturnUrl = new URL('sugar://payment/return')
    appReturnUrl.searchParams.set('payment', result)
    const sessionId = params.get('session_id')
    if (sessionId) appReturnUrl.searchParams.set('session_id', sessionId)
    const plan = params.get('plan')
    if (plan) appReturnUrl.searchParams.set('plan', plan)
    window.location.href = appReturnUrl.toString()
  }, [])
  useEffect(() => {
    if (!isAndroidApp()) return
    const listener = CapacitorApp.addListener('appUrlOpen', ({ url }) => receiveNativePaymentReturn(url))
    void CapacitorApp.getLaunchUrl().then((launch) => {
      if (launch?.url) receiveNativePaymentReturn(launch.url)
    }).catch(() => undefined)
    return () => { void listener.then((subscription) => subscription.remove()) }
  }, [receiveNativePaymentReturn])
  useEffect(() => {
    // La API responde PAYMENT_REQUIRED (402) con la oferta; apiRequest lo publica aquí.
    const onPaymentRequired = (event: Event) => {
      if (!suppressOfferAfterCheckout.current) setOffer((event as CustomEvent<Offer>).detail)
    }
    window.addEventListener('dibot:payment-required', onPaymentRequired)
    return () => window.removeEventListener('dibot:payment-required', onPaymentRequired)
  }, [])
  useEffect(() => {
    if (!paymentReturn) return
    if (paymentReturn === 'success') {
      suppressOfferAfterCheckout.current = true
      setPendingCheckout(true)
      setOffer(null)
    }
    const params = new URLSearchParams(window.location.search)
    params.delete('payment')
    params.delete('session_id')
    params.delete('native_return')
    params.delete('plan')
    const search = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`)
  }, [paymentReturn])
  useEffect(() => {
    if (isAdminPath || legalKind) return
    apiRequest<{ data: { user: BackendUser } | null; offer?: Offer | null }>('/api/auth/me')
      .then((response) => {
        if (response.data?.user && response.data.user.role !== 'admin') {
          setUser(response.data.user)
          if (response.data.user.status === 'active' && !suppressOfferAfterCheckout.current) {
            suppressOfferAfterCheckout.current = false
            setPendingCheckout(false)
          }
        }
        if (response.offer && paymentReturn !== 'success' && !suppressOfferAfterCheckout.current) setOffer(response.offer)
      })
      .catch(() => undefined)
      .finally(() => setBooting(false))
  }, [isAdminPath, legalKind, paymentReturn])
  const login = async (loginCredentials: AuthCredentials) => {
    try {
      const response = await apiRequest<{ data: { user: BackendUser | null; offer?: Offer | null }; resumeRegistration?: boolean; acceptedTerms?: boolean; draft?: RegistrationDraft | null }>('/api/auth/login', { method: 'POST', body: JSON.stringify(loginCredentials) })
      if (response.resumeRegistration) {
        setCredentials({ ...loginCredentials, acceptedTerms: response.acceptedTerms === true })
        setRegistrationDraft(response.draft ?? null)
        setStage('setup')
        return
      }
      if (!response.data.user) throw new Error('No se encontró una cuenta con esos datos.')
      setUser(response.data.user)
      if (response.data.user.status === 'active') {
        suppressOfferAfterCheckout.current = false
        setPendingCheckout(false)
      }
      if (response.data.offer && !suppressOfferAfterCheckout.current) setOffer(response.data.offer)
    } catch (caught) { window.alert(caught instanceof ApiError ? caught.message : 'Correo o contraseña incorrectos.') }
  }
  const openAuth = (mode: AuthMode) => {
    setAuthMode(mode)
    setStage('auth')
  }
  const closePaymentReturn = (confirmed: boolean) => {
    const stillPending = paymentReturn === 'success' && !confirmed
    suppressOfferAfterCheckout.current = paymentReturn === 'success'
    setPendingCheckout(stillPending)
    setOffer(null)
    setPaymentReturn(null)
    setPaymentSessionId(null)
  }
  if (isAdminPath) return <Admin onExit={() => { window.location.href = '/' }} />
  if (legalKind) return <LegalPage kind={legalKind} />
  if (booting) return <main className="boot-screen"><Loading /></main>
  if (!user && paymentReturn) return <><Welcome onStart={openAuth} /><PaymentReturnModal result={paymentReturn} sessionId={paymentSessionId} onClose={closePaymentReturn} onUserUpdated={setUser} /></>
  if (!user && stage === 'welcome') return <Welcome onStart={openAuth} />
  if (!user && stage === 'auth') return <Auth initialMode={authMode} onRegister={(value) => { setCredentials(value); setRegistrationDraft(null); setStage('setup') }} onLogin={(value) => void login(value)} />
  if (!user && stage === 'setup' && credentials) return <Setup credentials={credentials} registrationDraft={registrationDraft} onComplete={(created, registrationOffer) => { setRegistrationDraft(null); setUser(created); if (registrationOffer) setOffer(registrationOffer) }} />
  if (!user) return <Welcome onStart={openAuth} />
  const logout = async () => {
    await unregisterPushToken()
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    suppressOfferAfterCheckout.current = false
    setPendingCheckout(false)
    setUser(null)
    setStage('welcome')
  }
  return <>
    <Shell user={user} onLogout={() => void logout()} onUserUpdated={setUser} onAccountDeleted={() => { setUser(null); setStage('welcome') }} />
    {offer && !paymentReturn && <OfferModal offer={offer} onClose={() => setOffer(null)} onUserUpdated={setUser} />}
    {paymentReturn && <PaymentReturnModal result={paymentReturn} sessionId={paymentSessionId} onClose={closePaymentReturn} onUserUpdated={setUser} />}
  </>
}
