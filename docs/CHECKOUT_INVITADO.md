# Checkout invitado y afiliación posterior — contrato (Fase 0)

Documento de referencia para las fases del cambio. Cualquier ajuste de contrato
debe reflejarse aquí, en `Back/README.md` y en
`Front/docs/BACKEND_INTEGRATION.md`.

## 1. Decisiones cerradas

- La compra no exige registro ni sesión.
- El pedido de invitado se guarda con `userId = null` y snapshot de
  comprador/envío. No se crean usuarios fantasma.
- Después de comprar se ofrece crear cuenta con Google, Facebook o registro
  tradicional para afiliar pedidos.
- La verificación de afiliación es por correo **o** por teléfono, a elección del
  cliente. Nunca se exigen ambos.
- Google/Facebook con correo verificado coincidente pueden omitir el OTP, pero
  la afiliación siempre requiere confirmación explícita.
- Después de verificar un contacto se listan todos los pedidos invitados no
  afiliados que coincidan y el cliente elige cuáles afiliar.
- El ID del pedido es código de referencia; por sí solo no permite leer datos
  ni afiliar. El número visible es `UPBUY-<año>-<6 dígitos>`.
- Los pedidos Wompi impagos expiran y liberan stock en la fase 5, usando
  `STOCK_RESERVATION_MINUTES` (30 minutos) y la reserva existente.

## 2. Campos obligatorios del checkout

Validados en frontend y backend; el servidor nunca confía en totales del
cliente.

| Campo | Regla |
|---|---|
| `shipping.recipientName` | Obligatorio, máx. 150 caracteres |
| `shipping.email` | Obligatorio, formato válido, se normaliza a minúsculas |
| `shipping.phone` | Obligatorio, mínimo 7 dígitos |
| `shipping.address` | Obligatorio, máx. 255 caracteres |
| `shipping.city` | Obligatorio, máx. 100 caracteres |
| `shipping.department` | Obligatorio, máx. 100 caracteres |
| `shipping.postalCode` | Opcional |
| `shipping.reference` | Opcional |
| `notes` | Opcional, máx. 1000 caracteres |
| `paymentMethodCode` | `wompi` o código COD permitido; inválido cae a Wompi |
| Aceptación de términos | Obligatoria en la UI antes de enviar |

Para un usuario con sesión, los campos faltantes se completan con su perfil y
dirección principal antes de validar. Si el perfil está incompleto, el checkout
no se bloquea: el formulario envía los datos restantes.

## 3. Flujo

1. El cliente arma el carrito y abre el checkout.
2. Si hay sesión, se precargan datos; si no, se usa el formulario de invitado.
3. `POST /api/orders` crea el pedido:
   - con sesión válida: `userId` del usuario;
   - sin sesión: `userId = null` y snapshot del formulario.
4. Si es invitado, el backend emite la cookie de acceso a pedido.
5. El cliente paga con Wompi o elige contra entrega.
6. La confirmación consulta el pedido con la misma credencial y muestra número,
   estado y datos de entrega.
7. Se ofrece crear cuenta. Al autenticarse, el cliente verifica correo o
   teléfono y afilia uno o varios pedidos no afiliados.

## 4. Credencial de invitado (Fase 1)

- Cookie `HttpOnly` firmada con `JWT_SECRET`, audiencia propia
  `upbuy-guest-order`, emisor `upbuy-api` y tipo `guest_order`.
- Contiene hasta 20 IDs de pedidos creados como invitado en ese navegador.
- Vigencia: 7 días. Cada pedido nuevo renueva la cookie.
- En producción: `Secure` y `SameSite=None` (front y API en dominios distintos).
  En desarrollo: `SameSite=Lax`.
- No es una sesión de usuario: no sirve para listar pedidos, cancelar, acceder a
  `/api/users/*` ni como token de `requireAuth`.
- Un token de sesión (`audience: upbuy-web`) no es aceptado como credencial de
  invitado, ni al contrario.
- Las mutaciones con cookie de invitado exigen `X-Upbuy-CSRF: 1` y origen
  permitido, igual que la cookie de sesión.

## 5. Contrato HTTP de la Fase 1

### Público / opcional

| Método | Ruta | Autorización | Notas |
|---|---|---|---|
| POST | `/api/orders` | Sesión opcional | Crea pedido. Invitado recibe cookie de acceso |
| GET | `/api/orders/:id/tracking?phone=&email=` | Público con teléfono o correo del pedido | Sin cambios |
| GET | `/api/orders/:id` | Dueño autenticado o invitado con cookie del pedido | Devuelve `items`, `payments` sin `rawPayload`, `history`, `canCancel` |
| POST | `/api/orders/:id/payment` | Dueño o invitado con cookie del pedido | URL de Wompi |
| POST | `/api/orders/:id/payment/verify` | Dueño o invitado con cookie del pedido | Body `{ transactionId }` |
| POST | `/api/payments/intent` | Dueño o invitado con cookie del pedido | Body `{ orderId, provider? }` |

Reglas de autorización:

- Sin sesión y sin cookie de invitado: `401`.
- Invitado con cookie que no incluye el pedido: `404` (no se revela si existe).
- Usuario autenticado con pedido de otro: `404`.
- El invitado no puede cancelar en Fase 1 (`canCancel = false`); la cancelación
  sigue siendo solo para sesión.

### Solo sesión

| Método | Ruta |
|---|---|
| GET | `/api/orders` y `/api/orders/mine` |
| POST | `/api/orders/:id/cancel` |
| GET/PUT | `/api/users/me` y direcciones |

`POST /api/orders` ya no usa `requireCompleteProfile`. La validación de datos de
entrega ocurre siempre en el servicio de pedidos sobre el snapshot completo.

## 6. Modelo de datos

### Ahora (Fase 1)

- `Order.userId` es nullable.
- `Order` guarda snapshot de envío (`recipientName`, `email`, `phone`, `address`,
  `city`, `department`, `postalCode`, `reference`), `addressSnapshot`, `notes`,
  totales y estados.
- No se requieren columnas nuevas en Fase 1.

### Fase 3 (afiliación) — implementado

- `Order.claimedAt` (`TIMESTAMPTZ`, nullable).
- `Order.claimMethod` (`VARCHAR(30)`, nullable): `google_email`,
  `facebook_email`, `email_otp`, `phone_otp`.
- `Order.phoneNormalized` (`VARCHAR(30)`): teléfono en dígitos para
  coincidencias; se rellena al crear el pedido y se hace backfill de legados.
- `usuarios.emailVerifiedProvider` (`google` | `facebook`) y
  `usuarios.emailVerifiedAt`: constancia del correo verificado por el proveedor
  social al iniciar sesión.
- Tabla `order_claim_otps` con `codeHash` (HMAC-SHA256 con `JWT_SECRET` y el
  id del registro), `channel`, `target`, `attempts`, `maxAttempts`,
  `expiresAt`, `verifiedAt` y `consumedAt`. Nunca se guarda el código en claro.
- Auditoría de afiliación en `audit_logs` (`entity = order`,
  `action = claimed`) con actor, pedido, método y fecha.
- Columnas nuevas mediante `ensureGuestClaimSchema` (idempotente, llave
  `pg_advisory_lock` propia `2147483014`). Script manual:
  `npm run db:migrate:guest-claims`.

## 7. Reglas de afiliación (Fase 3)

- El OTP se envía al correo o al teléfono que quedó en el pedido, no a un valor
  arbitrario del navegador.
- Código de 6 dígitos, hash en base de datos, vigencia 10 minutos, máximo 5
  intentos, un código activo por pedido/canal y rate limit por IP/usuario.
- Respuestas genéricas ante pedidos inexistentes, ya afiliados o contactos que
  no coinciden, para evitar enumeración.
- Google/Facebook: solo cuentan como correo verificado cuando el proveedor
  entrega el correo como verificado. Si coincide con el del pedido, se listan
  los pedidos y el cliente confirma explícitamente.
- Tras verificar un correo o teléfono se listan todos los pedidos invitados no
  afiliados que coincidan por ese contacto normalizado.
- Afiliar asigna `userId`, `claimedAt` y `claimMethod`; no modifica el snapshot.
- Mismo usuario: idempotente. Otro usuario: rechazo. Sin transacción abierta
  entre verificación y afiliación: la transacción cubre solo la escritura.
- Un pedido afiliado aparece en `GET /api/orders` del usuario y el admin lo ve
  con su usuario vinculado.

## 8. Endpoints de afiliación (Fase 3) — implementados

| Método | Ruta | Autorización | Uso |
|---|---|---|---|
| GET | `/api/orders/claims/channels` | Público | `{ email: boolean, phone: boolean }`: disponibilidad de canales OTP |
| POST | `/api/orders/claims/start` | Sesión | Body `{ orderId?, contact?, channel: "email"\|"phone" }`. Envía OTP al contacto del pedido (o al contacto indicado si coincide con un pedido invitado). Respuesta genérica `{ ok, challengeId, channel, maskedTarget, expiresIn, message }` |
| POST | `/api/orders/claims/verify` | Sesión | Body `{ challengeId, code }`. Verifica OTP y devuelve `{ ok, channel, method, verifiedContact, orders[] }` con todos los pedidos invitados no afiliados que coinciden |
| POST | `/api/orders/claims/attach` | Sesión | Body `{ orderIds[], challengeId? }`. Afilia explícitamente uno o varios pedidos. Sin `challengeId` exige correo verificado por Google/Facebook. Idempotente para el mismo usuario; `409 ORDER_ALREADY_CLAIMED` si pertenece a otro |
| GET | `/api/orders/claimable` | Sesión | Lista pedidos invitados no afiliados que coinciden con el correo verificado por Google/Facebook: `{ provider, verifiedEmail, method?, orders[] }` |

Reglas de respuesta y seguridad:

- `start` responde igual exista o no el pedido/contacto (no enumeración). Un
  `orderId` inexistente, ya afiliado o de otro dueño devuelve `challengeId`
  genérico sin crear OTP ni enviar nada.
- El canal teléfono responde `503 WHATSAPP_NOT_CONFIGURED` si faltan
  credenciales de WhatsApp o `WHATSAPP_TEMPLATE_AUTH`; el front lo muestra no
  disponible y deja correo.
- El canal correo usa `Services/gmail.js` con `GOOGLE_MAIL_REFRESH_TOKEN`.
- El OTP se invalida al emitir uno nuevo para el mismo usuario/canal/destino;
  un código verificado sirve para afiliar durante 30 minutos.
- Afiliar un pedido ajeno responde `409`; un pedido que no coincide con el
  contacto verificado responde `404`. La transacción con `FOR UPDATE` cubre
  solo la escritura y serializa afiliaciones concurrentes.

## 9. Canales de verificación

- **Correo:** mailer existente (`Services/gmail.js`) en Fase 3/4. En Fase 1 no
  se envían correos nuevos.
- **Teléfono:** WhatsApp Cloud API con plantilla de autenticación. Si no está
  configurado, el front muestra el canal no disponible y queda correo.
- No se implementa SMS en este cambio salvo que se defina un proveedor nuevo.

## 10. Stock y abuso (Fase 5) — implementado

- Los pedidos Wompi impagos (`pending_payment` + `unpaid`) se cancelan al
  superar `STOCK_RESERVATION_MINUTES` (30) desde su creación o al vencer su
  reserva. Si la reserva estaba activa (`STOCK_RESERVATION_ENABLED=true` y
  `stockReservedUntil` presente), se libera stock con `releaseOrderStock`.
- La expiración corre de forma lazy al crear pedidos, al iniciar un pago Wompi
  y en la corrida del cron (`releaseExpiredReservations`).
- Límites: creación de pedidos 20/hora; invitados 8/hora por IP; contra entrega
  de invitados 3/hora por IP; OTP inicio 5/15 min, verificación 10/15 min y
  afiliación 20/hora (clave usuario autenticado).
- Variables de producción: `GOOGLE_MAIL_CLIENT_ID`, `GOOGLE_MAIL_CLIENT_SECRET`,
  `GOOGLE_MAIL_REFRESH_TOKEN`, `GOOGLE_MAIL_FROM` para OTP/confirmaciones y
  `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_AUTH`
  para OTP por WhatsApp.

## 12. Fase 4 — Admin y comunicaciones (implementado)

- `GET /api/admin/orders` agrega `buyerType` (`registered` | `guest` |
  `claimed_guest`), acepta filtro `buyerType` y búsqueda `q` por número, UUID,
  correo, teléfono (incluido `phoneNormalized`) y destinatario.
- `GET /api/admin/orders/:id` incluye `claimedAt`, `claimMethod`, `buyerType`,
  `user` vinculado y `claims[]` con la auditoría de afiliación (actor, fecha,
  método y nota).
- `GET /api/admin/orders/stats` incluye `guestMetrics`: `guestOrders`,
  `claimedGuestOrders`, `guestPurchases`, `registeredOrders`,
  `affiliationRate` y `guestShare`.
- Al crear un pedido web se envía correo transaccional de compra al correo del
  snapshot aunque no exista usuario; al afiliar se envía confirmación por
  correo (y WhatsApp si está configurado).

## 11. Matriz de pruebas de la Fase 1

- Token de invitado: ida y vuelta, múltiples pedidos, límite, expiración,
  firma manipulada y audiencia incorrecta.
- Un token de sesión no autoriza como invitado y viceversa.
- `GET /api/orders/:id` y pagos: dueño sí; invitado con pedido sí; invitado sin
  ese pedido no; usuario ajeno no; sin credenciales 401.
- `GET /api/orders` y cancelar siguen exigiendo sesión.
- CSRF exige cabecera cuando hay cookie de invitado.
- Validación de snapshot: campos obligatorios, correo y teléfono.
- Regresión: creación con perfil completo y con perfil incompleto completado en
  el body.
- Webhook Wompi no depende de `userId`.

## 13. Matriz de pruebas de las fases 3 a 5

- `Back/test/guest.claims.test.js`: normalización de correo/teléfono, hash de
  OTP sin texto claro, respuesta genérica ante pedido inexistente, OTP único e
  invalidación del anterior, intentos fallidos, verificación y listado de
  coincidentes, afiliación idempotente, rechazo a otro usuario, afiliación con
  correo verificado de Google, concurrencia de afiliación y expiración de
  pedidos Wompi impagos.
- Pruebas existentes de checkout invitado, webhooks, admin, reglas de estado y
  contra entrega se ejecutan en `cd Back && npm test`.
- Frontend: `cd Front && npm run typecheck && npm run build`.
