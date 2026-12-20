# App Manifest

Este archivo es un contexto compacto y persistente para Dibot. Actualízalo cuando cambien las rutas, entidades, roles o integraciones.

## Identidad

- Nombre: Sugar.
- Tipo: aplicación móvil web de citas entre adultos.
- Audiencia: personas mayores de 18 años en México; Descubrir muestra perfiles de todas las ciudades, filtrando solo por género (el otro rol).
- Modelo: hombres de 50 años o más se registran gratis (quienes se registraron gratis con 35+ antes del 2026-12-20 conservan el acceso, plan `free_35_plus`); hombres menores de 50 ven al entrar el pop-up de Sugar Premium $199; ellos y las mujeres pueden ver hasta 10 perfiles/deslizar gratis antes de comprar el Paquete semanal de $49 MXN (suscripción que se renueva cada 7 días hasta cancelarla). Las cuentas sujetas al pase pueden abrir sus matches y enviar un primer mensaje normal; ese mensaje se entrega y ofrece el pase una sola vez. Después, el chat mantiene una acción fija para comprar sin volver a abrir el modal en cada intento. Se requiere Sugar Premium de $199 MXN al mes para regalos y compartir teléfonos. Stripe es el proveedor actual; los valores de regalos son referencias y no se cobran.

## Producto

- Funciones principales: registro de adultos, 3 fotos, descubrimiento con me gusta o pasar, matches, chat con controles de acceso, regalos simbólicos Premium, soporte y panel administrativo.
- Flujos: bienvenida → correo, contraseña y aceptación de términos/privacidad → perfil → datos básicos con país México y selección de ciudad → confirmación expresa de mayoría de edad → 3 fotos → biografía → descubrir → match → chat. El registro incompleto se guarda como borrador cifrado con contraseña hasheada y se retoma al iniciar sesión.
- Rutas de la app: `/`, `/terminos`, `/privacidad`, `/eliminar-cuenta`, `/child-safety` (estándares de seguridad infantil), `/admin`.
- Rutas de la API: `/api/auth/*`, `/api/profile`, `/api/profile/photos`, `/api/discover`, `/api/swipes`, `/api/likes`, `/api/chat-requests`, `/api/notifications`, `/api/notifications/read`, `/api/push/tokens`, `/api/matches`, `/api/matches/:id/accept`, `/api/matches/:id/decline`, `/api/matches/:id/messages`, `/api/matches/:id/gifts`, `/api/gifts/*`, `/api/billing/*`, `/api/webhooks/stripe`, `/api/support/:id/messages`, `/api/safety-reports` (GET/POST), `/api/safety-reports/reasons`, `/api/reports` (compatibilidad), `/api/blocks`, `/api/admin/safety-reports` (+ `/:id`, `/:id/status`, `/:id/actions`, `/:id/notify`), `/api/admin/messaging/*`, `/api/admin/support/*` y `/api/admin/qa/*` (bandeja dividida y actuar como perfiles QA), `/api/admin/*` (incluye administración de cuentas y fotos de QA), `/api/storage/*`, `/api/health`, `/api/meta`, `/api/meta/mexican-cities`.
- Entidades Turso: `app_meta`, `registration_leads` (borradores de registro), `users` (incluye `terms_accepted_at`, `weekly_access_until`, `premium_until` e `is_test_account`), `user_photos`, `swipes`, `matches`, `messages`, `support_messages`, `gift_categories`, `gift_catalog`, `subscriptions`, `payment_events`, `notification_logs`, `user_notifications` (avisos en la app), `push_tokens` (FCM), `blocks`, `safety_reports` (denuncias; reemplaza a `reports`, cuyas filas se copiaron) y `safety_report_events` (historial de revisión) y `admin_thread_reads` (lecturas del admin por hilo) y `match_reads` (última lectura de cada participante por chat, para no leídos). `users.qa_premium` habilita Premium de prueba en cuentas QA. `matches` tiene `status` (`mutual`, `request`, `declined`) y `requested_by`.
- Roles: `man` y `woman` ven perfiles del otro rol. `admin` solo entra por `/admin`, sin enlace en la navegación pública.
- Visibilidad: Descubrir muestra perfiles activos del otro género de cualquier ciudad, con tres fotos aprobadas. Las cuentas QA (incluidos los perfiles `*.demo@example.com`) pueden mostrar fotos pendientes, pero las fotos rechazadas nunca se publican. Cuando se acaban los perfiles nuevos, se reciclan al azar sin repetir de inmediato los recién vistos. Las mujeres ven el cargo y salario declarados en perfiles de hombres; los datos de cuenta permanecen privados.
- Me gusta y solicitudes: cada me gusta sin match avisa a la otra persona ("Le gustas a X") en la app y por push. Matches muestra la sección **Les gustas** para responder. Tras dar me gusta, la app ofrece enviar un mensaje como **solicitud de chat**; quien la recibe puede aceptarla (se vuelve match), responderla (también la acepta) o ignorarla. Se aplican las mismas reglas de mensaje gratis y Premium.
- Ciudad: catálogo completo de ciudades y estados de México, con alias (CDMX, GDL, MTY…) y opción de escribir una ciudad que no esté en la lista.
- QA: `/admin` → **QA** lista solo las cuentas con `is_test_account = true`, permite crear perfiles activos con credenciales de prueba y cambiar sus tres fotos desde el catálogo `/profiles/`. La moderación sigue disponible de forma independiente.

## Integraciones

- Turso: base persistente. Los cambios de esquema van en migraciones no destructivas.
- R2: fotos de perfil privadas, con URLs firmadas de una hora.
- Auth: sesión en cookie HttpOnly y SameSite=Lax, firmada con `AUTH_SESSION_SECRET`.
- Correo (PENDIENTE, desactivado con `EMAILS_ENABLED = false` hasta verificar dominio): Resend (`api/email.ts`, `RESEND_API_KEY` y `RESEND_FROM` en `.env.live`, inyectados por `scripts/publish.ts`). Envía bienvenida, recordatorio de pago (máx. 1 cada 3 días), confirmación y fallo de pago, y avisos de match, solicitud, mensaje y regalo (máx. 1 por hora por conversación). Deduplicación en `notification_logs`.
- Push: `@capacitor/push-notifications` en Android con FCM HTTP v1. El servidor necesita `FIREBASE_SERVICE_ACCOUNT_JSON` (o `_BASE64`); Android necesita `android/app/google-services.json`.
- Stripe Checkout diferencia navegador y Android: en Android abre Checkout en una pestaña segura y regresa por el esquema verificado por la app `sugar://payment/return`; en web conserva el regreso a la página del navegador.

## Reglas especiales

- Mobile-first, con textos en español.
- Los regalos son mensajes simbólicos entre matches adultos, voluntarios y sin intercambio por compañía, citas, contenido o servicios sexuales. El precio es referencial; no se cobran ni entregan bienes.
- Registro: edad declarada de 18+ y confirmación expresa obligatoria en pantalla propia; no se verifica documento ni biometría.
- Denuncias y bloqueos: Perfil → Seguridad y ayuda → **Reportar un problema** (formulario con motivos, incluida EASI, y descripción), denuncias desde perfiles (Descubrir) y chats (mensaje concreto + bloqueo), confirmación con referencia y **Mis denuncias**. EASI y posible menor se marcan urgentes y avisan por correo al responsable (`SAFETY_CONTACT_EMAIL`, envío con `AGENTMAIL_API_KEY`). `/admin` → **Denuncias** revisa, resuelve y modera. Estándares públicos: https://appsfactory.com.co/child-safety/sugar. Eliminación de cuenta y moderación de fotos están implementadas.
- Moderación de fotos: las imágenes nuevas se clasifican desde el servidor con OpenAI Moderation API. Las imágenes permitidas se aprueban automáticamente; las marcadas quedan rechazadas o en revisión. El panel admin permite analizar hasta 100 fotos nuevas por lote y decidir manualmente **Aprobar imagen** o **Rechazar imagen**; rechazar elimina la foto del perfil y del storage.
- Administración de mensajes: `/admin` tiene una bandeja unificada por usuario con no leídos, soporte y actividad de matches. Las cuentas QA pueden abrirse en una vista administrativa separada para inspeccionar sus conversaciones sin mezclar la sesión del usuario.
