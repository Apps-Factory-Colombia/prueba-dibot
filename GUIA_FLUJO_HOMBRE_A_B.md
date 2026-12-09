# Guía de prueba: Hombre A y Hombre B

## Antes de probar pagos

La publicación actual de `https://sugar-daddy.dibot.co/` usa Stripe **Test**. Completa allí únicamente los checkouts con tarjetas de prueba; no uses tarjetas reales.

Usa un perfil de navegador separado para cada cuenta. Para aparecer en Descubrir, el perfil debe estar activo y tener tres fotos cargadas. Las fotos pendientes también se muestran mientras el administrador las revisa desde `/admin` → **Seguridad** → **Fotos por revisar**. Las cuentas que harán match deben seleccionar la misma ciudad.

## Cuentas

| Cuenta | Perfil | Regla que se prueba |
| --- | --- | --- |
| Hombre A | Hombre, 40 años | Acceso gratuito; Premium para regalos y compartir contacto |
| Hombre B | Hombre, 30 años | Diez perfiles/deslizamientos gratis y luego paquete semanal de $49 MXN |
| Mujer A (Maria) | Mujer, 25 años | Match, chat, recibir regalos y ver contacto |
| Mujer B | Mujer, 28 años | Match, diez deslizamientos gratis y paquete semanal |

El entorno de QA tiene 41 cuentas de mujeres y 32 de hombres en CDMX (39 y 30 perfiles sintéticos, más las cuentas A/B). Los matches A/A y B/B ya están creados. En `/admin` → **QA** se pueden crear más cuentas y cambiar sus fotos.

## 1. Hombre A: acceso gratuito y Premium

1. Inicia sesión con Hombre A, de 40 años, y confirma que su perfil está completo con tres fotos.
2. En **Perfil → Plan y facturación**, confirma que aparece **Acceso gratuito**. No debe tener un paquete semanal de $49 activo ni necesitarlo por la regla de edad.
3. Compra Sugar Premium en el entorno Test: $199 MXN cada 30 días. Usa una tarjeta de prueba de Stripe, nunca una tarjeta real.
4. Confirma que el estado cambia a **Sugar Premium** y que se habilitan chat, perfiles, regalos y compartir WhatsApp o teléfono.

## 2. Hombre B: diez deslizamientos gratis y paquete semanal

1. Inicia sesión con Hombre B, de 30 años, y confirma que su perfil tiene tres fotos.
2. Al entrar a Descubrir no debe salir un cobro inmediato: puede ver perfiles y tomar diez decisiones entre **Me gusta** y **Pasar**.
3. Al completar la décima decisión, debe aparecer el paywall de **Paquete semanal · $49 MXN / 7 días**.
4. Completa Checkout con una tarjeta de prueba en el modo Test publicado. Si Sugar indica que el pago aún se verifica, pulsa **Comprobar de nuevo**.
5. En **Perfil → Plan y facturación**, confirma Paquete semanal, modo Test y su vencimiento. Debe habilitar chat y todos los perfiles durante siete días; es pago único y no incluye regalos ni compartir contactos.
6. Prueba un rechazo con `4000 0000 0000 9995`. El plan no debe activarse.

## 3. Match y chat con Mujer A

1. Mujer A y Hombre A ya tienen un match de QA preparado en CDMX. Abre **Matches** desde ambas cuentas para verlo.
2. Hombre B y Mujer B también tienen un match preparado. Hombre B puede abrir el match y enviar un primer mensaje normal sin pagar; al enviarlo aparece la oferta semanal de $49.
3. Envía un mensaje normal desde Mujer A. Debe aparecer la oferta semanal de $49 después del primer mensaje, ya enviado.
4. Cierra la oferta. El chat debe mostrar una acción fija para continuar con el paquete semanal; no debe repetir el modal por cada intento. Al pagar y volver, el pase debe quedar activo y no pedir que se active otra vez.
5. La oferta también aparece al alcanzar diez deslizamientos sin paquete activo.

## 4. Regalos y privacidad del contacto

1. Con Hombre A sin Premium, intenta enviar un regalo. Debe aparecer la oferta Premium y no debe cobrarse el valor de referencia del regalo.
2. Activa Premium para Hombre A y envía el regalo a Mujer A. Sin Premium, Mujer A debe ver el regalo recibido, pero no abrirlo.
3. Activa Premium para Mujer A y abre el regalo. Los valores del catálogo son referencias; no se cobran aparte.
4. Desde Hombre A con Premium, comparte un número ficticio de prueba en el chat. Mujer A sin Premium debe verlo oculto; con Premium debe poder verlo.
5. En **Perfil → Administrar plan y cancelar**, abre Stripe Billing y programa la cancelación al final del periodo. Premium debe seguir activo hasta su vencimiento.

## Reglas esperadas

- Hombre A, de 40 años, conserva acceso gratuito; el paquete semanal no se activa automáticamente.
- Hombre B, de 30 años, puede explorar y dar diez deslizamientos gratis; después requiere el paquete semanal de $49 para continuar y usar Matches/Chats.
- Sugar Premium, $199 MXN por 30 días, cubre el acceso semanal y añade regalos y contactos. No se cobra el paquete de $49 aparte mientras Premium está vigente.
- Completa todos los checkouts de esta guía únicamente en Stripe Test. Para validación manual usa la tarjeta `4242 4242 4242 4242`, una fecha futura y cualquier CVC de tres dígitos.
