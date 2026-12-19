# Upbuy — Backend (dropshipping Dropi)

API REST en Node.js + Express + Sequelize (PostgreSQL) para una tienda con
dropshipping. La lógica de negocio vive en servicios; las rutas solo validan y
delegan.

**La fuente de verdad es Upbuy.** Los estados crudos de los proveedores nunca se
exponen: se mapean a estados canónicos. Si el proveedor falla, el pedido sigue
su curso y queda marcado para reintentar.

---

## 1. Requisitos

- Node.js 18+ (se probó con 22)
- PostgreSQL accesible
- Variables de entorno (ver `.env.example`)

```bash
npm install
cp .env.example .env.local   # en Windows: copy .env.example .env.local
# completar credenciales en .env.local
npm run dev                  # http://localhost:3000
```

`.env.local` no se versiona. `.env.example` es la plantilla y **no debe
contener secretos**.

---

## 2. Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor con nodemon |
| `npm start` | Servidor sin watcher |
| `npm test` | Tests de reglas críticas (node:test) |
| `npm run db:check` | Verifica el esquema |
| `npm run db:migrate` | Aplica la migración de dropshipping (pedidos) |
| `npm run db:verify-migration` | Prueba destructiva de la migración de pedidos |
| `npm run db:migrate:catalog` | Aplica el esquema de catálogo (`--down` revierte) |
| `npm run db:verify-catalog` | Verifica el esquema de catálogo |
| `npm run db:verify-home` | Verifica la curaduría de la portada (idempotente) |
| `npm run db:seed-home` | Siembra los favoritos de la portada (`--dry-run`, `--section`, `--limit`) |
| `npm run db:backfill-slugs` | Rellena el `slug` público de productos que quedaron sin él (`--simular` o `--dry-run` con node directo) |
| `npm run db:deactivate-dormant-suppliers` | Apaga suppliers dormidos (MasterShop, Venndelo); `--apply`, `--clear-credentials` |
| `npm run db:activate-suppliers` | Reactiva suppliers apagados (`--activate --apply` sobre el script anterior) |
| `npm run venndelo:check` | Prueba la conexión real con Venndelo |
| `npm run venndelo:cities` | Regenera el catálogo DANE de municipios de Venndelo |
| `npm run mastershop:sync` | Importa el catálogo de MasterShop (productos + variantes) |
| `npm run mastershop:report` | Reporta huecos de mapeo de variantes (solo lectura) |
| `npm run mastershop:webhooks` | Registra/reactiva los webhooks de estado/tracking (`--url=`) |
| `npm run reconcile:mastershop` | Concilia pagos Wompi vs pedidos en MasterShop (`--remote`, `--json`) |
| `npm run db:create` | Crea la base local |
| `npm run db:migrate:indexes` | Aplica los índices del panel (ADM-10); idempotente |
| `npm run db:migrate:guest-claims` | Aplica el esquema de afiliación de pedidos invitados (OTP, `claimedAt`, `claimMethod`, `phoneNormalized`); idempotente |

Las migraciones son **idempotentes** (`DataBase/ensureCatalogSchema.js` y
`DataBase/ensureDropshippingSchema.js`) y corren solas al arrancar. No usan
`sequelize-cli`. `npm run db:migrate:catalog -- --down` revierte el catálogo
(destructivo; solo desarrollo).

---

## 3. Arquitectura

```
Back/
  index.js              app de Express (entry point de Vercel) + bootstrap de la base
  config.js             lectura/validación de variables de entorno
  DataBase/
    models/             modelos Sequelize + enums canónicos
    ensureCatalogSchema.js        # productos, categorías, proveedores
    ensureDropshippingSchema.js   # pedidos, estados, contabilidad
  integrations/         código específico de cada proveedor (sin Express)
    suppliers/
      index.js          registro de proveedores de catálogo
      credentials.js    cifrado AES-256-GCM de credenciales
      venndelo/
        venndelo.auth.js       OAuth 2.0 (refresh + rotación + single-flight)
        venndelo.client.js     cliente HTTP (Bearer, 401-retry)
        venndelo.catalog.js    GET /products (paginación por cursor)
        venndelo.assets.js     imágenes (lectura; escritura bloqueada)
        venndelo.normalize.js  normalización pura y testeable
  Services/
    statusMachine.js    reglas puras de estados (sin DB)
    orderService.js     transiciones + auditoría + historial
    orders.js           alta/baja/tracking de pedidos
    payments.js         ciclo del intento de pago
    accounting.js       contabilidad por rango
    profile.js          perfil completo + normalización de teléfono
    addresses.js        direcciones del comprador
    prices.js           resolución de precio del producto
    pricing.js          armado de líneas del pedido
    catalog/
      catalogImport.service.js   importación idempotente del catálogo
      catalogSync.service.js     sincronización + publicar/despublicar
      catalogRuns.service.js     corridas + lock anti-concurrencia
      catalogQuery.service.js    lectura pública/admin + edición
      categories.service.js      categorías internas
    suppliers/
      catalogSupplier.service.js  fachada genérica de proveedor de catálogo
      venndelo.service.js         instancia Venndelo
      mastershop.service.js       instancia MasterShop
    providers/          adaptador Dropi (pedidos)
    syncService.js      sincronización IN/OUT de pedidos
    webhookEvents.js    idempotencia de webhooks
    wompi.js / venndeloChatbotWebhook.js
    cron.js             corrida periódica
  Controllers/          capa HTTP delgada (incluye suppliers/)
  Rutas/                routers de Express (incluye suppliers/)
  Middlewares/          auth, perfiles, rate limits
  docs/                 ESTADOS.md, PROVEEDORES.md, CUMPLIMIENTO.md
  test/                 pruebas
```

---

## 4. Dos ciclos de estado

| Campo | Responde |
|---|---|
| `Order.fulfillmentStatus` | ¿Dónde va el pedido físicamente? |
| `Order.paymentState` | ¿Dónde va el dinero? |

```
pending_payment → paid → packing → shipped → delivered
unpaid → pending_collection → collected → settled
```

Reglas clave (detalle en [`docs/ESTADOS.md`](docs/ESTADOS.md)):

- Transición inválida → **422**.
- `shipped` sin guía → **422**.
- COD: `shipped` → `pending_collection`; `delivered` → `collected`.
- Pago online confirmado → `paid` + `settled`.
- El auto-sync **no pisa** un cambio manual (`manualOverride`).
- Todo cambio queda en `audit_logs` y `order_status_history`.

---

## 5. Endpoints principales

### Públicos

| Método | Ruta | Notas |
|---|---|---|
| GET | `/api/products?q=&category=&featured=&new=1&sort=best_sellers&limit=&offset=` | Catálogo publicado (solo activos) |
| GET | `/api/products/:slug` | Detalle (slug, sku o id) |
| GET | `/api/recommendations?ids=<uuid,uuid>&limit=4` | Recomendaciones del carrito por proveedor mayorista (público). Devuelve `{ products, cartWholesaleSupplierCount }` sin exponer el mayorista |
| GET | `/api/home` | Portada: selección, novedades, favoritos y categorías |
| GET | `/api/categories` | Categorías activas |
| GET | `/api/catalog/version` | `{ updatedAt }` de la última mutación del catálogo (auto-refresco de la tienda; `Cache-Control: no-store`) |
| GET | `/api/orders/:id/tracking?phone=&email=` | Tracking sin sesión |
| POST | `/api/newsletter` | Alta al boletín con consentimiento explícito; guarda la solicitud en `pending` y envía el enlace de confirmación (doble opt-in) |
| GET | `/api/newsletter/confirm?token=` | Confirma la suscripción (token firmado, 7 días) |
| GET | `/api/newsletter/unsubscribe?token=` | Baja idempotente (token sin expiración) |
| POST | `/api/contacto` | Formulario de contacto; guarda el mensaje y envía correos por Gmail |
| POST | `/api/webhooks/wompi` | Firma de Wompi |
| POST | `/api/webhooks/venndelo` | Firma HMAC de Venndelo |
| POST | `/api/webhooks/mastershop` | Estado/tracking (sin firma: se reconsulta la API) |
| POST | `/api/webhooks/:provider` | Alias |
| POST | `/api/payments/webhook` | Compatibilidad con Wompi |

### Comprador (sesión) y checkout invitado

| Método | Ruta | Autorización |
|---|---|---|
| GET/PUT | `/api/users/me` | Sesión |
| GET/POST | `/api/users/me/addresses` | Sesión |
| PUT/DELETE | `/api/users/me/addresses/:id` | Sesión |
| PUT | `/api/users/me/addresses/:id/default` | Sesión |
| POST | `/api/orders` | Sesión opcional |
| GET | `/api/orders` · `/api/orders/mine` | Sesión |
| GET | `/api/orders/:id` | Dueño o invitado con cookie del pedido |
| POST | `/api/orders/:id/cancel` | Sesión (dueño) |
| POST | `/api/orders/:id/payment` | Dueño o invitado con cookie del pedido |
| POST | `/api/orders/:id/payment/verify` | Dueño o invitado con cookie del pedido |
| POST | `/api/payments/intent` | Dueño o invitado con cookie del pedido |
| GET | `/api/orders/claims/channels` | Público (`{ email, phone }` disponibles) |
| GET | `/api/orders/claimable` | Sesión (pedidos que coinciden con correo verificado por Google/Facebook) |
| POST | `/api/orders/claims/start` | Sesión (`{ orderId?, contact?, channel }`, respuesta genérica) |
| POST | `/api/orders/claims/verify` | Sesión (`{ challengeId, code }`, devuelve pedidos coincidentes) |
| POST | `/api/orders/claims/attach` | Sesión (`{ orderIds[], challengeId? }`, afiliación explícita e idempotente) |

`POST /api/orders` acepta invitados: sin sesión crea el pedido con
`userId = null` y snapshot del comprador (`recipientName`, `email`, `phone`,
`address`, `city`, `department`, `reference`), y emite la cookie HttpOnly
`upbuy_guest` (`__Host-upbuy_guest` en producción), firmada y limitada a los
pedidos creados en ese navegador. Esa cookie no es una sesión: no lista pedidos,
no cancela ni accede a `/api/users/*`.

Con sesión, el perfil completa los datos faltantes antes de validar; ya no se
exige perfil completo para comprar. El detalle y el pago aceptan al dueño o al
invitado con la cookie de su pedido; sin credencial responden `401` y con una
credencial que no corresponde al pedido responden `404`. Las mutaciones con
cookie de invitado exigen `X-Upbuy-CSRF: 1`, igual que la sesión.

**Afiliación posterior (Fases 3-5).** Los pedidos invitados se afilian tras
crear cuenta y verificar correo o teléfono (OTP de 6 dígitos hasheado en
`order_claim_otps`, 10 minutos, máx. 5 intentos) o con correo verificado por
Google/Facebook y confirmación explícita. Se escriben `orders.userId`,
`claimedAt`, `claimMethod` y auditoría en `audit_logs`; el snapshot no cambia.
El admin recibe `buyerType`, filtro `buyerType`, búsqueda por UUID/teléfono y
`claims[]`; `stats` incluye `guestMetrics`. Los pedidos Wompi impagos expiran a
los `STOCK_RESERVATION_MINUTES` (30) y liberan stock; hay límites específicos
para invitados, contra entrega, OTP y afiliación. Variables OTP en
`.env.example` (`GOOGLE_MAIL_*`, `WHATSAPP_TEMPLATE_AUTH`).

Contrato completo del flujo y de la afiliación posterior:
[`docs/CHECKOUT_INVITADO.md`](../docs/CHECKOUT_INVITADO.md).

**Envío (política nacional plana).** El costo lo calcula siempre el backend en
`Services/shippingService.js` a partir del subtotal elegible; el cliente no
puede enviarlo ni alterarlo:

- `subtotal < 120.000 COP` → envío de **30.000 COP**.
- `subtotal >= 120.000 COP` → **envío gratis**.
- Recogida (`deliveryType: "pickup"`) → envío 0.

El `shippingCost` se guarda en `orders.shippingCost`, entra en `orders.total`
(base del cobro Wompi) y se declara a MasterShop en `additional_charge`. El
costo logístico del proveedor (`providerCost`) es independiente.

### Administración (sesión + admin)

| Método | Ruta |
|---|---|
| GET | `/api/admin/orders` |
| GET | `/api/admin/orders/recent?since=<ISO>` |
| GET | `/api/admin/orders/stats` |
| GET | `/api/admin/orders/ventas` |
| GET | `/api/admin/orders/accounting?from=&to=&provider=` |
| GET | `/api/admin/orders/providers` |
| GET | `/api/admin/orders/mastershop/attention?issue=&q=&limit=&offset=` |
| POST | `/api/admin/orders/mastershop/:id/retry` |
| GET | `/api/admin/orders/export.csv` |
| POST | `/api/admin/orders/manual` |
| POST | `/api/admin/orders/manual/preview` |
| POST | `/api/admin/orders/import?dryRun=1` |
| GET | `/api/admin/orders/:id` |
| GET | `/api/admin/orders/:id/sync-history` |
| PATCH | `/api/admin/orders/:id/status` |
| PATCH | `/api/admin/orders/:id/tracking` |
| POST | `/api/admin/orders/:id/sync` |
| POST | `/api/admin/orders/:id/push` |
| GET/POST | `/api/admin/orders/:id/payments` |
| PATCH | `/api/admin/orders/:id/payments/:paymentId` |
| GET/POST/PATCH | `/api/admin/products` · `/api/admin/products/:id` |
| GET/POST | `/api/admin/wholesale-suppliers` |
| POST | `/api/admin/products/:id/visibility` |
| POST | `/api/admin/products/bulk` |
| PUT | `/api/admin/products/:id/images` |
| POST | `/api/admin/products/:id/images/restore` |
| GET/POST/PUT/DELETE | `/api/admin/categories` · `/api/admin/categories/:id` |
| GET | `/api/admin/suppliers` |
| GET | `/api/admin/suppliers/overview` |
| GET | `/api/admin/suppliers/venndelo/status` |
| POST | `/api/admin/suppliers/venndelo/test-connection` |
| GET | `/api/admin/suppliers/venndelo/products` (+ `/:id`) |
| POST | `/api/admin/suppliers/venndelo/products/:id/publish` (+ `/unpublish`) |
| POST | `/api/admin/suppliers/venndelo/products/publish-bulk` |
| PATCH | `/api/admin/suppliers/venndelo/settings` |
| POST | `/api/admin/suppliers/venndelo/sync` |
| GET | `/api/admin/suppliers/venndelo/sync-history` |
| GET | `/api/admin/suppliers/mastershop/status` |
| POST | `/api/admin/suppliers/mastershop/test-connection` |
| GET | `/api/admin/suppliers/mastershop/products` (+ `/:id`) |
| POST | `/api/admin/suppliers/mastershop/products/:id/publish` (+ `/unpublish`) |
| POST | `/api/admin/suppliers/mastershop/products/publish-bulk` |
| PATCH | `/api/admin/suppliers/mastershop/settings` |
| POST | `/api/admin/suppliers/mastershop/sync` |
| GET | `/api/admin/suppliers/mastershop/sync-history` |
| GET | `/api/admin/admins/sessions` |
| POST | `/api/admin/admins/sessions/revoke-all` |
| DELETE | `/api/admin/admins/sessions/:id` |
| GET | `/api/admin/admins/security` |
| POST | `/api/admin/admins/security/backup-codes` |
| GET | `/api/admin/me` |
| GET | `/api/admin/dashboard/summary` |

#### Clientes / usuarios (ADM-9)

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/admin/users` | `{ users, total, limit, offset }` con filtros `q`, `segment` (`con_compras`/`sin_compras`), `consent` (`email`/`whatsapp`/`ninguno`), `registeredFrom`/`registeredTo`; resumen por fila (`ordersCount`, `totalSpent`) sin N+1 |
| GET | `/api/admin/users/export.csv` | CSV de clientes: contacto + consentimientos + resumen. JAMAS password, tokens ni hashes |
| GET | `/api/admin/users/:id` | Perfil, direcciones, resumen `{ ordersCount, totalSpent, lastOrderAt }`, consentimientos y estado |
| GET | `/api/admin/users/:id/orders` | Pedidos del cliente (paginados) |
| PATCH | `/api/admin/users/:id` | Edita `name`, `lastName`, `phone` (normalizado), `address`, `marketingOptIn`, `whatsappOptIn` y `disabled`. Exige `users.write`; cambiar `disabled` exige además **step-up** (`users.disable`) y revoca sesiones (tokenVersion+1). Ignora `role`, `admin`, `password` y `email` |

Reglas: editar el perfil recalcula `profileComplete` con la misma regla de
`Services/profile.js` (no rompe la sesión del cliente); todo cambio queda en
`audit_logs`; los listados nunca exponen campos sensibles.

#### Difusión por email con Gmail (ADM-7)

Consentimiento, campañas y envío por lotes. La lógica vive en
`Services/campaigns/*` y `Services/consent.js`; el esquema lo aplica
`ensureCampaignSchema` (idempotente) y las columnas de consentimiento
(`marketingOptIn`, `marketingOptInAt`, `unsubscribedAt`, `emailBouncedAt`)
viven en `usuarios`. Sin `GMAIL_TOKEN_ENCRYPTION_KEY` (base64 de 32 bytes) el
token OAuth **no se guarda** (nunca en claro) y el panel muestra «Gmail no
configurado»; el refresh token solo viaja de la base a la API de Gmail y jamás
sale en respuestas ni en logs.

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/campaigns/status` | `{ configured, connected, from, dailyLimit, sentToday, redirectPath }` — nunca tokens |
| GET | `/api/admin/campaigns/oauth/start` | URL de Google con `state` JWT (`purpose: gmail_oauth`, 10 min); el `state` también va en cookie httpOnly `upbuy.gmail_oauth` |
| GET | `/api/admin/campaigns/oauth/callback` | Valida `state` (JWT + cookie), exige sesión admin, guarda el refresh token cifrado |
| POST | `/api/admin/campaigns/audience` | `{ segment }` → conteo + muestra (10) del segmento |
| POST | `/api/admin/campaigns/test-send` | Envía `{ subject, body }` al correo del propio admin (obligatorio en la UI antes del envío real) |
| POST | `/api/admin/campaigns` | Crea la campaña con `{ subject, body, segment }`; calcula destinatarios. Exige `campaigns.send` + **step-up** |
| POST | `/api/admin/campaigns/:id/send` | Envía UN lote de 25; responde `{ sent, failed, remaining, errors, dailyLimitReached, done }`. Reintentable sin duplicar |
| GET | `/api/admin/campaigns` · `/api/admin/campaigns/:id` | Historial y detalle por destinatario |
| GET | `/api/admin/newsletter/subscribers` | Listado paginado de suscriptores (`status`, `q`, `limit`, `offset`) + conteos por estado |
| GET | `/api/admin/newsletter/subscribers/export.csv` | Exportación CSV con los mismos filtros |
| GET | `/api/public/campaigns/unsubscribe?token=` | Baja sin sesión (token JWT firmado por usuario); responde una página HTML simple de confirmación |
| GET | `/api/admin/whatsapp/status` | `{ configured, apiVersion, templateMarketing, templateLang, dailyLimit, sentToday }` — nunca tokens |
| POST | `/api/admin/whatsapp/test` | Prueba de plantilla SOLO al teléfono del propio admin (exige teléfono válido en su cuenta) |
| POST | `/api/admin/campaigns` con `channel: "whatsapp"` | Crea la campaña de WhatsApp (`{ channel, body, segment }`); destinatarios con teléfono E.164 válido. Exige `campaigns.send` + **step-up** |
| POST | `/api/admin/campaigns/whatsapp/audience` | `{ segment }` → conteo de elegibles + `invalidCount` (teléfonos no normalizables, excluidos) |
| POST | `/api/admin/campaigns/:id/send-whatsapp` | Envía UN lote de 20 por WhatsApp Cloud API con la plantilla marketing (`{{1}}` = mensaje renderizado). Reintentable sin duplicar |
| GET | `/api/admin/campaigns/:id/whatsapp/manual` | Filas del modo manual: mensaje renderizado + enlace `wa.me` |
| POST | `/api/admin/campaigns/:id/whatsapp/manual-sent` | Marca un envío manual hecho (`{ recipientId }`). Idempotente |
| GET | `/api/admin/campaigns/:id/whatsapp/export.csv` | CSV del modo manual (nombre, teléfono, mensaje, estado) |

Reglas de envío:

- **Consentimiento**: usuarios con `marketingOptIn = true` y
  `unsubscribedAt = null` (se excluyen admins/staff, correos rebotados y
  cuentas desactivadas) **y** suscriptores del boletín con `status = active`.
  El consentimiento se revalida por destinatario en cada lote: una baja surte
  efecto aunque la campaña ya exista.
- **Segmentos**: `todos` (usuarios + boletín), `compradores` (solo usuarios con
  pedidos), `sin_compras` (usuarios sin pedidos + boletín) y `newsletter`
  (solo suscriptores confirmados). La audiencia se deduplica por correo: si el
  mismo buzón está en usuario y boletín, gana el usuario.
- **Idempotencia**: `campaign_recipients` es único por `(campaignId, userId)` y
  por `(campaignId, subscriberId)`; el lote reclama filas `pending` con
  `FOR UPDATE SKIP LOCKED` y las filas `claimed` de hace más de 10 minutos
  vuelven a `pending` (crash recovery).
- **Lotes**: máx. 25 por petición; el cron `/api/cron/campaigns` (Bearer
  `CRON_SECRET`) continúa las campañas con pendientes. El techo diario global
  es `CAMPAIGN_DAILY_LIMIT` (400 por defecto, por debajo de la cuota de Gmail).
- **Plantillas**: variables `{{nombre}}`, `{{ultimoPedido}}` y `{{ciudad}}`,
  renderizadas en el servidor y SIEMPRE escapadas. El correo va
  `multipart/alternative` (texto plano + HTML simple con enlace de baja).
- **Baja**: el token de baja de usuarios no expira y apaga `marketingOptIn` +
  fija `unsubscribedAt`. Los suscriptores del boletín usan su propio token y
  su propia página de baja (`/api/newsletter/unsubscribe`). Ambas son
  idempotentes y se sincronizan por correo: la baja de un canal apaga el otro
  registro del mismo buzón.
- **WhatsApp (ADM-8)**: consentimiento INDEPENDIENTE por canal
  (`whatsappOptIn`, `whatsappUnsubscribedAt`); el opt-in de email no se
  hereda. Difusión SOLO con plantilla aprobada por Meta
  (`WHATSAPP_TEMPLATE_MARKETING`, con un parámetro de cuerpo `{{1}}` = texto
  renderizado); `sendText` queda reservado a la ventana de 24 h
  (operacional). Teléfonos en E.164 Colombia (`+57...`); los inválidos se
  excluyen y se reportan. Sin credenciales, el panel ofrece modo manual
  (enlaces `wa.me` uno a uno + CSV) y NO simula envíos. Librerías no
  oficiales (whatsapp-web.js, Baileys) prohibidas. El cron de campañas
  prioriza el lote de WhatsApp (20) cuando el canal está configurado y tiene
  pendientes.

Esquema y migración: `npm run db:migrate:campaigns` (también corre al arrancar
la API junto a los demás `ensure*`).

#### Boletín de la portada (newsletter)

Los suscriptores viven en `newsletter_subscribers` (`ensureNewsletterSchema`,
`npm run db:migrate:newsletter`) y son independientes de `usuarios`: cualquier
persona puede suscribirse sin crear cuenta. El alta es **doble opt-in**:

1. `POST /api/newsletter` valida correo + consentimiento y crea la fila
   `pending` con fecha, IP, user-agent y origen.
2. Se envía un enlace firmado (`purpose: newsletter_confirm`, 7 días) a
   `GET /api/newsletter/confirm`; solo ahí pasa a `active`.
3. Cada correo incluye una baja (`purpose: newsletter_unsub`, sin expiración)
   que deja la fila en `unsubscribed`. Es idempotente.

El envío usa el correo transaccional de `GOOGLE_MAIL_REFRESH_TOKEN` (el mismo
del formulario de contacto); no requiere `GMAIL_TOKEN_ENCRYPTION_KEY` ni el
OAuth por administrador. Sin esas credenciales el endpoint responde 503 y no
simula la suscripción. Las campañas de difusión todavía no incluyen este
segmento: esa integración es la siguiente fase.

#### Perfil y resumen del panel (ADM-1)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/me` | `{ id, email, username, name, lastName, phone, image, role, permissions, mfaEnabled, session: { expiresAt, mfaAt } }`, sin campos sensibles |
| GET | `/api/admin/dashboard/summary?periodo=mes` | `stats` + `sales` + `accounting` del mes + `recentOrders` (5) + `providers` en una sola llamada |

`/api/admin/me` exige sesión administrativa; el resumen exige además
`orders.read`. El rol y los permisos se leen de la base en cada petición
(`requireAdminSession`) y nunca del JWT.

#### Seguridad personal del administrador (ADM-S2 / ADM-S3)

`GET /api/admin/admins/security` devuelve `mfa` (`enabled`, `enrolledAt`),
`backupCodes` (`total`, `remaining`), `sessions` (`active`,
`currentSessionId`) y `policy` (`idleMinutes`, `maxHours`, `stepUpMinutes`).
No incluye el secreto TOTP ni los hashes de los códigos. Lo puede consultar
cualquier administrador autenticado: es su propia cuenta.

`POST /api/admin/admins/security/backup-codes` genera un juego nuevo de 10
códigos y **invalida los anteriores** en una transacción. Exige step-up
reciente (`security.backup_codes`, sin permiso de gobierno) y MFA activo
(`409 MFA_NOT_ENABLED` en caso contrario). Los códigos en claro se devuelven
una sola vez; el evento queda en `auth_events`.

`GET/POST/DELETE /api/admin/admins/sessions*` listan y revocan las sesiones
del propio administrador. Revocar la sesión actual (o todas) limpia la cookie
y obliga a iniciar sesión de nuevo.

#### Detalle de pedido y sincronización (ADM-2)

`GET /api/admin/orders/:id` agrega a la respuesta del pedido:

- `providerSync`: `provider`, `providerOrderId`, `outOfSync`, `manualOverride`,
  `lastSyncAt`, `lastSyncOk`, `lastSyncDirection`, `lastSyncError` y el estado
  **mapeado** (`fulfillmentStatus`/`paymentState` + etiquetas). El valor crudo
  `providerStatus` nunca sale al cliente.
- `lastSyncAt` / `lastSyncOk` en la raíz, tomados del último `SyncLog`.
- `fulfillment`: canal y estado de cumplimiento (`order_fulfillments`), con
  `mode`, `status`, etiquetas, `reviewReason`/`reviewLabel`, `needsReview`,
  guía, intentos y marcas de tiempo. Es la red de seguridad de la fase 1: un
  pedido pagado siempre tiene una fila manual o en `needs_review`. La lista
  (`GET /api/admin/orders`) devuelve el mismo bloque resumido.
- `allowedTransitions`: transiciones válidas desde `fulfillmentStatus`, con
  `requiresTracking` (`shipped`) y `requiresStepUp` (`cancelled`). El front no
  duplica la máquina de estados.

`GET /api/admin/orders/:id/sync-history` devuelve `{ logs }` (máx. 20, del más
reciente al más antiguo) con `direction`, `attempt`, `ok`, `error` y
`createdAt`; no incluye los payloads crudos del proveedor. Exige `orders.read`.

#### Ventas manuales e importación CSV (ADM-3)

`POST /api/admin/orders/manual` registra una venta externa. El cuerpo lleva
`items`, `shipping`, `channel`, `paymentMethod`/`paymentStatus` y notas; el
**total siempre lo calcula el servidor** desde el catálogo. Exige
`orders.write`.

`POST /api/admin/orders/manual/preview` calcula ese total **sin escribir nada**
para que el panel lo muestre mientras se arma el pedido. Mismo cuerpo que la
creación.

`POST /api/admin/orders/import?dryRun=1` recibe `text/csv` (máx. 2 MB y 2.000
filas) y:

- Con `dryRun=1` devuelve `{ summary, errors, warnings, rows }` sin escribir.
- Sin `dryRun`, importa en transacción y devuelve `{ summary, created,
  duplicates, errors }`; una fila inválida no bloquea a las válidas.
- La columna `ref_externa` se guarda en `orders.externalRef` y el par
  `(channel, externalRef)` es único: reimportar el mismo archivo no duplica.
- Los pedidos importados usan `channel = otro`; nunca pisan pedidos web.
- Si el producto no está en el catálogo, `total` es obligatorio; si está, el
  precio se recalcula y las diferencias se reportan como avisos.

Esquema: `externalRef` y su índice único viven en `ensureDropshippingSchema`
(idempotente); no se usa `sequelize.sync()` en producción. Exige `orders.write`
y el rate limit de importación.

#### Proveedores y control operativo (ADM-4)

**Venndelo Pro** (doble N) cubre el catálogo y los pedidos administrativos;
**Dropi** es el proveedor de pedidos del ciclo logístico.

`GET /api/admin/suppliers/overview` devuelve, en una sola llamada:

- `catalogProviders[]`: `id`, `slug`, `name`, `label`, `isActive`, `configured`,
  `supplierProducts`, `publishedProducts`, `lastActivityAt` y `lastRun`
  (última corrida de `catalog_sync_runs`).
- `orderProviders[]`: `name`, `label`, `configured`, `mode` (`api` | `manual`),
  `totalOrders`, `outOfSyncOrders`, `lastActivityAt`, `lastSyncOk`,
  `lastSyncError`.
- `outOfSync`: suma de pedidos desincronizados de todos los proveedores.
- `health`: `{ days, endDate, services[] }` con 14 días de actividad por
  proveedor (`incidents`, `missing`, `totalEvents`, `failures`). Los días con
  fallos parciales son `degraded`; sin ningún intento exitoso, `down`.

Exige `providers.manage` y solo lee: no toca credenciales ni estados de pedido.
`configured` sale de `integrations/suppliers` (catálogo) y de
`Services/providers` (pedidos); un proveedor sin credenciales queda en `manual`
y el panel lo muestra como tal, sin ocultarlo.

`GET /api/admin/orders` acepta además `outOfSync=1` para listar solo pedidos con
`providerOutOfSync = true` (el enlace del contador). El resto de filtros
(`status`, `paymentStatus`, `channel`, `paymentMethodCode`, `provider`, `q`,
`from`, `to`) se comparten con la exportación.

`GET /api/admin/orders/export.csv` usa **los mismos filtros** y exporta hasta
5000 filas (`X-Upbuy-Rows` indica cuántas). Columnas: pedido, fecha, canal,
cliente, contacto, dirección, productos, total, método y estado de pago,
estado de cumplimiento, transportadora, guía, `providerOrderId`, referencia
externa y notas. Los estados van **traducidos** y nunca incluye
`providerStatus`. Exige `orders.read`; la ruta se registra antes de `/:id`.

#### Catálogo UPBUY: visibilidad y curaduría

Importar, publicar y ser visible son tres pasos distintos. Publicar crea la fila
en `products`; nace en `draft` salvo que el proveedor tenga
`publishPolicy = auto_visible`. Un producto es visible con
`status = active AND active = true`; el stock 0 se muestra como agotado y no
oculta el producto.

Cada corrida de sincronización hace, en este orden: **importar** el catálogo del
proveedor, **sincronizar** los productos ya publicados y **auto-publicar** los
nuevos según `suppliers.publishPolicy`:

| Política | Efecto en productos nuevos |
| --- | --- |
| `manual` | No publica nada: el administrador decide desde la bandeja |
| `auto_draft` | Publica en borrador para revisar la ficha |
| `auto_visible` | Publica y activa si el proveedor lo tiene disponible |

La política y la categoría por defecto se editan en el panel del proveedor
(`/admin/proveedores/<slug>`, pestaña Catálogo) con
`PATCH /api/admin/suppliers/:slug/settings`. El cambio se aplica a los productos
nuevos desde la **próxima sincronización**; no publica lo que ya está pendiente
en la bandeja.

La auto-publicación solo mira productos **sin fila en `products`**: nunca
resucita archivados, no pisa `manualOverrides` y omite los que no tienen
disponibilidad (se publican cuando el proveedor los repone).

El resumen de la corrida incluye `publishPolicy`, `publishedCreated`,
`publishedUpdated`, `hidden` y `skipped`; los mismos contadores se guardan en
`catalog_sync_runs` y se muestran en el historial del panel.

Dropi no tiene catálogo por API: sus productos se cargan **manualmente**. No hay
importador CSV mientras no exista un contrato; la integración de pedidos no
cambia.

`GET /api/admin/products` acepta `q`, `status`, `provider`, `visibility`
(`visible`/`hidden`), `hasCategory` (`true`/`false`), `published` (`1`/`0`) y
`stock` (`in`/`out`).

| Método | Ruta | Descripción |
| --- | --- | --- |
| POST | `/api/admin/products` | Alta manual de un producto (`catalog.write`). `name` y `price` son obligatorios; `sku` es opcional (se genera si falta), más `slug`, `description`, `cost`, `compareAtPrice`, `currency`, `stock`, `active`, `status`, `provider`, `providerSku`, `sizes`, `colors`, `destacadas`, `combo`, `images`, `categoryIds`, `supplierId`, `wholesaleSupplierId`. El `markup` se deriva de `cost` y `price`. Responde 201 con la ficha admin. |
| GET | `/api/admin/wholesale-suppliers` | Proveedores mayoristas (`catalog.write`) para el alta y la edición del catálogo. Responde `{ suppliers: [{ id, name, slug, isActive }] }`. |
| POST | `/api/admin/wholesale-suppliers` | `{ name }`. Crea un proveedor mayorista (slug único derivado del nombre). 409 si el nombre ya existe. |
| GET | `/api/admin/products/suppliers` | Proveedores de catálogo activos (`catalog.write`) para el selector del alta manual. Responde `{ suppliers: [{ id, slug, name }] }`. |
| GET | `/api/admin/products/supplier-products` | Buscador de artículos originales sin publicar (`catalog.write`); misma forma que la bandeja global, con `q`, `provider`, `page`, `limit`. |
| POST | `/api/admin/products/:id/restore-sync` | `{ fields?: string[] }`. Quita overrides y devuelve esos campos al control del proveedor. Sin `fields`, restaura todos. |
| POST | `/api/admin/products/:id/visibility` | `{ visible: boolean }`. Ocultar exige step-up `catalog.unpublish` |
| POST | `/api/admin/products/bulk` | `{ ids, action, payload }`; acciones `make_visible`, `hide`, `archive`, `restore_draft`, `apply_markup`, `set_categories`, `feature` |
| GET | `/api/admin/products/unpublished` | Bandeja global: importados de **todos** los proveedores sin fila en `products`; filtros `q`, `availability`, `provider` (slug) |
| PUT | `/api/admin/products/:id/images` | `{ images: [{ url }] }`, máximo 8 URLs `https`; marca `manualOverrides.images` |
| POST | `/api/admin/products/:id/images/restore` | Quita el override y reconstruye desde `supplier_product_assets` |
| GET | `/api/admin/products/home-sections` | Curaduría de las tres secciones + ranking de ventas (`catalog.write`) |
| PUT | `/api/admin/products/home-sections/:section` | `{ productIds }`; reemplaza la sección (`seleccion`, `novedades`, `favoritos`) |
| POST | `/api/admin/suppliers/:slug/products/publish-bulk` | `{ productIds?, filters?, markup?, visibility? }`; idempotente, devuelve `{ requested, updated, skipped }` |
| PATCH | `/api/admin/suppliers/:slug/settings` | `{ publishPolicy?, defaultCategoryId? }` |

El alta manual (`POST /api/admin/products`) nace con `provider="manual"` salvo
que se envíe otro slug: se aceptan los conocidos (`venndelo`, `mastershop`,
`dropi`, ...) y también slugs nuevos simples (`a-z0-9`, `-`, `_`). El campo
`supplierId` asigna además el proveedor concreto de la tabla `suppliers` (se
valida que exista y esté activo); es opcional, pero sin él el producto no
sincroniza con ese proveedor. El `markup` se calcula siempre en el backend como
`round((price - cost) / cost * 100)` (0 si no hay costo) y cualquier valor
enviado se ignora. El `slug` debe ser único (409 si ya existe). Si el alta no
envía `sku`, se genera automáticamente: con proveedor asignado e `id` del
proveedor (`providerSku`) usa `PREFIX-ID` (`dropi` + `2165090` →
`DROP-2165090`); si falta cualquiera de los dos usa la secuencia
`UPBUY-001`, `UPBUY-002`... Un `sku` escrito a mano se respeta si está libre.
El par `(provider, providerSku)` identifica al producto externo y es único: si se
repite, el alta responde 409 en vez de duplicar el catálogo.
Si el alta no envía `slug`, el backend lo genera desde el nombre y el `sku`
(con sufijo numérico si colisiona): todo producto nace con URL de detalle
`/producto/<slug>`. Los productos antiguos que quedaron sin slug se corrigen con
`npm run db:backfill-slugs`.

La propiedad de cada campo está documentada en
`Services/catalog/productOwnership.service.js`: en un producto de proveedor,
nombre, costo, stock, tallas, imágenes y visibilidad son del proveedor salvo
override del admin; precio, estado editorial y categorías son decisión UPBUY.
`POST /api/admin/products/:id/restore-sync` permite devolver al proveedor los
campos personalizados.

`PATCH /api/admin/products/:id` ya no acepta `stock` cuando el producto viene de
un proveedor (422): solo la sincronización mueve el stock. El `slug` solo se
puede cambiar en borradores o con `confirmSlugChange: true` si el producto está
visible. La sincronización respeta `manualOverrides` de precio, nombre,
descripción, stock, imágenes y visibilidad; publicar de nuevo no resucita un
producto oculto o archivado. Si no se elige categoría, se usa
`suppliers.defaultCategoryId` o la categoría `Sin clasificar`.

La relación producto–categoría es N:M (`product_categories`): un producto puede
tener varias. `PATCH /api/admin/products/:id` acepta `categoryIds` y reemplaza
la selección; `POST /api/admin/categories` crea una categoría al vuelo. En una
base nueva se siembran `masculino`, `femenino`, `accesorios` y `calzado` (solo
si ninguna existe); el home las muestra desde `GET /api/categories`.

#### Portada curada (`GET /api/home`)

La portada tiene tres secciones de **máximo 4** productos publicados. El orden
curado vive en `product_home_sections` (`productId`, `section`, `position`,
`source`), con índice único `(productId, section)` y CHECK de sección/posición.
`source` distingue lo que fija el admin (`manual`) de lo que siembra el script
(`default`).

Prioridad de cada sección: **pines `manual` → filas `default` → relleno
automático**. Lo curado nunca se desplaza; el relleno solo ocupa huecos.

| Sección (`section`) | Clave pública | Relleno automático | Badge |
| --- | --- | --- | --- |
| `seleccion` | `featured` | `destacadas = true` y luego `createdAt DESC` | `null` |
| `novedades` | `newArrivals` | `COALESCE(publishedAt, createdAt)` en ventana de 30 días | `nuevo` |
| `favoritos` | `communityFavorites` | unidades vendidas en 90 días (pedidos no cancelados) | `bestseller` |

- `GET /api/home` devuelve `{ sections: { featured, newArrivals,
  communityFavorites }, categories }`; cada producto suma `badge` y
  `categoryLabel`. Un producto puede repetirse entre secciones.
- `PUT /api/admin/products/home-sections/:section` reemplaza la sección en una
  transacción: más de 4 ids, ids repetidos, producto inexistente o no publicado
  → **422**; sección inválida → **400**.
- `publishedAt` marca la **primera publicación real**: un borrador nace con
  `null` y se fija al hacerlo visible (panel, lote o proveedor). Nunca se pisa
  una fecha existente; así «Novedades» no depende de cuándo se importó.
- La semilla es idempotente y no toca lo manual:
  `npm run db:seed-home` (por defecto `favoritos`, 4). Acepta
  `--dry-run`, `--section=<seccion>` y `--limit=<1..4>`. Cuando la tienda tenga
  ventas, el ranking real complementa la semilla.
- `npm run db:verify-home` comprueba la tabla, los índices y los CHECK.
- `GET /api/products` acepta `new=1` (solo novedades) y
  `sort=best_sellers` (orden por unidades vendidas de los últimos 90 días).
- El JSON público incluye `colors: string[]`. El detalle
  (`GET /api/products/:slug`) añade además `variants: { id, size, color, stock,
  available, sku }[]`, con las combinaciones reales del proveedor. El listado
  no carga variantes para evitar N+1. Un producto sin variaciones devuelve
  `variants: []`.
- `POST /api/orders` acepta `color` por ítem. El backend resuelve la variante
  exacta por `{ size, color }` en `Services/catalog/variant.service.js`:
  - Si el producto tiene colores y falta `color` → **400**.
  - Si la combinación no existe → **400**; si hay más de una variante → **409**.
  - Si la variante está agotada o no alcanza la cantidad → **409**.
  - Al crear la línea persiste `shirtColor`, `variantId` (UUID de
    `supplier_product_variations`) y `providerSku` de la variante.
  - Los productos manuales sin variaciones conservan el comportamiento previo
    (solo talla).

#### Avisos de compra en vivo (ADM-5)

`GET /api/admin/orders/recent?since=<ISO>` alimenta el polling del panel y
exige `orders.read`. Devuelve `{ orders, count, serverTime }`:

- Solo `channel = "web"`: las ventas manuales o importadas por CSV nunca
  generan aviso.
- Con `since`, solo pedidos con `createdAt > since`, hasta 20 y en **orden
  ascendente**.
- Sin `since`, devuelve los últimos 20 pedidos web (línea base de la primera
  carga). Un `since` que no sea una fecha ISO válida responde `400`.
- `serverTime` se calcula antes de la consulta para que el siguiente `since`
  no se salte pedidos creados durante la petición. Un pedido repetido es
  inofensivo: el front deduplica por `id`.
- `Cache-Control: no-store` lo aplica el prefijo `/api/admin`; no se repite en
  la ruta. La serialización reutiliza la de la lista y elimina
  `providerStatus`, así que el estado crudo del proveedor nunca sale.

El aviso dentro de la aplicación sigue usando `notifyAdminsOfNewOrder`
(`Services/notifications.js`): es idempotente por administrador, enlaza a
`/admin/pedidos/:id` y no crea un segundo sistema de notificaciones.

#### Roles, permisos y sesiones (ADM-S1)

La fuente de verdad del rol es `usuarios.role` (`customer`, `support`,
`admin`, `superadmin`). La columna legacy `admin` se mantiene sincronizada.
Los permisos se derivan del rol en `Services/permissions.js`:

| Permiso | support | admin | superadmin |
|---|:---:|:---:|:---:|
| `orders.read`, `users.read` | ✅ | ✅ | ✅ |
| `orders.write`, `orders.refund`, `catalog.write`, `users.write` | — | ✅ | ✅ |
| `campaigns.read`, `campaigns.send`, `providers.manage` | — | ✅ | ✅ |
| `admins.manage`, `audit.read` | — | — | ✅ |

Cada petición a `/api/admin/*` pasa por `requireAdminSession`, que revalida
contra la base el rol, la cuenta activa, `tokenVersion` y la sesión (`sid`)
registrada en `admin_sessions`. Logout, cambio de rol y `revoke-all` revocan
la sesión de inmediato; el token no espera a expirar.

La sesión **no vence por tiempo para ningún rol** (usuario, support, admin o
superadmin): el JWT se emite sin `exp` y `requireAuth` valida en cada petición
que la cuenta siga activa y que `tokenVersion` coincida con la base. La cookie
es persistente y se renueva de forma deslizante; los navegadores limitan su
vida a ~400 días (`SESSION_COOKIE_MAX_AGE_DAYS=400`,
`SESSION_COOKIE_REFRESH_DAYS=30`). Las sesiones administrativas tampoco vencen
por inactividad ni duración máxima: solo se cierran por logout, revocación
explícita, cambio de rol o desactivación de la cuenta (`admin_sessions.expiresAt`
quedó nullable y ya no participa en la validación). El step-up reciente para
acciones destructivas se mantiene igual.

#### MFA obligatorio para administradores (ADM-S2)

Con `ADMIN_MFA_REQUIRED=true` (default en producción), todo rol del panel
(`support`, `admin`, `superadmin`) necesita TOTP. El login es en dos pasos:

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | Contraseña correcta → `202 { mfaRequired, challengeId }` (admin con MFA) o `403 { code: "ADMIN_MFA_SETUP_REQUIRED", enrollmentTicket }` |
| POST | `/api/auth/admin/mfa` | `{ challengeId, code }` → cookie de sesión |
| POST | `/api/auth/admin/mfa/setup` | `{ enrollmentTicket }` → `otpauthUrl`, `secret` y 10 códigos de respaldo (una sola vez) |
| POST | `/api/auth/admin/mfa/enroll` | `{ enrollmentTicket, code }` → activa MFA y emite cookie |

- El secreto TOTP se guarda cifrado con AES-256-GCM
  (`ADMIN_MFA_ENCRYPTION_KEY`, base64 de 32 bytes). La clave anterior se puede
  mantener en `ADMIN_MFA_ENCRYPTION_KEY_PREVIOUS` para rotar sin perder acceso.
- Los códigos de respaldo se guardan con bcrypt y son de un solo uso.
- El reto expira a los `ADMIN_MFA_CHALLENGE_MINUTES` (10) y se bloquea tras
  `ADMIN_MFA_MAX_ATTEMPTS` (5) intentos fallidos.
- `requireAdminSession` exige `mfaEnabled` y que la sesión tenga `mfaAt`.
  El login social (Google/Facebook) pasa por el mismo flujo: no hay atajo.
- Los eventos `mfa`, `mfa_setup`, `mfa_enroll` quedan en `auth_events`.

#### Step-up y gobierno de administradores (ADM-S3)

Las acciones destructivas exigen un segundo factor **reciente**
(`admin_sessions.mfaAt` dentro de `ADMIN_STEP_UP_MINUTES`, 10 por defecto):

| Acción | Permiso | Ruta protegida |
|---|---|---|
| Reembolso / anulación de pago | `orders.refund` | `PATCH /api/admin/orders/:id/payments/:paymentId` |
| Cancelación de pedido | `orders.write` | `PATCH /api/admin/orders/:id/status` cuando el destino es `cancelled` |
| Despublicar producto | `catalog.write` | `PATCH /api/admin/products/:id` con `active: false` o `status != "active"`; `POST /:id/visibility` con `visible: false`; `POST /bulk` con `hide` o `archive` |
| Cambiar rol o estado de un admin | `admins.manage` | `PATCH /api/admin/admins/:id` |
| Envío de campañas | `campaigns.send` | `POST /api/admin/campaigns` (creación y envío de lotes, email y WhatsApp) |
| Desactivar cuenta de cliente | `users.write` | `PATCH /api/admin/users/:id` **solo** cuando el payload cambia `disabled` (editar contacto no la exige) |

Si el segundo factor no es reciente, la API responde
`403 { code: "STEP_UP_REQUIRED", action, maxAgeMinutes }`. El panel pide el
código y lo valida con:

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/admin/step-up` | `{ code }` (TOTP o código de respaldo) refresca `mfaAt` de la sesión actual |

Gestión de administradores (solo `superadmin`, permiso `admins.manage`):

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/admins?q=&limit=&offset=` | Lista cuentas con rol del panel |
| PATCH | `/api/admin/admins/:id` | `{ role?, disabled? }`; revoca sesiones y audita el cambio |

- Nadie puede cambiar su propio rol ni desactivar su propia cuenta
  (`409 SELF_ADMIN_CHANGE`).
- No se puede degradar ni desactivar al último superadmin activo
  (`409 LAST_SUPERADMIN`).
- Todo cambio incrementa `tokenVersion`, cierra las sesiones del afectado y
  queda en `audit_logs` (`admin_role_changed`, `admin_disabled_changed`,
  `admin_updated`) y `auth_events` (`admin_updated`, `step_up`).

Bootstrap del primer superadmin (escribe en `audit_logs`):

```bash
cd Back
node scripts/grantAdmin.js --email=correo@dominio.com --role=superadmin --confirm
```

Migración manual del esquema (también corre al arrancar la API):

```bash
cd Back
npm run db:migrate:admin
```

#### Endurecimiento de sesión, IP y auditoría (ADM-S4)

- **Cookie `__Host-` persistente**: en producción la sesión viaja en
  `__Host-upbuy_session` (`Secure`, `Path=/`, sin `Domain`), que ningún
  subdominio puede sobrescribir. Fuera de producción se mantiene
  `access_token`. La cookie es persistente (sobrevive al cierre del navegador)
  y se renueva de forma deslizante. Durante la transición el backend lee
  **ambas** cookies y el logout limpia las dos; `Front/src/proxy.ts` también
  acepta las dos. El nombre se puede forzar con `SESSION_COOKIE_NAME`
  (coordinado con el front).
- **Rotación de sesión**: al validar el step-up se crea una sesión nueva,
  se revoca la anterior y se reemite el JWT/cookie
  (`rotateAdminSession`). Un código interceptado no reutiliza el `sid` viejo.
- **IP allowlist**: `ADMIN_IP_ALLOWLIST` (IPs exactas y CIDR IPv4/IPv6
  separadas por comas, vacío = sin restricción) protege `/api/admin`,
  `/api/auth/admin/*` y el login de un administrador. Si la IP no está
  permitida responde `403 { code: "ADMIN_IP_NOT_ALLOWED" }` antes de tocar la
  base. La IP se toma de `req.ip`, que respeta `TRUST_PROXY`.
- **Alertas por intentos fallidos**: `SECURITY_ALERTS_ENABLED` (default true)
  avisa a los admins cuando una cuenta o IP acumula
  `ADMIN_ALERT_FAILED_ATTEMPTS` (5) fallos en
  `ADMIN_ALERT_WINDOW_MINUTES` (15). Las notificaciones son idempotentes por
  ventana y nunca incluyen códigos, contraseñas ni tokens.
- **Revisión y retención de `auth_events`** (solo `superadmin`,
  `audit.read`):

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/audit/events?event=&result=&userId=&from=&to=&limit=&offset=` | Eventos de autenticación paginados (máx. 200) |
| POST | `/api/admin/audit/prune` | `{ olderThanDays? }` (mínimo 7); exige step-up `admins.manage` |

La limpieza manual por CLI es `npm run security:prune -- --days=90 [--confirm]`.
Sin `--confirm` solo cuenta lo que borraría. `AUTH_EVENTS_RETENTION_DAYS` (90)
define la retención; `0` la desactiva. **Solo borra `auth_events`**: los
`audit_logs` de negocio se conservan.

`PATCH .../status` acepta `pushToProvider: true`. Si el push falla, el cambio
local se mantiene y el pedido queda con `providerOutOfSync = true`.

### Cron

| Método | Ruta | Auth |
|---|---|---|
| GET | `/api/cron/sync-providers` | `Authorization: Bearer ${CRON_SECRET}` |
| GET | `/api/cron/sync-catalog` | `Authorization: Bearer ${CRON_SECRET}` |
| GET | `/api/cron/campaigns` | `Authorization: Bearer ${CRON_SECRET}` — envía UN lote de 25 de la campaña con pendientes más antigua |

---

## 6. Contabilidad

```
netProfit = subtotal + shippingCost - discountTotal
            - providerCost - gatewayFee - providerFee
```

`GET /api/admin/orders/accounting` separa:

- **Utilidad ganada** — pedidos entregados.
- **Efectivo recibido** — pagos liquidados / depositados.

Y desglosa COD en `unpaid`, `pending_collection`, `collected` y `settled`.

---

## 6.b Catálogo de proveedores (Venndelo Pro / MasterShop)

El catálogo de cada proveedor se importa a PostgreSQL y se publica en la tienda
por decisión del administrador. Detalle completo en
[`docs/PROVEEDORES.md`](docs/PROVEEDORES.md).

Proveedores de catálogo disponibles hoy:

- **Venndelo Pro** (`venndelo`) — OAuth 2.0 con rotación de refresh token.
- **MasterShop** (`mastershop`) — llave estática `ms-api-key`, sin OAuth.

### Modelos

| Tabla | Qué guarda |
|---|---|
| `suppliers` | El proveedor (Venndelo, MasterShop, Dropi…). |
| `supplier_credentials` | Credenciales cifradas (AES-256-GCM) y refresh token rotado. |
| `supplier_products` | Producto ORIGINAL del proveedor (idempotente por `supplierId + externalId`). |
| `supplier_product_variations` | Variación (talla): SKU, precio y **cantidad real**. |
| `supplier_product_assets` | Imágenes del proveedor (URL exacta, posición 1 = principal). |
| `products` | Producto PUBLICADO en Upbuy (precio de venta, stock en unidades, estado). |
| `product_images` | Imágenes del producto publicado (con cache en `products.images`). |
| `categories` + `product_categories` | Categorías internas (N:M). |
| `catalog_sync_runs` | Bitácora de cada sincronización. |

### OAuth 2.0

`POST /v1/admin/oauth/token` (form-urlencoded) con `grant_type=refresh_token`,
`refresh_token`, `client_id` y `client_secret`. La respuesta trae
`access_token`, `expires_in`, `expires_at` y —solo cuando hay rotación—
`refresh_token` + `refresh_token_expires_at`.

- `venndelo.auth.getAccessToken()` es la única puerta al token: cachea en
  memoria, renueva 60 s antes de expirar y usa **single-flight** (N llamadas
  concurrentes = 1 renovación).
- Si Venndelo rota el refresh token, se guarda cifrado en
  `supplier_credentials` (requiere `SUPPLIER_CREDENTIALS_ENCRYPTION_KEY`).
- Un 401 en una petición renueva el token y reintenta **una vez**.
- Nunca se escriben tokens completos en los logs.

### Importación y sincronización

- `POST /api/admin/suppliers/<slug>/sync` importa el catálogo original, aplica
  los cambios a los productos publicados y auto-publica los nuevos según la
  política del proveedor. Es idempotente: correrlo dos veces no duplica nada ni
  republica lo ya publicado.
- Paginación: **cursor** en Venndelo (`page_token` / `next_page_token`;
  `page_size` ≤ 500) e **índice de página** en MasterShop (`page` ≥ 1,
  `limit` ≤ 50, fin por `resultsCount.totalProducts`).
- Reglas: el **stock** sigue a las unidades reales del proveedor; el **precio de
  venta nunca se pisa**; si un producto deja de estar disponible se
  **oculta** (no se borra); un producto con pedidos jamás se elimina. El stock
  0 no oculta: se muestra agotado.
- La importación **no borra** productos que falten en una página parcial.
- **Proveedor mayorista**: MasterShop informa el vendedor real en
  `productOwner.publicName`. La importación lo guarda en el `rawData` del
  producto del proveedor y, al publicar o sincronizar, UpBuy crea o reutiliza
  la fila de `wholesale_suppliers` y la asigna a `products.wholesaleSupplierId`
  para agrupar la recomendación del carrito por origen físico. Si el admin fija
  el mayorista a mano, la sincronización no lo pisa (`manualOverrides`).
- Concurrencia: un advisory lock de Postgres impide dos corridas a la vez (409).
  Hay una clave de lock por proveedor.
- El cron `/api/cron/sync-catalog` sincroniza **todos** los proveedores
  activos (`suppliers.isActive = true`) y configurados; si uno falla, los
  demás continúan. Un proveedor apagado no se reimporta aunque sus
  credenciales sigan presentes (ver `docs/CUMPLIMIENTO.md`). Cada corrida
  importa, concilia lo publicado y auto-publica según la política del
  proveedor.

### Publicar

`POST .../products/:id/publish` crea/actualiza el producto en la tienda
(sugiere precio con `DEFAULT_MARKUP_PERCENT` si no se envía uno) y
`.../unpublish` lo archiva. Los assets de productos de proveedor **no se
modifican** (Venndelo lo prohíbe), solo se leen.

### Agregar otro proveedor

1. Crear `integrations/suppliers/<slug>/` con `auth`, `client` y `catalog`.
2. Registrarlo en `integrations/suppliers/index.js`.
3. Insertar su fila en `suppliers` (o sembrarla en `ensureCatalogSchema`).
4. Añadir sus variables al `.env.example`.
5. Crear la fachada y el controlador con las fábricas compartidas:

```js
// Services/suppliers/<slug>.service.js
module.exports = createCatalogSupplierService({ slug, providerName });
// Controllers/suppliers/<slug>.controller.js
module.exports = createCatalogSupplierController({ service, providerName });
```

Los servicios de `Services/catalog/` no cambian: si el proveedor necesita
SKU/slug/tallas propios, expone los hooks `normalizeProduct`, `productSizes`,
`buildProductSku` y `buildProductSlug` dentro de `catalog`.

---

## 6.c Creación de pedidos en MasterShop (pago Wompi aprobado)

Flujo automático: cuando un pago de Wompi queda **APPROVED**, se crea el pedido
en MasterShop sin intervención manual. Diseño completo, runbook de incidentes y
smoke test en
[`docs/integracion-mastershop-wompi.md`](docs/integracion-mastershop-wompi.md).

Resumen:

- El webhook `POST /api/webhooks/wompi` valida firma y ambiente, **reconsulta**
  la transacción con la llave privada (fuente de verdad) y, si el pago queda
  aprobado, deja una fila en `mastershop_order_outbox`. **No** crea el pedido en
  la petición (responde 200 rápido).
- El cron `/api/cron/sync-providers` (etapa `processMastershopOutbox`) toma las
  filas `pending`, resuelve `order_items → id_product/id_variant`, arma el
  payload con decimal exacto y llama `POST /api/orders`.
- Resultado en el pedido: `msIdOrder`, `msExternalOrderId`, `msSyncedAt`,
  `msStatus`, `msSyncState`. Cada llamada queda en `mastershop_order_attempts`
  (request/response redactados).
- Idempotencia: `webhook_events(provider,eventId)`,
  `mastershop_order_outbox.orderId` único y `orders.msIdOrder` único parcial. El
  500 «Código 409 - La orden ya existe» se trata como éxito y se recupera el
  `idOrder` real vía `externalOrderId`.
- Un fallo de mapeo de variante **no** crea pedidos a medias: el pedido queda en
  `needs_review` con motivo accionable.
- **Cancelación**: si el pedido se cancela en UpBuy y ya existe en MasterShop se
  empuja `PUT /api/orders/{idOrder}` `{"idStatus":9}`. Los fallos transitorios
  se reintentan desde el cron (`retryPendingMastershopCancellations`); el estado
  queda en `orders.msCancelState`. Un pedido cancelado antes de crearse en
  MasterShop nunca se envía.
- **Panel**: `GET /api/admin/orders/mastershop/attention` lista los pedidos en
  `needs_review`/`failed` y las cancelaciones pendientes;
  `POST /api/admin/orders/mastershop/:id/retry` reintenta la creación o la
  cancelación según el estado. La UI vive en
  `/admin/proveedores/mastershop/pedidos`.
- **Estado y tracking (webhooks 16/17/18)**: `POST /api/webhooks/mastershop`
  recibe el aviso, localiza el pedido y **reconsulta** `GET /api/orders` (no hay
  firma HMAC; el cuerpo no es fuente de verdad). Guarda `msStatus`, la guía
  (`trackingNumber`, `trackingUrl`, `trackingCarrier`) y aplica la transición
  canónica sin saltarse la máquina de estados. `manualOverride` manda.
  Las suscripciones se registran con `npm run mastershop:webhooks -- --url=...`
  (persiste el `idProductWebhook`, que MasterShop no vuelve a exponer). El cron
  reconcilia los pedidos abiertos por si un webhook se pierde.

---

## 6.d Creación de pedidos en Venndelo (pago Wompi aprobado)

Mismo patrón outbox que MasterShop, con columnas y cola propias:

- El webhook de Wompi resuelve el proveedor de **todos** los items del pedido
  (`Services/orders/providerRouting.service.js`). Si todos son de Venndelo, deja
  una fila en `venndelo_order_outbox`; si son de MasterShop, usa la cola de
  MasterShop. Un pedido **mixto**, con items manuales o de un proveedor sin
  integración de pedidos, **no se envía automáticamente** (nunca se crea un
  pedido parcial).
- El cron `/api/cron/sync-providers` añade la etapa `processVenndeloOutbox`.
- `Services/venndeloOrders.service.js`:
  - Resuelve cada `order_item` a su `variation_id` (el `externalId` de
    `supplier_product_variations`). No usa el SKU como identidad: el catálogo
    puede repetirlo entre variantes.
  - Resuelve **ciudad y departamento** contra el catálogo de municipios DANE
    empaquetado (`venndelo.cities.json`, 1.122 municipios) para obtener
    `city_code`/`subdivision_code` y el nombre canónico (`Medellín` →
    `Medellin`). Se regenera con `npm run venndelo:cities`; no hay llamadas de
    red al crear el pedido. Si la ciudad no existe o el servicio está suspendido
    → `needs_review`.
  - Arma `line_items` con `type: "STANDARD"`, `variation_id`, `unit_price`,
    dimensiones y peso (de `rawData`, o `0` si el proveedor no los reporta).
  - Usa `payment_method_code: "EXTERNAL_PAYMENT"` (UpBuy ya cobró con Wompi) y
    `external_order_id = "<orderNumber>-VD"`.
  - Resultado en el pedido: `vdIdOrder`, `vdExternalOrderId`, `vdSyncedAt`,
    `vdStatus`, `vdSyncState`, `vdSyncError`. Cada intento queda en
    `venndelo_order_attempts` (request/response redactados).
- Validado contra la API real: cotización y creación/cancelación de una orden
  de prueba (`PENDING` → `CANCELLED`). Venndelo acepta dimensiones/peso `0` y
  `variation_id`; rechaza teléfonos con patrones inválidos (secuencias). Un 500
  con `invalid values` se clasifica como rechazo accionable, **no** como error
  reintentable.
- Idempotencia: `venndelo_order_outbox.orderId` único, `external_order_id`,
  índice único parcial en `orders.vdIdOrder` y recuperación de duplicado por
  `external_order_id`.
- Rechazo de esquema o variante faltante → `needs_review`; 5xx/429/red →
  reintento con backoff; 401/403 o integración sin configurar → `failed`.
- Esquema: `ensureVenndeloOrderSchema()` (incluido en `db:bootstrap`).
- Panel admin (permiso `providers.manage`):
  - `GET /api/admin/suppliers/venndelo/orders/outbox` lista la cola.
  - `POST /api/admin/suppliers/venndelo/orders/outbox/:orderId/retry` la
    reactiva y procesa ese pedido de inmediato.
- Requiere `VENNDELO_CLIENT_ID`, `VENNDELO_CLIENT_SECRET` y
  `VENNDELO_REFRESH_TOKEN`; sin ellos la cola queda en `failed` y el resto de la
  tienda sigue funcionando.

---

## 7. Proveedores de pedidos

Contrato, variables y modo manual de Dropi: [`docs/PROVEEDORES.md`](docs/PROVEEDORES.md).

Resumen:

- **Dropi**: sin API pública confirmada. Modo **manual** por defecto: registra
  la exportación en `sync_logs` y genera CSV para el panel. Si algún día se
  habilita su API, `DROPI_API_URL` y `DROPI_TOKEN` activan el mismo adaptador.

Sin credenciales, el proveedor no se llama: el flujo manual sigue funcionando.

---

## 8. Despliegue (Vercel)

Vercel detecta este proyecto como una app **Express** sin configuración extra
(zero-config): `index.js` exporta la app y Vercel la empaqueta como una sola
Vercel Function. Por eso ya **no** se usan `builds` ni la carpeta `api/`.

`vercel.json` solo declara los crons diarios `0 12 * * *` (plan Hobby = 1
corrida/día):

- `/api/cron/sync-providers`
- `/api/cron/sync-catalog`
- `/api/cron/campaigns`

En el dashboard, el **Root Directory** del proyecto debe ser `Back`.

`index.js` exporta la app de Express. La base se inicializa una vez por
instancia en el primer request: `ensureBaseSchema` crea las tablas base si la
base esta vacia (p. ej. un Neon nuevo), y `ensureCatalogSchema` /
`ensureDropshippingSchema` aplican el resto (CHECKs, indices parciales,
secuencia, semillas). Todo es idempotente. Sin `sequelize.sync()` en
produccion.

Para preparar una base Neon a mano antes del primer deploy:
`node scripts/bootstrapSchema.js` (o `npm run db:bootstrap`) con
`DATABASE_URL` apuntando a la base. En producción `index.js` **no** llama a
`app.listen()`: Vercel usa el export.

Plan Pro: cambiar el schedule de `vercel.json` a `*/15 * * * *`. Vercel **no
lee variables de entorno para el schedule**; `CRON_SCHEDULE` solo documenta lo
desplegado.

### Índices del panel (ADM-10)

`ensurePanelIndexes()` (corre al arrancar, tras `ensureDropshippingSchema`;
manual: `npm run db:migrate:indexes`) crea con `CREATE INDEX IF NOT EXISTS`:

| Índice | Sirve para |
|---|---|
| `orders_provider_created_at_idx` | Filtro por proveedor en listados y ventas/accounting |
| `orders_user_created_at_idx` | Pedidos de un cliente (detalle ADM-9) |
| `usuarios_created_at_idx` | Listado de clientes (orden por defecto) |
| `campaign_recipients_status_sent_at_idx` | Techo diario y pendientes del cron |

Revision de N+1: los listados del panel usan subconsultas/agregados por fila
(`ordersCount`, `totalSpent` de clientes) en una sola consulta, y todos los
listados acotan `limit` (100 max en orders/usuarios, 200 en campanas,
paginacion en audit). Todo es idempotente y no hace nada cuando ya esta al dia.

---

## 9. Seguridad

- Tokens y contraseñas solo en `.env.local` / variables del proveedor.
- Webhooks idempotentes por `(provider, eventId)`.
- El monto de un pago **nunca** se toma del webhook ni del front: se relee de
  `Order`.
- El tracking público exige teléfono o correo del pedido.
- El cron exige `CRON_SECRET`; sin él responde 401.

---

## 10. Tests

```bash
npm test
```

Cubre las reglas críticas:

1. Transiciones válidas/inválidas (422) y mensajes al comprador.
2. Efectos COD (`shipped`/`delivered`).
3. Gating de perfil y cálculo de `netProfit`.
4. Idempotencia y firma de webhooks (Wompi y Venndelo).
5. Catálogo: normalización de Venndelo y MasterShop, curaduría del home.
6. Autenticación: MFA admin, step-up y sesiones revocables.
7. Campañas, WhatsApp y panel administrativo (pedidos, clientes, proveedores).
