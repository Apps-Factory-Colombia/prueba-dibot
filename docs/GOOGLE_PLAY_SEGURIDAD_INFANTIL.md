# Google Play · Estándares de seguridad infantil (Sugar)

Guía para responder el rechazo por la política de estándares de seguridad infantil (EASI / CSAE).

## Qué incluye la app (versión 1.7, versionCode 8)

| Requisito de Google Play | Dónde está en Sugar |
| --- | --- |
| Estándares publicados contra EASI | https://appsfactory.com.co/child-safety/sugar (y dentro de la app en `/child-safety`) |
| Mecanismo de denuncia en la app | Perfil → Seguridad y ayuda → **Reportar un problema** (motivos incluyen «Explotación o abuso sexual infantil (EASI)» y «Posible persona menor de 18 años») |
| Denuncia de perfiles y chats | Descubrir → «Reportar o bloquear»; Chat → «Seguridad» (permite elegir un mensaje concreto y bloquear) |
| Confirmación al usuario | Pantalla «Denuncia enviada» con referencia `SR-XXXXXXXX`; estado visible en Perfil → Mis denuncias |
| Almacenamiento | Tablas `safety_reports` y `safety_report_events` (Turso) |
| Revisión y moderación | `/admin` → pestaña **Denuncias**: filtros, detalle con evidencia, en revisión / resolver / cerrar, suspender o reactivar cuenta, eliminar mensaje, eliminar fotos, bloquear contacto, historial |
| Aviso al responsable | Cada denuncia EASI o de posible menor se marca **urgente** y envía un correo al responsable (requiere `AGENTMAIL_API_KEY` en `.env.live`; sin clave queda visible como urgente en el panel) |
| Contacto del responsable | appsfactorycolombia@gmail.com |

## Declaración en Play Console

Política y programas → Contenido de la app → **Estándares de seguridad infantil**:

1. URL de los estándares publicados: `https://appsfactory.com.co/child-safety/sugar`
2. Mecanismo de comentarios dentro de la app: **Sí** — «Perfil → Seguridad y ayuda → Reportar un problema».
3. Cómo se aborda el CSAM: se elimina el contenido, se cierra la cuenta y se informa a las autoridades competentes (y al NCMEC cuando corresponda).
4. Cumplimiento de las leyes de seguridad infantil: **Sí**.
5. Punto de contacto sobre CSAM: appsfactorycolombia@gmail.com.

## Instrucciones de acceso para el revisor

Pegar en Play Console → Contenido de la app → **Acceso a la app** (las credenciales se entregan fuera del repositorio):

> 1. Abre Sugar e inicia sesión con la cuenta de revisión indicada.
> 2. Toca la pestaña **Perfil** (última pestaña de la barra inferior).
> 3. En la tarjeta **Seguridad y ayuda**, toca **Reportar un problema**.
> 4. Elige el motivo «Explotación o abuso sexual infantil (EASI)», escribe una descripción de al menos 10 caracteres y toca **Enviar denuncia**. Verás la confirmación con la referencia.
> 5. En **Mis denuncias** puedes ver el estado. En la misma tarjeta, **Estándares de seguridad infantil** abre la política.
> 6. Desde cualquier perfil (Descubrir → «Reportar o bloquear») o chat (botón «Seguridad») también se puede denunciar y bloquear.

## Prueba funcional

`bun scripts/test-safety-reports.ts` recorre el flujo completo (envío, validaciones, chat con mensaje concreto, ruta antigua, panel admin, acciones de moderación y cierre). Variables: `SAFETY_TEST_BASE_URL`, `SAFETY_TEST_USER_EMAIL`, `SAFETY_TEST_USER_PASSWORD`, `SAFETY_TEST_ADMIN_EMAIL`, `SAFETY_TEST_ADMIN_PASSWORD`.
