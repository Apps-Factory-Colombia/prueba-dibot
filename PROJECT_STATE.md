# Project State

Estado compacto de la última operación válida. Dibot debe actualizarlo al terminar un create/update.

## Bandeja admin dividida, QA Premium, semanal recurrente, teléfonos partidos y scroll en tablet (2026-12-09)

- **Paquete semanal $49 recurrente**: Checkout del semanal ahora es `mode: subscription` con precio en línea `recurring: week` (los Price IDs semanales de Stripe eran de pago único y ya no se usan). `invoice.paid` renueva 7 días (`grantWeeklyAccess`), `invoice.payment_failed` y la cancelación dejan la cuenta en `pending_payment`. Sesiones antiguas en modo `payment` siguen aceptándose. Textos de oferta, plan y términos actualizados. Quien pagó antes con pago único no se renueva solo: al vencer verá la oferta recurrente.
- **Teléfonos partidos**: `api/contact-guard.ts` detecta mensajes seguidos del mismo remitente que solo contienen números (o números escritos) y suman 8+ dígitos en 30 min. Se bloquea el envío sin Premium (402) y se ocultan esos mensajes a quien no es Premium.
- **Premium de prueba**: columna `users.qa_premium` (migración 0018). Las cuentas QA con Premium de prueba envían regalos, chatean sin límite y comparten contacto sin pagar; activarlo también las activa. Toggle por cuenta y masivo (por rol) en QA y en Mensajes.
- **Bandeja administrativa** (`api/admin-messaging.ts`, `src/components/app/AdminMessaging.tsx`, reemplaza a `AdminInbox.tsx`): dos buzones con contadores propios. *Soporte técnico* (Sin responder / No leídos / Todos, responder como Soporte Sugar con aviso push, escribir a cualquier usuario). *Perfiles de prueba* (lista QA con no leídos, "Actuando como" el perfil, conversaciones, responder, Nuevo mensaje a usuarios reales o QA del otro rol: crea solicitud de chat o match directo si ya hubo me gusta, con aviso). Lecturas por hilo en `admin_thread_reads`. Consultas agregadas (0,2–0,5 s) y caché de URLs firmadas de fotos. La navegación conserva perfil, filtros y búsqueda al volver.
- **Pestaña QA**: selector De prueba / Reales (usuarios reales por rol con "Escribir desde QA" y "Ficha"); filtros conservados al ir y volver de Mensajes.
- **Scroll Matches/Chats**: `.matches-body` y `.chat-sections` pasan de grid a flex con altura acotada; antes el grid comprimía las tarjetas con `overflow: hidden` y ocultaba filas en tablet. Verificado con gestos táctiles en 820×1180, 1180×820 y 390×844.
- **Android**: versionCode 9, versionName 1.8.

## Denuncias y estándares de seguridad infantil para Google Play (2026-12-08)

- **Motivo**: rechazo de Google Play por la política de estándares de seguridad infantil (EASI/CSAE).
- **Datos**: tablas `safety_reports` (motivo, descripción, contexto general/perfil/chat, cuenta y mensaje denunciados, evidencia JSON, prioridad, estado `open`/`in_review`/`resolved`/`dismissed`, resolución, acciones, aviso) y `safety_report_events` (historial). Migración `drizzle/0017_safety_reports.sql`, aplicada también en `api/db/ensure-schema.ts` mediante `api/db/safety-schema.ts`; copia los `reports` antiguos sin borrar nada.
- **API** (`api/safety.ts`): `POST/GET /api/safety-reports`, `GET /api/safety-reports/reasons`, `POST /api/reports` (compatibilidad con APK antiguas), `GET /api/admin/safety-reports`, `GET /api/admin/safety-reports/:id`, `POST …/:id/status`, `POST …/:id/actions` (`suspend_target`, `reactivate_target`, `remove_message`, `remove_target_photos`, `block_for_reporter`), `POST …/:id/notify`. Límite de 20 denuncias por usuario y día. `/api/admin/reports` y su `resolve` leen la nueva tabla.
- **Aviso al responsable** (`api/safety-notify.ts`): motivos EASI y posible menor → prioridad urgente y correo a `SAFETY_CONTACT_EMAIL` (por defecto appsfactorycolombia@gmail.com) vía AgentMail (`AGENTMAIL_API_KEY`, `AGENTMAIL_INBOX_ID`) o `EMAIL_API_URL`. `scripts/publish.ts` inyecta esos valores desde `.env`/`.env.live` de Sugar. **Pendiente**: configurar `AGENTMAIL_API_KEY`; mientras tanto el estado queda `not_configured` y el panel lo muestra.
- **App** (`src/components/app/SafetyCenter.tsx`, `safety-reasons.ts`): Perfil → **Seguridad y ayuda** (Reportar un problema, Mis denuncias, Estándares de seguridad infantil). El modal de Descubrir/Chat usa el mismo formulario; en chat permite elegir un mensaje concreto y bloquear. Confirmación con referencia `SR-XXXXXXXX`. Página interna `/child-safety`.
- **Admin**: nueva pestaña **Denuncias** (filtros Activas/Urgentes/Resueltas/Cerradas/Todas, detalle con evidencia, conversación, fotos, acciones e historial). La pestaña Mod. pasó a llamarse **Fotos**. El resumen muestra denuncias activas y urgentes.
- **Web pública**: `studioix-next-master` → `/child-safety/sugar`; `/estandares-seguridad-infantil/sugar` redirige allí.
- **Prueba funcional**: `scripts/test-safety-reports.ts` (36 comprobaciones correctas contra Turso de producción con cuentas QA; las denuncias de prueba quedaron cerradas y los estados de las cuentas QA restaurados).
- **Revisor de Google**: cuenta QA `revision.play@sugar.test` (credenciales en `android-release/PLAY_REVIEW_ACCESS.txt`, fuera de git). Guía en `docs/GOOGLE_PLAY_SEGURIDAD_INFANTIL.md`.
- **Android**: versionCode 8, versionName 1.7.

## Descubrir sin ciudad, me gusta con aviso, solicitudes de chat, push y admin (2026-11-29)

- **Descubrir**: se quitó el filtro por ciudad y país; solo filtra por género, estado activo, bloqueos y fotos (usuarios reales: 3 fotos aprobadas; QA: no rechazadas). Los perfiles `*.demo@example.com` ya no se ocultan en producción y quedan marcados como `is_test_account`. Al agotarse los perfiles nuevos, `/api/discover?exclude=` recicla al azar evitando los recién vistos.
- **Bug de carga infinita corregido** (`Discover` en `src/App.tsx`): el efecto de recarga cancelaba su propia petición al cambiar `reloading`, que nunca volvía a `false`. Ahora la baraja es una cola, cada petición lleva número de secuencia, los indicadores siempre se apagan en `finally`, se precarga cuando quedan 2 tarjetas y se espera a que se guarden los swipes antes de pedir más (evita repetir perfiles). Si no hay nada, estado vacío con **Buscar de nuevo**.
- **Me gusta**: cada like sin match crea `user_notifications` (kind `like`, máximo uno por persona cada 24 h) y envía push "Le gustas a X". `GET /api/likes` alimenta la sección **Les gustas** en Matches (me gusta de vuelta = match). Tras dar me gusta aparece un aviso con **Escribir**.
- **Solicitud de chat**: `POST /api/chat-requests` exige un like previo y crea `matches.status = 'request'` con `requested_by`. Quien la envía no puede escribir más hasta que acepten. Quien la recibe ve **Solicitudes de mensaje** en Chats y puede **Aceptar** (`/api/matches/:id/accept`), responder (también acepta) o **Ignorar** (`decline`). Regalos y avisos semanales solo cuentan matches `mutual`. Se respetan el mensaje gratis, el pase semanal y Premium para contactos.
- **Ciudades**: `api/locations.ts` incluye todas las ciudades y los 32 estados de México, alias (CDMX, GDL, MTY, Edomex…) y acepta texto libre validado. El selector muestra **Usar «texto»** cuando la ciudad no está.
- **Push nativo**: `@capacitor/push-notifications@8.1.3` (bun.lock actualizado; gradle y `capacitor.plugins.json` registrados), `src/lib/push.ts` (permiso, canal `sugar_default`, token a `POST /api/push/tokens`, abrir pestaña al tocar) y `api/push.ts` (FCM HTTP v1 con JWT propio, sin dependencias). Falta: `android/app/google-services.json` y `FIREBASE_SERVICE_ACCOUNT_JSON` en el servidor. En la app también hay avisos internos (sondeo cada 30 s, toast y badges en Matches/Chats).
- **Admin**: resumen con usuarios reales, nuevos en 30 días, matches, me gusta y estado de Firebase; lista con filtro Reales/Prueba/Todos, paginación de 50 y conteo de fotos aprobadas; ficha completa `GET /api/admin/users/:id` con fotos (aprobar/rechazar/ampliar), datos, actividad, conexiones, mensajes, reportes y pagos; suspender o reactivar.
- **Esquema**: migración `drizzle/0016_likes_requests_push.sql` + `api/db/ensure-schema.ts`, que aplica los mismos cambios de forma idempotente en el primer request a `/api/*` (no destructivo).
- Validaciones: TypeScript app/server/node, ESLint del proyecto, `bun install --frozen-lockfile`, build Vite + esbuild y prueba E2E de la API con SQLite local (descubrir multi-ciudad, like, solicitud, aceptar, reciclado, ciudades, admin). Respaldo previo en `Claude outputs/backup-2026-11-29/`.
- **Publicado** en `https://sugar-daddy.dibot.co/` (Stripe Live), runs `5bcbefdc-f82b-45cb-8a3b-527c19894762` y `529564eb-55c3-4e42-9f31-ac1b3cc95a6a` (corrección de layout de Matches/Chats). Firebase: `android/app/google-services.json` y `FIREBASE_SERVICE_ACCOUNT_BASE64` en `.env`/`.env.live`; `scripts/publish.ts` inyecta la cuenta de servicio en el bundle privado (`__SUGAR_FIREBASE_SA_B64__`) porque el gateway no pasa variables personalizadas. Producción reporta `pushConfigured: true`.
- Android 1.6 (versionCode 7) firmado: `android-release/Sugar-1.6-release.apk` y `.aab`, con `@capacitor/push-notifications`.
- QA en producción con el navegador: registro completo (ciudad libre, 3 fotos aprobadas por moderación), Descubrir con 66 perfiles de 16 ciudades, like + aviso, solicitud de chat, aceptación, badges, Matches/Chats y admin (resumen, filtros, ficha, mensajes). Las dos cuentas de QA se eliminaron después con todos sus registros.
- **Permiso de notificaciones** (run `8bc282ca-906a-4a91-a307-ef0b545303e8`): ya no se pide solo al abrir. Al entrar a la app (sesión iniciada) aparece a los 1,5 s una hoja propia "Entérate cuando le gustas a alguien"; **Activar** muestra el permiso del sistema. "Ahora no" la pospone 3 días. Con la app anterior a la 1.6 (sin módulo nativo) la hoja pide actualizar en Google Play (se pospone 2 días). Si el permiso ya fue concedido, el dispositivo se registra en silencio. Eliminar cuenta ahora borra también eventos de moderación, lecturas del admin y borradores de registro.

## Publicación Stripe Live (2026-11-23)

- Se publicó el build actual con `STRIPE_MODE=live`, la clave `sk_live_` y el webhook live configurados desde `.env.live`; no se mostraron valores secretos.
- Verificación pública: web y `/api/health` HTTP 200. Login QA y creación de Checkout devolvieron una sesión `cs_live_` sin completar ningún pago.
- La configuración Capacitor mantiene `server.url=https://sugar-daddy.dibot.co`, por lo que la app Android instalada carga este runtime publicado y usará Stripe Live al crear una sesión nueva. Requiere conexión a internet; las tarjetas de prueba ya no aplican.
- Run publicado: `0641b0ef-72aa-4e85-a1d3-c85854812ee8`.

## Restauración de fotos marcadas y reanálisis seguro (2026-11-22)

- El informe `C:/Users/vasqu/AppData/Local/Temp/qa-moderation-report.json` tenía 23 fotos marcadas por `sexual`. El segundo análisis había dejado 22 como `rejected`, por eso no aparecían en Moderación; las 23 se restauraron a `review` para decisión manual y se registró el evento de moderación.
- `POST /api/admin/photos/analyze` vuelve a aceptar fotos `pending` y `review`, con límite de 100. Si una foto ya estaba en `review`, una respuesta limpia de OpenAI conserva `review`; nunca desaparece de la cola hasta que el administrador elige Aprobar o Rechazar.
- La UI cambia a **Reanalizar hasta 100** cuando no hay fotos nuevas pero sí fotos en revisión. El contador muestra toda la cola y mantiene **Aprobar imagen** y **Rechazar imagen**.
- Validaciones: TypeScript app/server, ESLint, contratos, build web, verificación directa de las 23 fotos, bundle web, health HTTP 200 y gateway smoke. Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test, run `246ab0c9-c7dd-4660-b5f3-24c3f1b703b1`.

## Moderación manual y análisis masivo estable (2026-11-22)

- Moderación mantiene **Aprobar imagen** y **Rechazar imagen**. Aprobar marca la foto como permitida; rechazar confirma la acción, elimina la foto del perfil y borra su objeto de storage.
- Al entrar por primera vez a **Mod.** aparece un aviso de cumplimiento: no aprobar desnudez, contenido sexual explícito, menores ni material ilegal; las tiendas pueden cancelar y retirar Sugar si detectan ese contenido.
- `POST /api/admin/photos/analyze` procesa solo fotos nuevas `pending`, reclama la cola como `processing`, recupera procesos atascados de más de 10 minutos y mantiene el límite de 100 con diez trabajadores. La UI usa un timeout de 180 segundos para que el lote no se corte con el timeout general de 20 segundos.
- `/api/admin/photos/pending` devuelve conteos separados de fotos nuevas, en revisión y en proceso. La UI deja claro cuándo las fotos ya analizadas esperan decisión manual y desactiva el análisis si no hay fotos nuevas.
- Validaciones: TypeScript app/server, ESLint, contratos, build web, gateway smoke y health HTTP 200. Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test, run `ecaa71f1-749a-49eb-889a-1eec2270e602`.

## Moderación masiva y limpieza de cuentas QA (2026-11-22)

- Las 23 fotos marcadas por OpenAI quedaron en `review` dentro de Moderación para usar **Rechazar imagen**, que elimina el registro y el objeto de storage. No se borraron automáticamente.
- `/admin` ahora tiene **Analizar hasta 100**. `POST /api/admin/photos/analyze` limita cada ejecución a 100 fotos pendientes o en revisión, procesa en paralelo con OpenAI, convierte AVIF/HEIC/HEIF a PNG cuando hace falta, guarda el evento y actualiza el estado.
- Se movieron 45 cuentas cuyo nombre o correo contiene `demo`, `qa` o `prueba` a `is_test_account=true`. La base quedó con 118 QA y 14 cuentas reales. Se eliminó `hola@gmail.com` con sus 3 fotos y datos dependientes.
- Validaciones: TypeScript app/server, ESLint, contratos, smoke CRUD de Turso, verificación de 17 tablas, build web y comprobación de producción. Web y `/api/health` HTTP 200; gateway smoke correcto; el bundle contiene el botón y la ruta de análisis.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test, run `f0166617-daac-41ec-860f-1e14d0f68008`.

## Prueba de OpenAI Moderation sobre QA (2026-11-22)

- Se enviaron 219 imágenes de las 73 cuentas QA al endpoint servidor de OpenAI Moderation usando la clave únicamente en el proceso local; no se modificaron fotos, estados ni aprobaciones en Turso.
- Resultado: 121 aprobadas, 23 marcadas por la categoría `sexual` y 75 quedaron en revisión porque sus objetos de storage no existen. Las 6 imágenes AVIF que fallaron al primer intento se convirtieron temporalmente a PNG y fueron aprobadas por OpenAI.
- Las 23 marcadas pertenecen a Aurora Beltrán, Cecilia Ochoa, Luz María Ibarra, Bárbara Ríos, Marisol Acosta, Isabel Neri, Carolina Vega, Rocío Padilla, Diana Esquivel, Paulina Téllez, Mía Robles y Regina Fuentes. La categoría `sexual` es la señal del modelo; no se interpretó automáticamente como una confirmación humana de desnudez.
- Reporte local: `C:/Users/vasqu/AppData/Local/Temp/qa-moderation-report.json`. No se realizó publicación ni cambio de código.

## Nueva versión Android para Google Play (2026-11-22)

- Se incrementó `versionCode` de 5 a 6 y `versionName` de 1.4 a 1.5 en `android/app/build.gradle`.
- AAB firmado generado y copiado a `android-release/Sugar-1.5-release.aab`; SHA-256 `2AF2ABC3C0F380E9F0292DB4B6ECE3561A41CA7DA277E1CE0B6F8180C851455E`.
- Build `bundleRelease` correcto con la clave de subida existente. No se cambió el código web ni la configuración de Stripe.

## Escritura en chats de cuentas QA (2026-11-22)

- Los chats de match de una cuenta QA ya no son solo de lectura. El administrador puede escribir como la cuenta QA seleccionada desde la bandeja y desde la pantalla separada **Ver cuenta QA**; el mensaje se guarda en el match con el ID de esa cuenta para que aparezca en la conversación de prueba.
- Los matches de cuentas reales conservan la lectura desde el panel; soporte sigue permitiendo mensajes del administrador para cualquier cuenta.
- Se añadió `POST /api/admin/users/:userId/matches/:matchId/messages`, protegido para administrador y restringido a cuentas marcadas como QA y matches pertenecientes a esa cuenta.
- Archivos: `api/index.ts`, `src/components/app/AdminInbox.tsx` y este estado. No requiere migración.
- Validaciones: TypeScript app/server, ESLint, contratos, smoke CRUD de Turso, verificación de 17 tablas, build web y APK/AAB correctos. El endpoint QA se probó con un mensaje temporal y limpieza confirmada. Producción: web y `/api/health` HTTP 200, gateway smoke y bundle publicado con composer QA.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test, run `8736e277-f415-4595-9a6f-bdc1d681a066`.
- Artefactos Android: `android/app/build/outputs/apk/release/app-release.apk` (15,939,448 bytes, SHA-256 `FF6EAE511A9325EE6046EA568D9CD7AA193DC8057D5DB865A03FB281A720092C`) y `android/app/build/outputs/bundle/release/app-release.aab` (15,341,354 bytes, SHA-256 `1E37AFCBC9AD9EA975534154B2144261E886A5FACF49BA4CCB44A4A652B9EE1B`).

## Correcciones de bandeja, perfiles y retorno de pago (2026-11-22)

- La bandeja del administrador ofrece filtros **Todos**, **Con mensajes**, **No leídos** y **QA**. Cada fila abre una pantalla con un selector de hilos; soporte y cada match se cargan por separado. El administrador puede enviar soporte, marcar la cuenta como activa o suspendida y entrar a la vista aislada de una cuenta QA para revisar sus mensajes.
- Usuarios separa el conjunto real del conjunto QA; el dashboard calcula los totales con consultas SQL independientes. Se eliminaron las cuentas basura autorizadas de Alfonso, asd y Hola, junto con sus datos dependientes: 9 usuarios, 21 fotos y 1 match.
- Descubrir conserva primero la ciudad del usuario, después amplía a otras ciudades mexicanas y finalmente repite perfiles en orden aleatorio para cuentas con acceso ilimitado. Se retiró el texto de “Estamos preparando más perfiles”.
- El retorno de Stripe Test cierra automáticamente el modal cuando el servidor confirma el pago y mantiene suprimida la oferta al volver a la app, incluido el flujo Android.
- Archivos principales: `api/index.ts`, `src/App.tsx`, `src/components/app/AdminInbox.tsx`, `src/styles.css` y este estado. No se requirieron cambios de esquema.
- Validaciones: `typecheck:app`, `typecheck:server`, `lint`, `verify:contracts`, `test:functional`, `db:verify`, build web, sincronización Capacitor y builds Android APK/AAB correctos. Producción: portada y `/api/health` HTTP 200, gateway smoke completo y Checkout Test web/Android devolviendo URL.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test, run `6f276beb-2ac7-4478-a9bd-e63b2423f495`.
- Artefactos Android: `android/app/build/outputs/apk/release/app-release.apk` (15,938,720 bytes, SHA-256 `0AA5E99605A7C54E068828AAC25290FCFB895D8868F7F278F26C9CC9E92B2B48`) y `android/app/build/outputs/bundle/release/app-release.aab` (15,340,594 bytes, SHA-256 `AF97E9D8E78E9D2EAF017ABE800FBB489AA8B33EC7E8CC47BCC2D1763690B15823`).

## Implementación de ciclo, moderación, bandeja admin y conteos (2026-11-22)

- Descubrir vuelve a consultar perfiles ya vistos cuando el mazo nuevo se agota y el usuario tiene acceso ilimitado. Las cuentas con límite de diez swipes siguen pasando por el paywall.
- Las fotos nuevas se clasifican en servidor con `OPENAI_API_KEY` en paralelo: aprobadas, rechazadas o en revisión. Se añadieron estados y eventos de moderación, y la acción manual visible del admin quedó en **Rechazar imagen**.
- `/admin` incorpora una bandeja por usuario con filtros Todos/No leídos/QA, contador de actividad, soporte directo y lectura de chats de matches. La vista de cuenta QA es una pantalla administrativa separada de la experiencia pública.
- El dashboard devuelve conteos SQL separados para usuarios reales, QA, activos y suspendidos. QA devuelve total y conteos por rol, sin depender del tamaño de la página visible.
- La lista administrativa de Usuarios carga el conjunto completo actual hasta 250 filas para que el contador y las filas visibles no se contradigan; la búsqueda conserva nombre, correo y ciudad.
- Stripe valida la configuración antes de crear Checkout, devuelve un identificador de diagnóstico cuando el proveedor falla y el wrapper Android conserva el deep link con fallback al WebView si Browser no está disponible.
- Las cuentas QA también tienen acceso directo a **Mensajes** desde su lista; esa pantalla administrativa muestra soporte y chats de matches sin mezclar la sesión pública.
- Migración aditiva generada en `drizzle/0015_futuristic_cerise.sql` y snapshot `drizzle/meta/0015_snapshot.json`; conserva `approved` para compatibilidad y agrega moderación y lecturas administrativas.
- Archivos principales: `api/index.ts`, `api/moderation.ts`, `api/db/schema.ts`, `src/App.tsx`, `src/components/app/AdminInbox.tsx`, `src/lib/api.ts`, `src/styles.css`, `api/README.md`, `APP_MANIFEST.md` y este estado.
- Validaciones ejecutadas: TypeScript app/server/node, ESLint, contratos runtime, archivos generados, smoke CRUD de Turso, verificación de 17 tablas, runtime `/api/health`, build web, sincronización Capacitor y `assembleRelease`/`bundleRelease` Android correctos.
- Artefactos Android comprobados: `android/app/build/outputs/apk/release/app-release.apk` (SHA-256 `86735F913A9DFE87293F936EFB7E8A46E0331D7BFB273622EC299D82A1B1DE68`) y `android/app/build/outputs/bundle/release/app-release.aab` (SHA-256 `E892380999C215053EC555E9D00D8945812D8739B2954369952073FA2CB2DDF2`). La compra real con tarjeta todavía requiere probarse en un dispositivo o emulador con Stripe configurado.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test mediante el run `8e71ba45-0c80-4d43-a5a4-403d8b207b2d`. Producción verificada: web 200, `/api/health` 200 con base de datos, login QA, Descubrir, matches, mensajes y checkout Test web/Android devolviendo URL.

## Descubrir con fotos pendientes y perfiles QA de CDMX (2026-11-18)

- Descubrir requiere perfil activo y tres fotos cargadas, pero ya no exige aprobación previa. Los perfiles de la misma ciudad muestran las fotos pendientes; el panel `/admin` conserva sus estados y acciones de revisión/aprobación.
- Causa del “solo veo tres”: los 20 perfiles que se habían cargado estaban repartidos en ciudades distintas y la app filtra por ciudad. Además, Hombre A, Hombre B, Mujer A (Maria) y Mujer B tenían tres fotos, todas pendientes. La API ahora devuelve esas fotos durante la revisión.
- Cuentas QA alineadas a Ciudad de México para respetar el filtro de ciudad. Matches preparados: Hombre A + Mujer A (Maria) y Hombre B + Mujer B. No se cambiaron contraseñas ni se enviaron mensajes.
- Se añadieron 20 perfiles ficticios de mujeres y 10 de hombres en CDMX, todos con tres fotos pendientes visibles; edades de mujeres 18–30 y de hombres 45–64. Los hombres incluyen cargo y salario mensual de $180,000–$800,000 MXN. El conjunto anterior por distintas ciudades se conserva.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test. Run Dibot: `51e0db3e-84f5-4d43-b0fc-2393b41fc615`.
- Verificación: `bun run build` correcto; en producción, login QA y `/api/discover` devolvieron HTTP 200, nueve perfiles disponibles para una cuenta con una decisión ya tomada por el límite de diez, y los nueve incluían fotos pendientes (`approved=false`).
- Archivos: `api/index.ts`, `scripts/prepare-production-discover-qa.ts`, `APP_MANIFEST.md`, `GUIA_FLUJO_HOMBRE_A_B.md`, `GUIA_PRUEBAS_STRIPE.md` y este estado.

## Regreso de Stripe a Android (2026-11-18)

- Checkout distingue `platform=android` de `platform=web`. En web, Stripe sigue regresando a la URL del navegador. En Android abre una pestaña segura, y las URL de éxito/cancelación vuelven a la app con `sugar://payment/return`; la app escucha el deep link, recupera el `session_id` y confirma el plan contra la API.
- Publicado en `https://sugar-daddy.dibot.co/` conservando Stripe Test. Run Dibot: `946b4819-f008-4365-b317-c1e1f7c8fdf6`, runtime copiado del run Test `4a9879a1-d12b-4889-94e9-1c2d22fdacc8`.
- APK y AAB firmados versión 1.3 (`versionCode 4`) en `android-release/Sugar-1.3-release.apk` y `android-release/Sugar-1.3-release.aab`; hashes SHA-256 en `android-release/SHA256SUMS.txt`.
- Verificación: build web/TypeScript y sincronización Capacitor correctos; `assembleRelease` y `bundleRelease` correctos; página pública HTTP 200, bundle con el puente de retorno y `/api/health` con base de datos disponible. No se completó una compra desde un dispositivo Android en esta sesión.
- Archivos: `src/lib/stripe-checkout.ts`, `src/App.tsx`, `api/index.ts`, `android/app/src/main/AndroidManifest.xml`, `android/app/build.gradle`, `scripts/android-build.ts`, `package.json`, `APP_MANIFEST.md`, `android-release/README.txt`, `android-release/SHA256SUMS.txt` y este estado.

## Stripe Test en la URL de QA (2026-11-18)

- El checkout de la captura era Live porque el run anterior se publicó sin `--test-mode` y heredó `.env.live`.
- Publicado con `bun scripts/publish.ts --test-mode --url https://sugar-daddy.dibot.co/`. Run Dibot: `4a9879a1-d12b-4889-94e9-1c2d22fdacc8`.
- Se comprobó el runtime privado del run: `stripeMode=test`, clave `sk_test_` y webhook `whsec_` configurado. Portada, bundle JS y `/api/health` respondieron HTTP 200; `ok: true`, `database: true`.
- Las sesiones Checkout ya abiertas conservan el modo con que fueron creadas. Hay que cerrarlas y crear una nueva desde Sugar para probar en Test. No se realizó ningún cobro.

## Diez deslizamientos gratis para Hombre B (2026-11-18)

- Los hombres menores de 35 ya no ven el cobro al registrarse ni al entrar a Descubrir. Pueden ver perfiles y tomar diez decisiones gratis; al décimo deslizamiento aparece la oferta de $49 MXN / 7 días. Desde el intento 11, Descubrir queda sujeto al pase.
- El pase sigue siendo requisito para Matches y Chats de hombres menores de 35. Las mujeres conservan el límite de diez deslizamientos y el primer mensaje gratuito antes de la oferta semanal.
- Build correcto. Publicado en producción con Stripe Live, sin realizar cobros. Run Dibot: `8cc1c2c1-a924-4256-a957-acd4b266121d`. Verificado: portada, JS y `/api/health` HTTP 200; `ok: true`, `database: true`.
- Archivos: `api/index.ts`, `src/App.tsx`, `APP_MANIFEST.md`, `GUIA_PRUEBAS_STRIPE.md`, `GUIA_FLUJO_HOMBRE_A_B.md` y este estado.

## Acceso desde la portada (2026-11-18)

- La portada ofrece dos acciones directas: crear cuenta gratis e iniciar sesión. Cada botón abre el formulario en el modo correspondiente.
- Al pulsar cualquiera, el botón muestra el loader visual de Sugar durante la transición y bloquea clics duplicados.
- Archivos: `src/App.tsx`, `src/styles.css` y este estado. Cambio local; no publicado.

## Guía de QA Hombre A/B (2026-11-18)

- Se guardó `GUIA_FLUJO_HOMBRE_A_B.md` con el recorrido de match, paquete semanal, Premium, regalos, privacidad de contactos y Stripe Billing.
- La guía indica usar el entorno local/Test para pagos; `https://sugar-daddy.dibot.co/` está publicado con Stripe Live. Hombre A, 40 años, tiene acceso gratuito; Hombre B, 30 años, prueba el paquete semanal de $49 MXN.

## Publicación (2026-11-17): formato visible para salarios

- Registro y edición muestran el sueldo mensual con separadores de miles, `$` y `MXN`; el valor enviado a la API conserva solo los dígitos.
- Descubrir sigue mostrando rangos para no exponer la cantidad exacta y ahora los escribe con separadores, `$` y `MXN`.
- Build correcto. Run Dibot: `180947bf-eaed-4d8c-8c29-b5036aa70db0`, URL `https://sugar-daddy.dibot.co/`, Stripe live.
- Verificación posterior: sitio, JavaScript y CSS HTTP 200; el bundle incluye el formato nuevo; `/api/health` devolvió `ok: true`, `database: true`.
- Archivos: `src/App.tsx`, `src/styles.css`, `api/index.ts` y este estado.

## Publicación (2026-11-17): animación Sugar y onboarding

- Se publicó la animación visual de carga, el pie inferior fijo, el progreso en una fila y la lista de ciudades populares con búsqueda.
- Run Dibot: `cf58170b-78cd-4c67-b600-b2cea1d77d15`. URL: `https://sugar-daddy.dibot.co/`. Runtime de Stripe: live.
- Verificación posterior: portada HTTP 200, CSS actualizado HTTP 200 y contiene el loader nuevo; `/api/health` respondió `ok: true`, `database: true`.

## Operación (2026-11-17): animación visual para estados de carga

- Se reemplazó el spinner y el texto visible de carga por una animación propia de Sugar: tarjetas de perfil que se acercan, un corazón que late y un destello. Se reutiliza al iniciar, al cargar pantallas/listas, regalos, facturación y ciudades.
- Los indicadores siguen teniendo una etiqueta accesible para lectores de pantalla y la animación respeta la preferencia de movimiento reducido.
- Archivos: `src/components/app/SugarLoader.tsx`, `src/components/app/MexicanCitySelect.tsx`, `src/App.tsx`, `src/styles.css` y este estado.
- `bun run build` correcto.

## Operación (2026-11-17): layout de onboarding y selector de ciudad

- El marco del onboarding mantiene el alto de la pantalla; solo se desplaza el contenido. Atrás/Continuar quedan en un pie separado, alineado al borde inferior y respetando el área segura del dispositivo.
- Las cinco etapas del progreso se mantienen en una sola fila horizontal.
- En Ciudad en México, al abrir aparecen primero 12 ciudades populares; debajo queda la búsqueda para localizar otras ciudades mexicanas. Se quitó la mención redundante del país en los datos básicos.
- Archivos: `src/styles.css`, `src/components/app/MexicanCitySelect.tsx`, `api/locations.ts`, `src/App.tsx` y este estado.
- `bun run build` correcto. No se publicó este cambio.

## Operación (2026-11-17): recuperar registros incompletos y filtrar por ciudad mexicana

- El registro guarda un borrador en `registration_leads` con contraseña hasheada, consentimiento y avance del onboarding. Iniciar sesión con las mismas credenciales retoma el paso guardado; los registros antiguos que solo dejaron el email pendiente pueden recuperarse al primer acceso. Las fotos se vuelven a seleccionar si el alta se abandonó antes de completarse. El borrador vence tras 30 días sin actividad.
- El país ya no se pide: API y perfil fijan `México`. Ciudad se busca y selecciona desde `country-state-city`; la API valida el catálogo mexicano. Descubrir filtra por perfiles de México de la misma ciudad, con compatibilidad para perfiles antiguos que guardaron el nombre simple de su ciudad.
- Migración aditiva `drizzle/0013_pale_millenium_guard.sql` aplicada a Turso. Snapshot anterior: 489 filas de 15 tablas; verificación posterior confirmó que se conservaron todas.
- Archivos: `src/App.tsx`, `src/components/app/MexicanCitySelect.tsx`, `src/styles.css`, `api/index.ts`, `api/locations.ts`, `api/db/schema.ts`, `drizzle/0013_pale_millenium_guard.sql`, `drizzle/meta/*`, `package.json`, `bun.lock`, `APP_MANIFEST.md` y este estado.
- `bun run build` correcto. Publicado en `https://sugar-daddy.dibot.co/` en modo Stripe live, run `6c537165-fef7-49ae-8b7b-319fca03672c`. La portada respondió HTTP 200 y `/api/health` devolvió `ok: true`, `database: true`.

## Operación (2026-11-16): recorrido de QA y visibilidad de perfiles de mujeres

- Las cuentas nuevas de mujeres quedan activas tras el registro para que, después de aprobar sus 3 fotos, otros perfiles puedan descubrirlas y crear matches. Se conservan el paywall de $49 MXN después de diez deslizamientos o el primer mensaje, y las funciones Premium.
- Guía de ejecución manual en `GUIA_PRUEBAS_STRIPE.md`: cuentas QA por rol/edad, aprobación de fotos, paquete semanal, Premium, regalos, privacidad de teléfonos, rechazo de tarjeta, webhook y cancelación al fin del periodo.
- Se corrigió `scripts/qa-local-api.ts` para resolver la carpeta del proyecto con `fileURLToPath(import.meta.url)`, compatible con el `tsconfig.node`.
- `bun run build` correcto. Publicado en `https://sugar-daddy.dibot.co/` en modo test, run `01768660-d08b-4d8d-b494-7a5fabf78b19`.
- Verificación visual posterior: portada pública cargó y `/api/health` devolvió `ok: true`, `database: true`. La primera solicitud de salud en esa sesión devolvió un 504 temporal; el reintento respondió correctamente.
- Archivos: `api/index.ts`, `scripts/qa-local-api.ts`, `GUIA_PRUEBAS_STRIPE.md` y este estado.

## Operación (2026-11-10): planes Premium y Stripe Billing

- Sugar Premium cuesta $199 MXN cada 30 días y cubre chat y perfiles ilimitados, regalos y compartir o recibir WhatsApp/teléfono. Si Premium está activo, Checkout no ofrece ni cobra el paquete semanal por separado. El paquete semanal cuesta $49 MXN por 7 días, es un pago único y cubre chat y todos los perfiles.
- Los mensajes que incluyen teléfonos o enlaces de WhatsApp se bloquean al enviarse sin Premium y se ocultan al recibirse sin Premium. La API separa entitlements test/live; el perfil muestra el plan del modo Stripe activo.
- Perfil incluye estado, periodo vigente y un enlace a Stripe Billing para administrar/cancelar suscripciones recurrentes. La configuración cancela al final del periodo y no prorratea; los paquetes semanales de pago único solo muestran su vencimiento.
- Stripe tiene productos/precios separados para test y live: Premium recurrente con `interval=day`, `interval_count=30`, y Paquete semanal no recurrente. Billing Portal y los eventos de webhook requeridos están configurados en ambos modos. Se conservaron las suscripciones/precios anteriores; la suscripción Premium de test de `vasquesoto@gmail.com` no se modificó. No existe una suscripción live para esa cuenta.
- Migración aditiva `drizzle/0012_billing_modes_and_plans.sql` aplicada a Turso: vencimientos semanales separados por modo y modo Stripe en suscripciones.
- Build de producción correcto. Publicado en `https://sugar-daddy.dibot.co/` en modo test, run `6049d375-d2b7-4728-afd9-1bddda0df082`; el modo live queda listo al publicar con `STRIPE_MODE=live` y `.env.live`.
- Archivos: `api/index.ts`, `api/db/schema.ts`, `drizzle/0012_billing_modes_and_plans.sql`, `src/App.tsx`, `src/lib/api.ts`, `src/styles.css`, `scripts/configure-stripe-billing.ts` y este estado.

## Operación (2026-11-10): perfiles de scroll cargados en producción

- A petición del usuario se cargaron 20 perfiles ficticios de mujeres adultas en la base Turso de Sugar, con 3 fotos IA aprobadas por perfil. Correos reservados `example.net`, hashes de contraseña aleatorios no compartidos; no se crearon matches ni mensajes.
- Verificación de la cuenta de QA: 20 perfiles activos, con 3 fotos aprobadas cada uno y 20 disponibles después de excluir sus deslizamientos y bloqueos existentes.
- La interfaz publicada ya marca estos perfiles como “Perfil de ejemplo · imagen IA”; `/api/health` respondió 200. Como los perfiles están activos en la base compartida, otros hombres elegibles también pueden verlos.
- El seed dedicado `scripts/seed-production-scroll-demo.ts` comprueba el ID y host exactos de la base, requiere confirmación por variable de entorno y se detiene si detecta una carga parcial o una cuenta distinta.
- No se publicaron cambios de código ni se usaron pagos live. La carga fue solo de perfiles y fotos de referencia.

## Preparación de match para QA (2026-11-10)

- Se agregó un like recíproco desde el perfil demo “Mía Campos”, 24 años, para la cuenta QA. No se creó aún una fila de match: la cuenta de QA debe dar Like desde Descubrir para probar el gesto y el popup de match.

## Última operación (2026-11-10): scroll de onboarding y swipe

- Onboarding en tablet: la página puede desplazarse completa al reducirse el viewport por el teclado; se quitó el enfoque automático del primer campo para que no se abra el teclado al entrar al paso.
- Descubrir: un `pointercancel` ahora devuelve la tarjeta al centro sin registrar una decisión; el swipe confirmado avanza al terminar la transición, con un temporizador alternativo y protección contra doble avance.
- Datos de prueba: `scripts/seed-demo-data.ts` ahora define 20 perfiles demo de mujeres (18–30 años, ciudades mexicanas) con imágenes IA existentes. La semilla sigue restringida a SQLite local; no se ejecutó ni se añadieron perfiles a Turso.
- Una cuenta publicada puede ver menos perfiles cuando hay menos cuentas activas con tres fotos aprobadas; el servidor excluye `.demo@example.com` en producción. La versión publicada no se actualizó desde esta operación.
- Validación: `bun run build` correcto (TypeScript app/tooling/server, Vite y bundle de API).
- Archivos: `src/App.tsx`, `src/styles.css`, `scripts/seed-demo-data.ts`, `PROJECT_STATE.md`.

## Última operación (2026-11-10): cambios de acceso, regalos y perfiles de ejemplo

- Portada: se conserva “Crea tu perfil con 3 fotos”; los puntos 2 y 3 ahora dicen “Descubre perfiles y envíales mensajes” y “Crear tu perfil Es Gratis”.
- Deslizar: la tarjeta saliente termina su animación antes de avanzar el índice; la tarjeta tiene clave por perfil para que React no reutilice la imagen anterior sobre la siguiente.
- Perfiles: las mujeres ven el cargo y salario mensual declarado por los hombres en Descubrir. El seed local incluye 10 hombres de 45–63 años con salarios de $160,000–$800,000 MXN y 10 mujeres de 19–30 años en distintas ciudades mexicanas. Son imágenes generadas por IA y la interfaz las identifica como perfiles de ejemplo.
- Cobros: pase único de 7 días a $49 MXN para hombres menores de 35 y límites de mujeres tras 10 deslizamientos o el primer mensaje; Premium de regalos a $199 MXN al mes. El chat bloquea teléfonos escritos con dígitos o palabras hasta que haya un pase pagado, incluidos los hombres de 35+ que acceden gratis al resto de la app. La confirmación de pago comprueba el plan de la sesión de Stripe.
- Regalos: Premium requerido para enviar o abrirlos; ropa $500, zapatos $1,000, joyas $5,000, viaje nacional $20,000 y viaje internacional $50,000 MXN, marcados como valores de referencia sin cobro por artículo. “Bolsas” queda oculta y se conserva en el catálogo.
- Seguridad de demo: el seed ahora exige `DIBOT_LOCAL_DEMO=1`, una base `file:` local y bloquea siempre `NODE_ENV=production`; Descubrir filtra los correos de ejemplo en producción. No se ejecutó el seed ni se aplicaron migraciones a Turso.
- Migraciones pendientes de aplicar: `drizzle/0010_access_expirations.sql` y `drizzle/0011_gift_reference_catalog.sql`. Se añadieron 22 retratos IA optimizados en `public/profiles/`.
- Validación: `bun run build` terminó correctamente (TypeScript de app, tooling y servidor, Vite y bundle de API). Después se ejecutaron comprobaciones funcionales contra SQLite local aislada para límites, regalos, números telefónicos, datos demo y webhooks sintéticos con firma válida/inválida; también se verificó que un monto incorrecto no active el pase. No hubo cobros reales ni publicación.
- Stripe: el código crea Checkout Sessions de pago único para $49 y suscripción mensual para $199 y procesa webhooks; la conexión con una cuenta real no se verificó. `stripeMode()` fuerza test cuando `NODE_ENV=production`, por lo que este build no realiza cobros live. No se leyeron claves ni se ejecutó checkout contra Stripe.
- Reporte QA: `output/pdf/Sugar_Test_Report_2026-11-10.pdf`, 24 escenarios documentados; los flujos de pantalla pendientes de revisión visual y la conexión real a Stripe se indican explícitamente.
- Archivos principales: `src/App.tsx`, `src/styles.css`, `src/lib/api.ts`, `api/index.ts`, `api/db/schema.ts`, `scripts/seed-demo-data.ts`, `drizzle/0010_access_expirations.sql`, `drizzle/0011_gift_reference_catalog.sql`, `drizzle/meta/`, `public/profiles/`, `APP_MANIFEST.md` y `DESIGN_BRIEF.md`.

## Última operación (2026-11-06): panel admin rediseñado y regalos administrables

- Inicio del admin: resumen en tarjetas (usuarios activos, suspendidos, conversaciones, por moderar, regalos enviados en 30 días, categorías) y accesos rápidos; navegación inferior de 5 pestañas sin el botón Salir duplicado (se sale con el ícono superior).
- Nueva pestaña Regalos del admin: crear, renombrar, ordenar, ocultar y borrar categorías (con ícono y color); crear, editar, mover de categoría, ocultar y borrar regalos. Un regalo ya enviado no se borra, se oculta. Una categoría con regalos no se borra.
- Tabla nueva `gift_categories` y `gift_catalog.category_id` (migración `drizzle/0008_gift_categories.sql`, aplicada a Turso). El catálogo público trae ícono y color de la categoría.
- Endpoints: `GET /api/admin/gifts`, `POST/PATCH/DELETE /api/admin/gift-categories[/:id]`, `POST/PATCH/DELETE /api/admin/gifts[/:id]`.
- Referencias de Mobbin: resumen de Facebook (Selling) y lista de categorías con selección de Alta.

## Última operación (2026-11-13): Stripe de vuelta en modo test

- Publicado con `bun scripts/publish.ts --test-mode`. Run `a4131cfc-e9d2-4177-97df-0b4b25651935`. Runtime: `stripeMode: test`, `sk_test_`, webhook `whsec_` de `.env`.
- Causa: sin `--test-mode`, el script combina `.env.live` y deja el runtime en live. Las publicaciones del 13 de noviembre sin esa bandera dejaron live; hay que usar `--test-mode` mientras no se decida otra cosa.
- Pendiente: expirar la sesión `cs_live_…` del 13 de noviembre desde el dashboard de Stripe (la clave live no está en el entorno local).
- Reporte de QA: `qa-reporte/REPORTE-QA-2026-11-13.md`.

## Última operación (2026-11-06): regalos funcionales por chat

- Los hombres envían regalos simbólicos a sus matches (mujeres); llegan como mensaje `kind = 'gift'` en el chat. Sin precios, sin Stripe, sin conversión a dinero.
- Catálogo dinámico en la tabla `gift_catalog` (Viajes, Ropa, Joyas, Bolsas; 12 opciones de bajo valor). Endpoints: `GET /api/gifts/catalog`, `POST /api/matches/:id/gifts`, `GET /api/gifts`.
- Límite: un regalo cada 24 h por match (429 con `nextGiftAt`). La pestaña Regalos aparece solo con al menos un match mutuo: ella ve los recibidos y él sus matches con botón Enviar.
- UI basada en Mobbin: hoja inferior con pestañas por categoría y opción con check (Discord, Copilot).
- Migración `drizzle/0007_gift_messages.sql` aplicada a Turso. Cuentas de prueba en `CREDENCIALES_PRUEBA.md`.
- Registro: se quitó "Actividad económica"; Descubrir se recarga al cambiar la membresía y muestra "Activa tu membresía" en vez del 402.

## Última operación (2026-11-06): membresía, regalos y perfil restaurados

- Se restauraron la membresía (oferta de lanzamiento de $49 MXN al mes, respuesta 402 `PAYMENT_REQUIRED`, límites para cuentas sin pagar), el checkout y el webhook de Stripe, la pestaña Regalos (Viajes, Ropa, Joyas, Bolsas; solo para mujeres) y los campos de ocupación, salario y actividad económica (obligatorios para hombres).
- Roles: se mantienen `man` y `woman`. No se usan términos sugar en la interfaz ni en el texto legal.
- Registro: confirmación de contraseña y botón para mostrar u ocultar la contraseña.
- Esquema: se restauran las columnas `occupation`, `salary` y `economic_activity`, la tabla `registration_leads` y el estado `pending_payment` por defecto. La migración `drizzle/0006_restore_membership.sql` se aplicó a Turso el 2026-11-06 (snapshot previo en `.dibot-runtime/update-db-snapshot.json`).
- Privacidad: ocupación, salario y actividad económica solo se devuelven al propio usuario.
- Pruebas: la API se probó localmente con SQLite temporal (registro, 402, login, perfil, match y privacidad). Producción no se modificó en esta operación.
- Publicado en https://sugar-daddy.dibot.co el 2026-11-06 (run `e0694997-66de-4353-b544-6802b69fe481`). El runtime conserva las claves de Stripe de prueba (`sk_test_`); `scripts/publish.ts` las toma de `.env` solo si faltan y rechaza claves live.
- No se probó el checkout completo en producción para no crear cuentas de prueba nuevas. El webhook depende de que `STRIPE_WEBHOOK_SECRET` corresponda al endpoint de sugar-daddy.dibot.co.

## Última operación (2026-10-25): capturas para Google Play

- Se crearon tres piezas verticales en `android-release/play-phone-screenshots/`: Descubrir, Matches y Chat. Cada PNG mide 1080 × 1920 px (9:16) y pesa menos de 1 MB.
- Las pantallas dentro de los mockups se capturaron del build web actual en Chrome headless aislado. Para evitar tocar datos compartidos, las respuestas de API usaron perfiles y conversación de muestra en memoria; no se escribió en Turso ni R2.

## Última operación (2026-10-25): paquete Android firmado

- Se añadió Capacitor 8 y el proyecto nativo `android/` para la app Sugar, paquete `com.appsfactory.sugar`, `versionCode 1`, versión `1.0`, `minSdk 24` y `targetSdk/compileSdk 36`.
- El contenedor Android abre `https://sugar-daddy.dibot.co` para conservar login, cookies de sesión y API del mismo origen. Necesita Internet y muestra la versión que esté desplegada en ese dominio. No se publicó ningún cambio del sitio.
- Se preparó el icono del launcher con el escudo limpio sobre el fondo azul de la marca y se sustituyeron los recursos de splash. `scripts/generate-android-assets.ts` genera los recursos desde el SVG del escudo y `public/sugar-logo.webp`.
- Se generó una clave privada JKS nueva (`sugar-upload`, RSA 3072) y su certificado público. La contraseña está solo en `android-release/signing.properties`; los archivos privados están excluidos de Git. No mover, compartir ni regenerar esta clave para futuras versiones de la misma ficha de Play.
- Artefactos en `android-release/`: `Sugar-1.0-release.apk`, `Sugar-1.0-release.aab`, clave y configuración privadas, certificado PEM, huella pública, README y `SHA256SUMS.txt`.
- Validación: `bun run build` ejecutado una sola vez y correcto; `bunx cap sync android` correcto; `gradlew.bat --no-daemon assembleRelease bundleRelease` correcto. `apksigner` confirma el APK firmado (v2), `jarsigner` confirma AAB firmado y `aapt` confirma paquete, etiqueta y target SDK 36. No había dispositivo Android/emulador conectado, por lo que no se instaló físicamente.
- Antes de subir, confirma en Play Console que no exista ya una ficha `com.appsfactory.sugar` firmada con otra clave y aumenta `versionCode` para las actualizaciones. El AAB está firmado con clave de subida; Play Console debe configurar Play App Signing.
- Archivos modificados o añadidos: `package.json`, `bun.lock`, `capacitor.config.json`, `android/**`, `resources/icon-*.png`, `scripts/generate-android-assets.ts`, `.gitignore`, `PROJECT_STATE.md` y `android-release/**`.

## Última operación (2026-10-25): aceptación legal en Crear cuenta

- La aceptación de Términos y condiciones y Política de privacidad aparece como casilla en la pantalla inicial de Crear cuenta, junto a enlaces a ambos documentos y antes de Continuar. No aparece al iniciar sesión. Sin marcarla, Continuar mantiene el formulario en esa pantalla y explica qué falta. `acceptedTerms` viaja con las credenciales hasta la API, que rechaza el registro si falta o es falso. La confirmación de mayoría de edad permanece en un paso separado del onboarding.
- La pantalla se verificó en el preview del navegador: el checkbox, los dos enlaces y Continuar aparecen juntos; al intentar avanzar sin aceptarlos aparece el mensaje de validación y no inicia el registro.
- Se prepararon cuatro cuentas ficticias para recorrer la app en local: `qa.hombre@example.test` (Alex Demo, 38), `valeria.demo@example.test` (Valeria Demo, 29), `qa.mujer.extra@example.test` (Sofía Demo, 32) y `qa.hombre.extra@example.test` (Diego Demo, 40). Cada cuenta tiene tres imágenes de stock subidas a almacenamiento local y aprobadas. Alex y Valeria tienen un match mutuo y un mensaje de demostración; Alex aún ve a Sofía y Valeria aún ve a Diego en Descubrir.
- Para evitar contaminar datos compartidos, el demo corre con SQLite y archivos locales en una carpeta temporal; no escribió en Turso ni R2. Vite usa `DIBOT_API_PROXY_TARGET` para apuntar al API aislado. `DIBOT_LOCAL_DEMO=1` evita cargar `.env.turso` y `.env.storage`; sin esa bandera, el comportamiento existente se conserva.
- Preview local: `http://127.0.0.1:5174/`. Contraseña de las cuatro cuentas demo: `SugarDemo2026!`.
- Validación funcional: el consentimiento falso fue rechazado, cada cuenta principal ve un perfil adicional en Descubrir, el match aparece en ambas cuentas y el mensaje se carga. Se confirmó que una foto se entrega como JPEG con HTTP 200. El build de producción valida TypeScript y compiló correctamente.
- Archivos modificados: `src/App.tsx` y `src/styles.css` para mostrar y validar la casilla en Crear cuenta; `APP_MANIFEST.md` y `PROJECT_STATE.md` para reflejar el flujo. `api/db/client.ts`, `api/storage/index.ts` y `vite.config.ts` aíslan el preview local.

## Operación anterior (2026-10-25): textos legales y declaración de mayoría de edad

- Se actualizaron los Términos y la Política de Privacidad para describir Sugar como app social/citas general para adultos, sin patrocinios económicos, pagos, regalos ni acuerdos pagados facilitados por la app.
- Se distinguió el rol de Apps Factory Global, LLC (desarrollador tecnológico) del rol del cliente que opera Sugar. Falta que el cliente operador publique su razón social y contacto legal/privacidad; los textos siguen marcados como borrador hasta completar esos datos y revisión jurídica.
- El flujo de registro incorpora una pantalla dedicada a declarar que la persona tiene 18 años o más. La API valida la declaración; `terms_accepted_at` registra la finalización del registro después de esa confirmación y la aceptación de términos. Es una declaración, no verificación de documento o biometría. No requiere migración de base de datos.
- Apps Factory email/teléfono se incluyen únicamente como contacto del desarrollador, no como responsable del tratamiento. No se publican EIN, Delaware File Number ni datos personales del fundador porque no son necesarios para identificar al desarrollador en estos textos.
- Validación de este cambio: `bun run typecheck:app`, `bun run typecheck:server`, `bun run lint` y `bun run build` correctos. No se probó un registro completo contra Turso para evitar crear datos de prueba en una base posiblemente compartida.

## Última operación (2026-10-23): seguridad para revisión de tiendas

- Migración `drizzle/0005_safety_and_notifications.sql` aplicada a Turso después de un snapshot (165 filas en 10 tablas, sin cambios de datos salvo `approved = 1` en las 84 fotos existentes).
- Nuevas tablas `blocks` y `reports`. Nuevas columnas `users.notifications_enabled` y `user_photos.approved`.
- Eliminar cuenta: `DELETE /api/profile` con contraseña. Borra cuenta, fotos, matches, mensajes, swipes, bloqueos, soporte y avisos. Conserva los reportes.
- Página pública `/eliminar-cuenta` con instrucciones.
- Reportar y bloquear: `POST /api/reports` y `POST /api/blocks`. Los bloqueados no aparecen en descubrir, matches ni chats.
- Moderación de fotos: las fotos nuevas están pendientes hasta aprobación. Descubrir requiere 3 fotos aprobadas. Panel admin, pestaña Moderación: aprobar, rechazar, reportes y suspensión.
- Avisos por correo: interruptor en Perfil. Solo se envían si el usuario lo deja activado.
- Decisión del propietario: las 84 fotos existentes quedan aprobadas sin revisión manual previa. Las fotos nuevas sí pasan por revisión.
- Pendiente: verificación de edad con selfie (no implementada), textos legales con razón social, correo y plazos, y el formulario Data safety.
- Validación: typecheck, lint y build correctos. Pruebas de sesión iniciada no hechas, porque la API usa la base de producción.

- Cambio de producto: de app de membresías tipo sugar dating a app de citas general, gratuita y sin pagos. Nombre visible: Sugar.
- Roles: `sugar-daddy` → `man` y `sugar-baby` → `woman` (migración 0004). Cada rol ve perfiles del otro.
- Membresía eliminada de la API y la UI: sin paywall, sin checkout de Stripe, sin webhook, sin límites de perfiles ni de mensajes. Todos los usuarios activos.
- Datos sensibles: se quitaron de la UI, de la API y del esquema los campos de ocupación, salario y actividad económica. La migración los pone en NULL y luego elimina las columnas.
- Exposición corregida: otros usuarios ya no reciben correo, estado, plan ni fecha de pago. Ver `publicUser` y `ownUser` en `api/index.ts`.
- Fotos nuevas: `visibility: 'private'`, URLs firmadas de una hora.
- Registro: se elimina la tabla `registration_leads`. El registro exige aceptar términos y privacidad (`users.terms_accepted_at`).
- Páginas nuevas `/terminos` y `/privacidad` (borrador, ver pendientes).
- Eliminado `src/lib/storage.ts`, un módulo de datos de demostración sin uso.
- Retirados logotipos y fotos con el nombre anterior. Renombrados `hero-couple`, `hero-man`, `hero-woman` y `auth-hero`.
- Correos: solo avisos de matches con texto neutral. No hay correos de cobro.

## Estado de base de datos

- Snapshot previo a cambios destructivos: `.dibot-runtime/update-db-snapshot.json`, con 165 filas en 11 tablas (tomado antes de la migración, sin modificar datos).
- Migración `drizzle/0004_sugar_general_dating.sql` escrita con snapshot `drizzle/meta/0004_snapshot.json` y entrada en el journal. No se aplicó a Turso. Aplicarla requiere confirmación, porque borra la tabla `registration_leads` y las columnas de datos económicos.
- Antes de aplicar: `bun run db:snapshot` para guardar el estado actual.
- No se usó `drizzle-kit generate` porque pide confirmación interactiva al detectar posibles renombres.

## Archivos afectados

- `api/index.ts`, `api/db/schema.ts`, `api/notifications.ts`.
- `src/App.tsx`, `src/lib/api.ts`, `src/styles.css`, `index.html`.
- `scripts/seed-demo-data.ts`, `scripts/verify-turso.ts`, `.env.example`.
- `drizzle/0004_sugar_general_dating.sql`, `drizzle/meta/0004_snapshot.json`, `drizzle/meta/_journal.json`.
- `public/sugar-wordmark.svg`, `public/avatar-placeholder.svg`, assets renombrados y eliminados.
- `APP_MANIFEST.md`, `DESIGN_BRIEF.md`, `PROJECT_STATE.md`.

## Validación

- `bun run typecheck:app`, `typecheck:server`, `lint`, `verify:contracts` y `verify:generated`: correctos.
- `bun run build`: ejecutado una vez al final.

## Pendientes

- Aplicar la migración 0004 a Turso con confirmación explícita y después `db:verify`.
- Revisar y completar los textos legales: razón social, correo de contacto y jurisdicción están entre corchetes.
- Fotos subidas antes del cambio siguen en modo público en R2. Hay que re-subirlas en privado o migrar su visibilidad.
- Reportar y bloquear, moderación de fotos, eliminación de cuenta desde la app, verificación de edad y baja de correos.
- `api/storage/index.ts` conserva la cadena `Sugar Daddy` y el prefijo `apps/sugar-daddy-e7954a7ca7`. Es el namespace de R2 con las fotos existentes. Cambiarlo sin mover objetos deja fotos inaccesibles.
- `package.json` conserva el nombre `sugar-daddy` y la dependencia `stripe`. Cambiarlos toca `bun.lock`.
- `STRIPE_TESTING.md` y la documentación de herramientas (`.opencode/`, `DIBOT*`, `SISTEMA-DIBOT.md`, `MOBBIN-OPENCODE.md`, `README-INSTALL.md`) siguen mencionando el modelo anterior.
- En `src/styles.css` quedan reglas CSS de la pestaña Regalos que ya no se usan.
- `CREDENCIALES_PRUEBA.md` no está en `.gitignore` y sigue sin rastrear. Revisa su contenido antes de cualquier commit.



## Publicación Sugar y Stripe live (2026-11-10)

- Compilación de producción `bun run build`: correcta.
- Snapshot previo: 295 filas en 15 tablas de Turso. Se aplicaron las migraciones aditivas `0010_access_expirations` y `0011_gift_reference_catalog`.
- La verificación amplia detectó cambios esperados en `gift_catalog` por la actualización del catálogo. Verificación dirigida confirmó que las 295 filas anteriores siguen representadas, todos los IDs previos de `gift_catalog` y `gift_categories` permanecen, y no hubo pérdida en las demás tablas.
- Stripe CLI quedó autorizado en un contexto separado `sugar-live`; el contexto sandbox previo sigue intacto.
- Se crearon en la cuenta live los productos `Acceso semanal Sugar` ($49 MXN, pago único) y `Paquete Premium de regalos` ($199 MXN mensual). Los regalos siguen siendo valores de referencia, sin cobro.
- Webhook live creado en `/api/webhooks/stripe` con los siete eventos de checkout, factura y suscripción que consume la API. El secreto de firma está guardado en `.env.live`, archivo ignorado por Git.
- El checkout live usa los Price IDs de esos productos; el checkout local conserva precios inline de prueba. `scripts/publish.ts` combina `.env` y `.env.live` sin imprimir credenciales.
- Publicado en `https://sugar-daddy.dibot.co/` como run `60fc1484-7abb-4012-9837-263616be1ac8`; runtime privado configurado en live.
- Verificación: `/api/health` respondió 200; runtime confirma modo live, clave `sk_live_`, webhook presente y URL correcta. Stripe API confirmó los dos Price IDs con `livemode=true`, moneda MXN, importes y recurrencia esperados.
- Smoke del webhook: POST sintético live con firma válida respondió 200 `received=true`; el evento no era de cobro y no modificó usuarios ni pagos.
- No se ejecutaron cargos reales. El webhook está habilitado con siete eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` y `customer.subscription.deleted`.

## Publicación temporal para pruebas (2026-11-10)

- El enlace canónico se dejó en `https://sugar-daddy.dibot.co/` con runtime `STRIPE_MODE=test`, clave de test y firma del webhook de test tomadas de `.env`; `.env.live` conserva la configuración live.
- Run Dibot: `fde5ce3e-548b-48af-ac89-af58dc03f1b8`.
- Los webhooks de test y live apuntan al endpoint `/api/webhooks/stripe` de ese host. Smoke test sintético firmado en modo test: HTTP 200 `received=true`, sin crear pagos ni modificar usuarios.
- Verificado: frontend actualizado (bundle hash coincide), `/api/health` HTTP 200 con base accesible.
- El modo test de Stripe no aísla la base de datos: el runtime sigue usando la base Turso existente. No cargar los perfiles demo aquí; `scripts/seed-demo-data.ts` exige una base local de demo. Para probar esos perfiles sin tocar datos reales hay que provisionar un entorno demo separado.

## Ajustes de perfil y planes (2026-11-17)

- Se quitó el aviso de reanudar registro en el paso de fotos y se cambió el foco exterior de los campos por un borde interior que no se recorta.
- Descubrir ya no muestra la etiqueta de imagen IA ni el aviso redundante. El botón `Ver perfil` abre la galería de fotos, ubicación, biografía y datos profesionales que el API entrega al visitante.
- Mi Perfil se reorganizó alrededor de los datos de cuenta, facturación, preferencias y acciones de cuenta. Facturación compara el Paquete semanal de $49 MXN por 7 días y Sugar Premium de $199 MXN por 30 días; conserva el portal de Stripe para administrar o cancelar. El paquete semanal aparece como no requerido para hombres de 35 años o más y como incluido con Premium.
- Mobbin: referencia de planes de Open y referencias estructurales de perfil/galería de Circle y Prime Video.
- `bun run build`: correcto. Revisión visual local de Mi Perfil y del detalle de perfil con 3 fotos.
- Publicado a `https://sugar-daddy.dibot.co/` con Stripe live; run Dibot `5cbf8a73-f7ca-4299-89e0-f94229297e28`. Verificado: página, JS, CSS y `/api/health` respondieron 200; el JS publicado coincide con el build local.
- Ajuste posterior: para hombres de 35 años o más, la tarjeta semanal dice `No requerido para tu cuenta` y aclara que perfiles y chat ya tienen acceso gratuito. Run Dibot vigente `e4a3159b-9fb9-42e3-bf9e-6946bc0834d0`; la página, `/api/health` y el bundle actualizado respondieron 200.

## Chat sin ofertas repetidas y administración de QA (2026-11-18)

- En chats, los usuarios que necesitan el pase pueden abrir Matches y leer la conversación. Su primer mensaje normal se guarda y después muestra una sola vez el Paquete semanal de $49. Al terminar esa oferta, el campo se cambia por una acción fija para comprar; los intentos siguientes no vuelven a abrir el modal. Premium y el paquete semanal habilitan conversación ilimitada. Al volver de Checkout, el estado de acceso de Descubrir y Chats se vuelve a consultar para retirar el bloqueo cuando el pago ya está confirmado.
- Se corrigió la interacción de Descubrir: el contenedor recorta las tarjetas apiladas, y el gesto solo empieza al detectar desplazamiento horizontal. El desplazamiento vertical deja pasar el scroll de la pantalla. La galería de perfil vuelve a incluir las fotos pendientes de aprobación.
- Migración aditiva `drizzle/0014_colorful_elektra.sql`: `users.is_test_account`, aplicada a Turso. El admin separa `/admin` → **QA** de usuarios normales. Puede crear cuentas de prueba con credenciales, cambiar sus datos y elegir tres imágenes desde la galería; también permite suspender/activar la cuenta.
- La carga QA de CDMX quedó en 39 perfiles sintéticos de mujeres y 30 de hombres; 19 mujeres y 20 hombres se añadieron en esta actualización. Junto con Hombre A/B y Mujer A/B, son 41 cuentas de mujeres y 32 de hombres marcadas como prueba; las 219 fotos pendientes siguen visibles y moderables.
- Guías de Stripe y de Hombre A/B actualizadas con el acceso de chat de un mensaje y la nueva sección QA.
- Build final: correcto; pasaron TypeScript de app, tooling y servidor, Vite y el bundle API.
- Billing Portal de Stripe Test verificado: la configuración de cancelar al final del periodo existe y está habilitada. Hombre A tiene una suscripción Premium activa de Test con customer y subscription IDs asociados; su botón de administración debe abrir el portal.
- Publicado en `https://sugar-daddy.dibot.co/` con Stripe Test; run Dibot `f077a934-71c2-4860-975f-acd78f78dcb9`.
- Verificado después de publicar: portada, JS, CSS y `/api/health` respondieron 200; la API confirma `database: true`. El bundle servido contiene el bloqueo único de chat, la sección admin QA y el recorte del mazo de tarjetas.

## Etiqueta de facturación y acceso admin (2026-11-18)

- El botón de facturación ahora dice **Administrar plan**.
- El correo administrador publicado en Stripe Test se cambió a `admin@sugar.com`. La contraseña se almacena como hash scrypt en `.env` y en el runtime privado; no se guarda en texto plano.
- Build correcto. Publicado en `https://sugar-daddy.dibot.co/`, run Dibot `c4aae7eb-28e0-4a00-8c92-2c979f85435c`.
- Verificación end-to-end: el login admin respondió 200, `/api/auth/me` devolvió rol `admin`, `/api/admin/test-users` cargó 73 cuentas y 23 imágenes del catálogo, y sitio/API health respondieron 200 con la base disponible. El bundle ya contiene el texto nuevo.

## Editor de fotos QA en tabletas (2026-11-18)

- En Admin → QA, el formulario se vuelve de una columna en viewports estrechos; Ciudad ocupa todo el ancho y el panel conserva scroll independiente con espacio sobre la navegación inferior.
- Se sustituyeron los selectores del catálogo fijo por tres áreas de carga desde dispositivo, con vista previa y opción de arrastrar. Formatos aceptados: JPG, PNG, WebP y AVIF; máximo 15 MB por archivo.
- Al crear una cuenta QA, las tres imágenes se suben de forma privada a R2 junto con el perfil. Al editar, se pueden reemplazar fotos individualmente; la moderación sigue pendiente y las fotos continúan visibles en la app.
- No requiere migración de base. Referencias Mobbin: carga directa de archivos en Linktree y selección de imagen en Jobber/HoneyBook.
- Build de TypeScript + Vite correcto. Vista admin en producción revisada a 512 × 874: campos, ciudad, tres selectores de archivos y botón quedan dentro del panel desplazable; no se cargaron archivos ni se modificaron cuentas QA. Publicado en https://sugar-daddy.dibot.co/ en Stripe Test, run Dibot c40b7d73-155c-4d45-92a1-13eba13f6633; portada y /api/health respondieron 200.



## Filtros y paginación de usuarios QA (2026-11-18)

- Admin → QA ahora ofrece búsqueda por nombre, correo o ciudad, pestañas Todos/Mujeres/Hombres con conteos y resultados en páginas de 10. Los perfiles muestran foto principal, número de fotos, tipo y estado, con acceso directo al editor.
- Se conservaron el formulario QA y la carga de fotos personalizadas. Los filtros vacíos permiten limpiarlos; los controles de página reflejan el rango actual y se desactivan al llegar al límite.
- Referencias Mobbin: [Asana, directorio con categorías y búsqueda](https://mobbin.com/screens/2e8fe22f-e3dc-47af-97b9-4a0a1d5d9717) y [Google Workspace, paginación de tabla](https://mobbin.com/screens/63a2b4c7-c293-4e1a-8160-2710e0c56d4d).
- Build correcto. Publicado con Stripe Test en https://sugar-daddy.dibot.co/, run `75890596-9ed2-4ae7-a143-7fea8554015e`. Portada y `/api/health` respondieron 200 con base disponible; el bundle servido contiene búsqueda, filtros y paginación. No se modificaron perfiles.
- La revisión visual de Admin → QA quedó pendiente: el inicio de sesión de producción rechazó las credenciales probadas, así que no se inspeccionó el panel después de publicar.

## Editor QA en modal por pasos (2026-11-18)

- Crear y editar perfiles de prueba ahora abre un diálogo centrado de dos pasos: **Datos** y **Fotos**. El contenido se desplaza dentro del modal; encabezado, progreso y pie de acciones quedan anclados, con botones Cancelar/Atrás, Continuar y Guardar/Crear.
- La carga de fotos, validaciones, edición de estado y guardado usan las mismas rutas y datos; no requiere migración ni cambios de API. En pantallas estrechas, el modal respeta el área segura y la altura visible.
- Build de app, tooling, servidor, Vite y bundle API correcto. Publicado con Stripe Test en https://sugar-daddy.dibot.co/, run `1c547ffd-d696-459b-a62e-48dfa95ae462`. Página y `/api/health` respondieron 200; base disponible; el JS servido contiene los dos pasos y sus acciones.

### Corrección del avance del modal QA (2026-11-18)

- Se quitó el elemento `<form>` del diálogo QA para evitar que el avance del paso pudiera disparar un envío/cierre accidental. **Continuar** valida los campos visibles y pasa a Fotos; solo el botón final guarda. Validación de datos y fotos se conserva.
- Build correcto. Publicado con Stripe Test en https://sugar-daddy.dibot.co/, run `555b5d7f-5081-4627-85c2-6dc83533ba71`. Página y `/api/health` respondieron 200 con base disponible; el bundle servido contiene el modal y las acciones separadas.

## Lanzamiento Stripe Live y Android 1.4 (2026-11-18)

- Stripe Live revisado: cuenta MX con `charges_enabled=true`, `payouts_enabled=true`, perfil enviado y sin requisitos pendientes. Los precios referenciados por la app están activos y en MXN: Paquete semanal $49 de pago único y Sugar Premium $199 cada 30 días. Billing Portal activo; permite cambiar forma de pago y cancelar al fin del periodo sin prorrateo.
- Webhook Live habilitado en `https://sugar-daddy.dibot.co/api/webhooks/stripe`, con `checkout.session.completed`, eventos de checkout asíncrono, facturas y cambios/cancelación de suscripción. Se envió una prueba sintética firmada al runtime Live; respondió 200 `received=true` y, al ser `product.created` no procesado, no creó eventos de pago ni cambió usuarios.
- Publicación Live de Sugar en https://sugar-daddy.dibot.co/, run `c25485b4-1402-4523-9d53-4ba1e05b8322`. Portada y `/api/health` respondieron 200; la base reportó disponible. Los dos paquetes Android cargan ese host y usan por tanto el runtime Stripe Live. `.env.live` es la configuración de producción; `.env` de desarrollo conserva las claves Test.
- Release Android firmado con la misma clave de subida: paquete `com.appsfactory.sugar`, versionName `1.4`, versionCode `5`. APK y AAB verifican con el certificado público guardado en `sugar-upload-certificate.pem`.
- Archivos: `android-release/Sugar-1.4-release.apk` (15,926,644 bytes), `android-release/Sugar-1.4-release.aab` (15,328,514 bytes); hashes en `android-release/SHA256SUMS.txt`.
- No se completó un pago con tarjeta real; queda como verificación manual controlada antes de abrir cobros a usuarios.


## Actualización QA, notificaciones y Resend (2026-12-20)

- Admin → Mensajes → Perfiles de prueba: chips **Perfiles de prueba / Clientes reales** (lista completa de clientes reales; al elegir uno se escoge el perfil QA que escribe). En cada perfil QA aparece la sección **Clientes reales** para escribirles directamente. El chat QA ya no queda bloqueado en "solicitud enviada": se abre como chat directo (`status = mutual`). Botón de **regalo** en el chat QA para hombres con Premium de prueba (`POST /api/admin/qa/profiles/:id/conversations/:matchId/gifts`, sin espera de 24 h). `PATCH /api/admin/qa/users/:id/test-account` y botón **Pasar a prueba** en QA → Reales.
- Antonio (58, stefanosmith280@) y Rodolfo Gaona (64) pasados a cuentas de prueba con Premium de prueba directamente en Turso.
- App: el perfil completo (fotos + información) se abre desde Matches (foto o "Ver perfil") y desde el chat (nombre en el encabezado o tarjeta superior).
- Descubrir: primero perfiles reales nuevos, luego reales ya vistos (sin match ni bloqueo) si quedan menos de 20, y al final los de prueba.
- No leídos: tabla `match_reads` (migración 0019 + ensure-schema). `/api/matches` devuelve `unread` y `lastActivityAt` y ordena por actividad; `/api/notifications` incluye `chats` (conversaciones/mensajes sin leer y último mensaje). La app actualiza Matches cada 15 s, la bandeja de Chats cada 10 s, el chat abierto cada 5 s y los avisos cada 12 s; un push recibido con la app abierta refresca al instante. Toast "Nuevo mensaje de X" que abre ese chat; el push abre directamente la conversación.
- Regalos generan aviso (`kind = gift`) en app, push y correo.
- Biografía/nombre/ocupación: se bloquean teléfono, WhatsApp y redes (también números escritos con palabras, dígitos especiales y @usuario). Sin Premium responde 402 con la oferta de $199. Las biografías existentes con contacto se muestran ocultas a quien no tiene Premium.
- Edad de registro gratuito para hombres: 50+ (`freeManAge`). Hombres <50 sin plan ven el pop-up de Premium $199 al entrar.
- Resend: `api/email.ts`. **Pendiente / desactivado** (`EMAILS_ENABLED = false`) hasta verificar un dominio en Resend; luego configurar `RESEND_API_KEY` y `RESEND_FROM` en `.env.live` y poner la constante en true.
- Verificado: `tsc` de app, servidor y tooling, y ESLint sin errores. Build de Vite y publicación pendientes de correr en Windows con `publicar-dic20.bat` (el entorno Linux no tiene bun ni el binario nativo de rollup).
