# Guía de pruebas de Sugar y Stripe

Última comprobación: 18 de noviembre de 2026.

## Antes de empezar

- QA publicado: <https://sugar-daddy.dibot.co/> está en **Stripe Test**. Para los checkouts usa solo tarjetas de prueba; no uses tarjetas reales.
- El endpoint `/api/health` respondió `ok: true` y `database: true`. En la primera carga hubo un 504 temporal del host; al recargar, salud y portada respondieron bien. Si vuelve a quedarse cargando, recarga una vez. Si `/api/health` sigue en 504, pausa las pruebas y avisa al equipo.
- No uses una cuenta que ya tenga Premium activo. Crea correos de QA nuevos y distintos para evitar que Stripe o Sugar consideren que ya tienes un plan.
- Usa un perfil/ventana de navegador separado para cada cuenta. Si inicias otra cuenta en el mismo perfil, cambiarás la sesión.
- Para aparecer en Descubrir, carga **3 fotos** y completa el perfil. Las fotos pendientes se muestran durante la revisión; un administrador puede revisarlas y aprobarlas desde `/admin` → **Moderar** → **Fotos por revisar**.
- `/admin` → **QA** tiene un espacio separado para crear perfiles de prueba, obtener sus credenciales y cambiar sus tres imágenes. Solo muestra cuentas marcadas como prueba.
- Acepta los términos y declara que tienes 18 años o más. Para los hombres, ocupación y salario son obligatorios.

## Cuentas que conviene crear

| Alias QA | Tipo y edad | Uso |
| --- | --- | --- |
| Mujer-A (Maria) | Mujer, 25 | Match con Hombre-A, un mensaje, regalos y Premium |
| Hombre-A | Hombre, 40 | Match con Mujer-A, acceso base gratuito y Premium |
| Hombre-B | Hombre, 30 | Diez deslizamientos gratis y paywall semanal de $49 después |
| Mujer-B | Mujer, 28 | Match con Hombre-B y paywall semanal de $49 al llegar a diez deslizamientos |

Usa datos e imágenes de prueba que tengas derecho a utilizar. El registro se completa en varios pasos: tipo de perfil, datos básicos, declaración de mayoría de edad y tres fotos.

## 1. Perfiles y matches preparados

1. Abre el sitio en cuatro perfiles de navegador separados e inicia sesión en las cuentas ya creadas.
2. Mujer-A y Hombre-A ya tienen un match; Hombre-B y Mujer-B también. Las cuatro cuentas están en CDMX para respetar el filtro de ciudad.
3. En CDMX hay 41 cuentas QA de mujeres y 32 de hombres (39 y 30 perfiles sintéticos, más las cuentas A/B). Las fotos pendientes aparecen y siguen disponibles para revisión desde el admin.
4. Hombre-A, de 40 años, tiene acceso base a perfiles y chat; todavía no tiene regalos ni compartir contactos. Hombre-B puede abrir su match y enviar un primer mensaje gratuito; después se ofrece el paquete semanal de $49 y el chat muestra un botón fijo para continuar.

## 2. Probar el paquete semanal de un hombre menor de 35

Con **Hombre-B**:

1. Al terminar el registro no debe aparecer un cobro inmediato. Abre Descubrir y confirma que puedes ver perfiles.
2. Toma diez decisiones entre **Me gusta** y **Pasar**. Al completar la décima debe aparecer la oferta del **Paquete semanal · $49 MXN / 7 días**.
3. Para probar el pago, repite el flujo en local/Stripe Test y usa la tarjeta de prueba de la sección “Tarjetas Stripe de prueba”. No completes el Checkout en producción.
4. Regresa a Sugar. Si aparece “Pago aún sin confirmar”, pulsa **Comprobar de nuevo**.
5. Entra a **Perfil → Plan y facturación**. Debe decir **Paquete semanal**, modo **Test** y mostrar el vencimiento.
6. Abre Descubrir, Matches y Chats. El pase debe habilitar el acceso completo. El pago semanal es único y no crea una suscripción recurrente ni botón de cancelación.

## 3. Probar el límite de un mensaje y el paquete semanal de una mujer

Con **Mujer-A**, antes de comprar Premium:

1. Abre **Matches** para encontrar el match de QA entre **Hombre-A** y **Mujer-A**. Los perfiles pueden aparecer con fotos pendientes de revisión.
2. En Chats, abre el match y envía un mensaje normal. El primer mensaje debe enviarse y ofrecer el paquete semanal de $49.
3. Cierra la oferta y confirma que queda una acción fija para comprar el pase, sin abrir otro modal al seguir escribiendo o volver a entrar al chat.
4. Completa Checkout con la tarjeta de prueba. Regresa a Sugar y comprueba el pago si hace falta; el acceso debe actualizarse y Descubrir no debe volver a pedir que actives el pase.
5. En Perfil verifica **Paquete semanal** y su vencimiento. Envía otro mensaje y confirma que el límite se levantó.

## 4. Probar el límite de diez deslizamientos

Con **Mujer-B**, todavía sin paquete:

1. En Descubrir, toma diez decisiones entre Like y Pasar.
2. Al llegar a diez debe aparecer la oferta semanal de $49.
3. Para probar un rechazo, usa la tarjeta de fondos insuficientes indicada abajo. Stripe debe rechazarlo y el perfil debe seguir sin acceso semanal.
4. Reintenta con la tarjeta Visa aprobada. Al confirmar el pago, vuelve a Sugar y comprueba **Perfil → Plan y facturación**.
5. Confirma que ahora puede recorrer todos los perfiles.

## 5. Probar Sugar Premium y evitar un segundo cobro semanal

Con **Hombre-A**, de 40 años:

1. Abre **Perfil → Plan y facturación** y compra **Sugar Premium · $199 MXN / 30 días**.
2. Paga con la tarjeta Visa de prueba y vuelve a la app.
3. En Perfil debe aparecer **Sugar Premium**, modo **Test**, con su fecha del periodo. Debe incluir chat y perfiles ilimitados, regalos, y compartir/recibir WhatsApp o teléfono.
4. El paquete semanal ya no debe ofrecerse como un cobro adicional mientras Premium esté activo. Prueba Descubrir y Chats: no deben pedir otro pago semanal.
5. En Stripe Test verifica que Premium sea una suscripción recurrente cada 30 días, separada del pago único semanal.

## 6. Probar regalos y privacidad del teléfono

1. Con Hombre-A y Mujer-A, confirma primero que existe el match.
2. En Hombre-A abre **Envía regalos**, selecciona a Mujer-A y manda un regalo. Los valores que muestra el catálogo son referencias; el regalo no cobra ese valor.
3. Mujer-A todavía tiene solo el paquete semanal. Entra a **Recibe regalos** e intenta abrir el regalo: Sugar Premium debe aparecer como requisito; el regalo no debe revelar su contenido todavía.
4. Antes de Premium, en el chat intenta enviar un número o enlace de WhatsApp desde Mujer-A. Debe aparecer el paywall Premium y el contacto no debe guardarse.
5. Con Hombre-A (Premium), envía en el chat un teléfono/enlace de WhatsApp de prueba. En Mujer-A (sin Premium), el mensaje debe verse como **Contacto oculto**.
6. Compra Sugar Premium para Mujer-A desde el paywall. Vuelve a Recibe regalos: ahora debe poder abrirlo. En el chat, el contacto oculto debe ser visible con Premium.
7. El perfil del remitente debe reflejar que el regalo fue abierto. Solo se permite un regalo por match cada 24 horas; no repitas el envío para esta prueba.

## 7. Probar Stripe Billing y cancelación

1. En Hombre-A o Mujer-A abre **Perfil → Administrar plan y cancelar**. La página debe ser el portal de Stripe en modo test.
2. Revisa el plan y el método de pago. Programa la cancelación al final del periodo, no una cancelación inmediata.
3. Vuelve a Sugar. Debe mostrar que se cancelará al terminar el periodo y conservar los beneficios hasta esa fecha.
4. En Stripe Test comprueba que la suscripción siga activa con cancelación al final del periodo. Un plan semanal pagado una sola vez solo muestra su vencimiento.

## Tarjetas Stripe de prueba

- **Pago aprobado:** Visa `4242 4242 4242 4242`, cualquier fecha futura, CVC de tres dígitos y cualquier código postal.
- **Rechazo por fondos insuficientes:** `4000 0000 0000 9995`, con fecha futura y CVC.
- Solo introdúcelas en el Checkout de Stripe abierto desde esta app en modo Test. No uses tarjetas reales ni el entorno live. [Stripe: tarjetas y pruebas de pago](https://docs.stripe.com/testing).

## Qué comprobar en el Dashboard Stripe Test

- Hay un pago de $49 para cada cuenta que compró el paquete semanal; son pagos únicos.
- Cada compra de Premium aparece como una suscripción de $199 MXN cada 30 días.
- El evento `checkout.session.completed` llegó al webhook del sitio. Al administrar una suscripción, debe registrarse también la actualización correspondiente.
- Una tarjeta rechazada no debe activar el plan ni aparecer como pago exitoso.
- La cancelación de Premium queda programada para el fin del periodo y mantiene el acceso hasta entonces.

## Resultado esperado

- Premium activo cubre los beneficios semanales: **no se cobra $49 adicional mientras los $199 de Premium estén vigentes**.
- El paquete semanal concede chat y todos los perfiles durante 7 días; es pago único y no incluye regalos ni intercambio de teléfono.
- Premium concede esos mismos accesos, regalos y compartir/recibir teléfonos durante 30 días.
- El perfil muestra el plan y el modo Stripe conectado. La publicación de este sitio está en **Test**; los productos y el portal live existen, pero el sitio no está publicado con la clave live.
