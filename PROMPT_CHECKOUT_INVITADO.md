# Prompt ejecutable — Checkout invitado y afiliación posterior de pedidos

> Pega este archivo completo como contexto en un agente nuevo. Ejecuta las fases
> en orden, sin adelantar fases futuras. Respeta `AGENTS.md` y `Front/AGENTS.md`.
> No inventes endpoints ni cambies el contrato sin actualizar
> `docs/CHECKOUT_INVITADO.md`, `Back/README.md` y
> `Front/docs/BACKEND_INTEGRATION.md`.

## Contexto

UPBUY es un monorepo con dos paquetes independientes:

- `Back/`: Node 22 + Express 4 + Sequelize 6 + PostgreSQL, CommonJS.
- `Front/`: Next.js 16 + React 19 + TypeScript + Tailwind v4.

Hoy el checkout exige sesión y perfil completo, lo que frena ventas. El objetivo
es permitir comprar como invitado, guardar los datos del formulario como
snapshot del pedido, y ofrecer después registro con Google/Facebook para afiliar
la compra.

Decisiones de negocio cerradas:

1. La compra no exige registro ni inicio de sesión.
2. Los datos obligatorios del formulario son el control del pedido para
   invitados. No se crean usuarios fantasma.
3. Después de comprar se sugiere crear cuenta con Google/Facebook o registro
   tradicional para afiliar el pedido y acceder al historial.
4. La afiliación se verifica por correo **o** por teléfono, a elección del
   cliente. Nunca son obligatorios los dos.
5. Si el correo verificado de Google/Facebook coincide con el del pedido, se
   ofrece la afiliación y el cliente confirma explícitamente.
6. Después de verificar un correo o teléfono se muestran todos los pedidos
   invitados no afiliados que coincidan, y el cliente elige cuáles afiliar.
7. El ID del pedido es código de referencia, pero por sí solo no autoriza a ver
   datos personales ni a afiliar. Siempre se exige verificación.
8. Los pedidos Wompi sin pagar tendrán expiración y liberación de stock en la
   fase de endurecimiento.

El contrato detallado de la Fase 0 vive en `docs/CHECKOUT_INVITADO.md`.

## Reglas del repositorio

- Comentarios y documentación en español.
- No uses `console.log` en backend; usa `Utils/logger.js`.
- Errores de negocio con `Utils/HttpError.js` y `Utils/respond.js`.
- No expongas estados crudos de proveedores ni payloads crudos de pago al
  comprador.
- No agregues secretos al repo. Variables nuevas van en `.env.example` y se
  documentan.
- No rompas el flujo actual de usuarios registrados.
- Al terminar cada fase con cambios de backend: `cd Back && npm test`.
- Al terminar cada fase con cambios de frontend: `cd Front && npm run typecheck && npm run build`.
- Actualiza la documentación de contrato cuando cambie un endpoint.

## Fase 0 — Contrato y definición

Objetivo: dejar cerrado el flujo funcional, el contrato HTTP, el modelo de datos
y las reglas de seguridad.

Entregables:

- `docs/CHECKOUT_INVITADO.md` con flujo, campos, endpoints, estados, modelo de
  datos, reglas de verificación y matriz de pruebas.
- Confirmar canales OTP: correo por el mailer existente y teléfono por WhatsApp
  Cloud API con plantilla de autenticación. Si WhatsApp no está configurado, el
  canal teléfono se muestra no disponible y queda correo.
- Confirmar que no hay migración destructiva y que cualquier columna nueva se
  agrega con un `ensure*Schema` idempotente y su propia llave
  `pg_advisory_lock`.

Criterio de aceptación: el contrato no tiene decisiones abiertas y las fases
siguientes pueden implementarse sin inventar reglas.

## Fase 1 — Backend de pedidos invitados

Objetivo: permitir crear, consultar y pagar pedidos sin sesión sin abrir
endpoints ni filtrar datos.

Tareas:

- `POST /api/orders` con sesión opcional. Sin sesión crea el pedido con
  `userId = null` y snapshot de comprador/envío.
- Mantener la validación del servidor sobre items, precios, envío, stock y
  datos obligatorios. Para usuarios con sesión, el perfil completa solo los
  campos faltantes; si el perfil está incompleto no se bloquea el checkout.
- Emitir una credencial de invitado firmada, HttpOnly y limitada a los pedidos
  creados en ese navegador. No es una sesión de usuario.
- Permitir `GET /api/orders/:id`, `POST /api/orders/:id/payment`,
  `POST /api/orders/:id/payment/verify` y `POST /api/payments/intent` al dueño
  autenticado o al invitado con credencial para ese pedido.
- Mantener `GET /api/orders`, `/api/orders/mine` y
  `POST /api/orders/:id/cancel` solo para sesión.
- Mantener el webhook Wompi trabajando por pedido y monto guardado.
- La protección CSRF debe cubrir también las mutaciones con cookie de invitado.
- Avisar al administrador de compras web de invitados; no crear notificación
  interna para invitados.
- Pruebas: creación de token, rechazo de token de sesión como token de invitado,
  acceso por pedido, validación de snapshot, regresión del flujo registrado.

Criterio de aceptación: un invitado crea un pedido y obtiene su detalle e
inicia/verifica su pago; otro invitado o un usuario sin relación no puede
hacerlo; el flujo registrado sigue funcionando.

## Fase 2 — Frontend de checkout invitado

Objetivo: quitar el muro de login y completar la compra desde la UI.

Tareas:

- `Front/src/app/(store)/checkout/page.tsx` sin redirección obligatoria a
  login. Detectar sesión opcional.
- Formulario de invitado con campos obligatorios.
- Usuario con sesión: precargar datos y direcciones; si faltan datos, permitir
  completarlos en checkout sin redirigir a “Mi perfil”.
- Enviar `shipping` completo en todos los casos.
- Confirmación y seguimiento de invitado usando la cookie de pedido.
- Textos en español, accesibilidad y diseño según `Front/AGENTS.md`.
- Pruebas manuales del flujo completo y `npm run typecheck && npm run build`.

Criterio de aceptación: compra completa como invitado desde carrito hasta
confirmación, pago y seguimiento; usuario registrado conserva su flujo.

## Fase 3 — Registro posterior y afiliación

Objetivo: convertir al invitado en usuario y vincular pedidos con verificación.

Tareas backend:

- Modelo de afiliación: en `Order`, `claimedAt`, `claimMethod`; auditoría en
  `audit_logs`. Mantener `userId` como dueño actual. No sobrescribir el snapshot.
- Normalizar correo y teléfono del pedido para coincidencias.
- Endpoints autenticados:
  - iniciar verificación por correo o teléfono para un pedido o contacto;
  - confirmar OTP;
  - listar pedidos invitados no afiliados que coincidan con el contacto
    verificado;
  - afiliar explícitamente uno o varios pedidos.
- Google/Facebook con correo verificado coincidente puede omitir OTP, pero la
  afiliación siempre es una confirmación explícita.
- OTP: 6 dígitos, hash en base de datos, 10 minutos, máximo de intentos, un solo
  código activo, rate limit por IP/usuario/pedido, respuestas que no revelen si
  un pedido o contacto existe.
- Afiliación idempotente para el mismo usuario; rechazo si el pedido ya pertenece
  a otro; auditoría con actor, fecha y método.
- Correos/WhatsApp de OTP y confirmación de afiliación.

Tareas frontend:

- Invitación post-compra con Google, Facebook y registro tradicional.
- Retorno al pedido después de autenticarse.
- Pantalla de verificación por correo o teléfono.
- Lista de pedidos coincidentes y confirmación explícita.
- “Mis pedidos” muestra los pedidos afiliados.

Criterio de aceptación: un invitado crea cuenta, verifica un contacto y afilia
uno o varios pedidos; los pedidos aparecen en su historial; no puede afiliar
pedidos ajenos.

## Fase 4 — Admin y comunicaciones

Objetivo: que el panel y los correos reflejen correctamente al invitado.

Tareas:

- Mostrar tipo de comprador: registrado, invitado o invitado afiliado.
- Detalle con usuario vinculado, fecha, método y auditoría.
- Filtros y búsqueda por correo, teléfono, número de pedido e ID.
- Correos transaccionales de compra al correo del snapshot, aunque no exista
  usuario.
- Métricas de conversión de invitados y tasa de afiliación.

Criterio de aceptación: el admin distingue y encuentra compras de invitados y
ve la afiliación cuando ocurre.

## Fase 5 — Endurecimiento

Objetivo: cerrar abuso, stock y calidad antes de producción.

Tareas:

- Expiración de pedidos Wompi sin pagar según `STOCK_RESERVATION_MINUTES` y
  liberación de stock con la maquinaria existente.
- Rate limits para creación de pedidos, pagos, OTP, verificación y afiliación.
- Revisar límites de contra entrega para invitados.
- Pruebas de concurrencia de afiliación, expiración de reservas, idempotencia
  de webhooks y accesibilidad.
- Ejecutar `cd Back && npm test` y `cd Front && npm run typecheck && npm run build`.
- Verificar variables de entorno de correo y WhatsApp en producción.

Criterio de aceptación: todas las pruebas pasan, no hay stock retenido
indefinidamente por pedidos impagos y los canales OTP funcionan en producción.

## Estado de ejecución

- Fase 0: completada en `docs/CHECKOUT_INVITADO.md`.
- Fase 1: implementada en backend y cubierta con pruebas.
- Fase 2: implementada en frontend (checkout invitado, confirmación y seguimiento).
- Fase 3: implementada (OTP correo/WhatsApp, afiliación Google/Facebook, panel
  de afiliación, retorno al pedido y "Mis pedidos").
- Fase 4: implementada (tipo de comprador, auditoría, filtros/búsqueda,
  correos transaccionales y métricas de invitados).
- Fase 5: implementada (expiración de Wompi impagos, liberación de stock, rate
  limits y pruebas de concurrencia/idempotencia).
