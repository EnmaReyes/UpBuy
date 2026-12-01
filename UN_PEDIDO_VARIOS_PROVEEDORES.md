# Objetivo

Permitir que un pedido web con ítems de varios orígenes se cumpla por partes:
cada proveedor integrado (MasterShop, Venndelo) recibe SOLO sus ítems, y cada
proveedor manual asignado recibe SOLO los suyos por un canal de notificación.
Un fallo o un ítem no resoluble no debe bloquear a los demás.

# Restricciones

- No romper pedidos existentes ni el contrato de `orderNumber`.
- Mantener `upbuy` como fuente de verdad: los estados crudos de proveedor no
  se exponen; se mapean con `statusMachine.mapProviderToCanonical`.
- No reutilizar `orders.provider` (tiene CHECK histórico). No crear una tercera
  grafía de middleware.
- Todo en español, sin `console.log`, usando `Utils/logger.js`.
- Antes de cerrar: `cd Back && npm test` y `cd Front && npm run typecheck && npm run build`.

# Fase 0 - Auditoría y red de seguridad (sin cambio funcional)

1. Añadir tests de caracterización que reproduzcan el caso de 3 ítems
   (mastershop + manual con supplier + venndelo) y documenten el estado actual:
   hoy debe fallar con `pedido_mixto` y no encolar nada.
2. Test unitario de `resolveItemProviderSlug` que cubra:
   producto borrado con `productSnapshot.supplierId`, ítem externo/CSV sin
   proveedor, producto manual con `provider='manual'` y supplier asignado.
3. Inventariar todos los call-sites de enrutamiento y encolado:
   `wompi.js`, `payments.js`, `adminOrders.js`, `orders.js`,
   `mastershopOrders.service.js`, `venndeloOrders.service.js`, `cron.js`.
4. Congelar la decisión en un ADR corto en `Back/docs/` (nuevo
   `PEDIDOS_MULTIPROVEEDOR.md`) que reemplace el invariante "nunca parcial".

# Fase 1 - Modelo de datos y migración idempotente

1. Nueva tabla `order_fulfillments`:
   - `id` UUID PK
   - `orderId` UUID NOT NULL FK orders ON DELETE CASCADE
   - `supplierId` UUID NULL FK suppliers ON DELETE SET NULL
   - `provider` VARCHAR(30) NOT NULL -- mastershop | venndelo | manual
   - `status` VARCHAR(20) NOT NULL DEFAULT 'pending'
     (pending | queued | processing | sent | needs_review | failed | cancelled)
   - `externalOrderId` VARCHAR(120) NULL
   - `externalId` VARCHAR(120) NULL -- msIdOrder / vdIdOrder
   - `syncState` VARCHAR(30) NULL, `syncError` TEXT NULL
   - `attempts` INT NOT NULL DEFAULT 0, `lockedAt`, `nextAttemptAt`
   - `subtotal`, `shippingAllocated`, `discountAllocated`, `total` (INTEGER COP)
   - `createdAt`, `updatedAt`
   - Índice único `(orderId, provider, supplierId)` con NULLS NOT DISTINCT
     (o columna calculada `routingKey`) para idempotencia.
2. `order_items`: añadir `fulfillmentId` UUID NULL (FK lógica, sin constraint
   dura para no bloquear borrados) + índice. NO borrar `supplierProductId`.
3. `suppliers`: añadir `ordersIntegration` VARCHAR(30) NULL
   ('mastershop' | 'venndelo' | NULL = manual), `contactEmail`,
   `contactPhone`, `notifyChannel` ('email' | 'whatsapp' | 'none').
   Backfill: `venndelo`→venndelo, `mastershop`→mastershop, resto NULL.
4. Outbox: añadir `fulfillmentId` a `mastershop_order_outbox` y
   `venndelo_order_outbox`; sustituir el único `orderId` por
   `(orderId, fulfillmentId)` y backfill creando una fulfillment por pedido
   existente con outbox. Los pedidos viejos ya enviados quedan `sent`.
5. Implementar `ensureFulfillmentSchema.js` con su propia
   `pg_advisory_lock` (no reutilizar llaves existentes) y registrarlo en el
   bootstrap de producción junto a los demás `ensure*Schema`.
6. Script de backfill idempotente (`npm run db:backfill:fulfillments`):
   - Pedido con todos los ítems de un proveedor → 1 fulfillment.
   - Pedido mixto/manual ya pagado y sin outbox → 1 fulfillment por grupo +
     estado `needs_review` visible en el panel (no enviar automáticamente
     hacia atrás).
7. Verificación: `npm run db:verify:fulfillments` (solo lectura) que compruebe
   que la suma de `total` de las fulfillments = `orders.total` y que cada
   `order_item` tiene fulfillment o está marcado como huérfano.

# Fase 2 - Enrutamiento por ítem (sin envío todavía)

1. Reescribir `providerRouting.service.js`:
   - `resolveItemRoute(item)` → `{ kind: 'integrated' | 'manual' | 'unroutable',
provider, supplierId, supplierSlug, reason }`.
   - `resolveOrderFulfillments(order)` → `{ groups: [...], unroutable: [...] }`
     agrupando integrados por `provider` y manuales por `supplierId`.
   - Corregir el paso 2 para leer `productSnapshot.supplierId` y
     `productSnapshot.ordersIntegration`.
   - La decisión de integración sale de `Supplier.ordersIntegration`, NO del
     slug ni de `Product.provider`.
2. Eliminar el cortocircuito global: un ítem `unroutable` no invalida el resto.
   Se registra en la fulfillment con `status='needs_review'` y `syncError`
   con el motivo canónico (`item_sin_proveedor`, `proveedor_no_soportado`,
   `sin_items`).
3. Mantener una función de compatibilidad `resolveOrderProvider` que devuelva
   el proveedor solo si hay exactamente un grupo integrado y ningún manual,
   para no romper llamadas antiguas mientras se migran.
4. Tests: 3 grupos, 2 integrados + 1 manual, 1 manual sin contacto,
   ítem CSV sin proveedor, producto borrado con snapshot.

# Fase 3 - Outbox por sub-pedido y envío con subconjunto de ítems

1. `ensureOrderFulfillments({ orderId })`: crea/actualiza las fulfillments del
   pedido de forma idempotente (por `(orderId, provider, supplierId)`),
   asigna `order_items.fulfillmentId` y reparte dinero (ver Fase 4).
2. Un solo punto de entrada `enqueueOrderFulfillments({ orderId })` que:
   - crea/actualiza la fulfillment,
   - encola en el outbox del proveedor integrado (o en el outbox de
     notificación manual),
   - es idempotente y no duplica si ya está `sent`.
     Sustituye a `enqueueMastershopOrderIfNeeded` en TODOS los call-sites
     (`wompi.js`, `payments.js`, `adminOrders.js`, `orders.js`) y añade el
     equivalente para Venndelo que hoy no existe.
3. `mastershopOrders.service.js` y `venndeloOrders.service.js`:
   - Reciben `fulfillmentId`, cargan SOLO `OrderItem.where({ fulfillmentId })`.
   - Quitan la llamada a `resolveOrderProvider` sobre el pedido completo;
     validan que cada ítem pertenece a la fulfillment y al proveedor.
   - Escriben `externalOrderId`/`externalId` en la fulfillment, no solo en
     `orders.msIdOrder`/`vdIdOrder` (estas columnas quedan como espejo del
     primer sub-pedido por compatibilidad).
4. IDs externos únicos por sub-pedido:
   - MasterShop: `UPBUY-2026-000011-MS` (nuevo formato). Los pedidos viejos
     conservan su `msExternalOrderId` guardado; la conciliación compara contra
     ese valor, nunca reconstruye el string.
   - Venndelo: mantener `UPBUY-2026-000011-VD`.
   - Si en el futuro hay 2 fulfillments del mismo proveedor, sufijo `-MS-2`.
5. Reintentos y `needs_review` por fulfillment, no por pedido. Un fulfillment
   `needs_review` no debe impedir el envío de los otros.
6. El cron procesa outboxes por fulfillment (límite por fila, lock optimista
   igual que hoy).

# Fase 4 - Dinero, estado y cancelación parcial

1. Reparto determinista de totales al crear fulfillments:
   - `subtotal` = Σ(lineTotal) de sus ítems.
   - `discountAllocated` = descuento del pedido prorrateado por subtotal, con
     el residuo al grupo de mayor subtotal (suma exacta garantizada).
   - `shippingAllocated` = envío asignado a UNA fulfillment según política
     explícita (por defecto: la de mayor subtotal; documentarlo). Las demás 0.
   - Invariante testeado: Σ`total` de fulfillments === `orders.total`.
2. MasterShop: `additional_charge` = `shippingAllocated` de su fulfillment y
   `total` = Σ(price×qty) + cargo. Venndelo: mismo criterio con su esquema.
3. `orders.providerCost`/`providerFee`: pasar a suma de las fulfillments
   (recalcular al enviar/actualizar, sin perder ediciones manuales).
4. Estado padre como rollup:
   - `fulfillmentStatus` del pedido = el menor avance entre fulfillments
     activas (regla explícita y testeada).
   - `cancelled` solo si TODAS están canceladas.
   - `shipped` solo si todas las activas están `shipped`/`delivered`.
   - Nunca revertir un `manualOverride`.
5. Cancelación parcial:
   - `cancelFulfillment(fulfillmentId)` cancela en el proveedor si aplica,
     restaura stock SOLO de sus ítems y registra `order_status_history` +
     `audit_logs` con el `fulfillmentId`.
   - Refactor de `restoreOrderStock` para aceptar `itemIds`.
6. Webhooks entrantes de MasterShop/Venndelo: localizar la fulfillment por
   `externalId` (no por pedido) y actualizar su estado; recalcular el rollup
   del pedido.

# Fase 5 - Notificación al proveedor manual

1. Nueva tabla `supplier_notifications` (outbox manual) con
   `(fulfillmentId unique)`, `channel`, `status`, `attempts`, `lastError`,
   `payload`.
2. Servicio `manualSupplierNotifications.service.js`:
   - Arma el detalle SOLO con los ítems de esa fulfillment (título, talla,
     color, cantidad, dirección, teléfono, `orderNumber`, fulfillment id).
   - Envía por `contactEmail` (reutilizar el transporte de correo existente)
     y/o genera un enlace `wa.me` con el texto para `contactPhone` según
     `notifyChannel`.
   - Si el proveedor no tiene contacto: `status='needs_review'` + notificación
     a administradores (`notifyAdmins`) con enlace al pedido. NUNCA silencio.
   - Idempotente por `fulfillmentId`; reintentos con backoff.
3. Cron: procesar `supplier_notifications` junto a los outboxes.
4. Admin de proveedores: permitir editar `contactEmail`, `contactPhone`,
   `notifyChannel` y `ordersIntegration`; validar email/teléfono.
5. Al marcar una fulfillment manual como enviada desde el panel, registrar
   `sentAt`, `sentBy` y nota; auditoría.

# Fase 6 - Panel y API

1. `GET /api/admin/orders/:id` devuelve `fulfillments[]` con proveedor,
   supplier, estado, ítems, totales, `externalId`, último error y si es manual.
2. Acciones admin por fulfillment: reintentar, marcar enviado (manual),
   cancelar, reabrir, ver payload saneado.
3. `GET /api/admin/suppliers` expone los campos nuevos; `PUT` los actualiza con
   `requirePermission('providers.manage')`.
4. UI (solo español, a11y, touch ≥44px, sin emoji):
   - Bloque "Cumplimiento" en el detalle del pedido con una fila por
     fulfillment y su estado.
   - Badge de "requiere revisión" cuando hay ítems sin proveedor.
   - Nunca mostrar estados crudos del proveedor: usar `FULFILLMENT_LABELS`.
5. Documentar el contrato en `Back/README.md` y
   `Front/docs/BACKEND_INTEGRATION.md`.

# Fase 7 - Conciliación, docs y cierre

1. `npm run reconcile:mastershop` y el reporte de Venndelo deben recorrer
   fulfillments, no pedidos; detectar `sent` sin `externalId`,
   `externalId` sin remoto y remotos huérfanos.
2. Actualizar `Back/docs/PROVEEDORES.md`, `Back/docs/ESTADOS.md`,
   `Back/docs/integracion-mastershop-wompi.md` y el nuevo ADR
   `PEDIDOS_MULTIPROVEEDOR.md`.
3. Tests obligatorios:
   - 3 ítems → 2 envíos integrados + 1 manual, cada uno con sus ítems exactos.
   - Reentrega del webhook Wompi → sin duplicados.
   - Fallo de MasterShop no bloquea Venndelo ni el manual.
   - Ítem sin proveedor → solo esa fulfillment `needs_review`, el resto envía.
   - Suma de totales de fulfillments === total del pedido.
   - Cancelación parcial: stock y estado correctos.
   - Proveedor manual sin contacto → alerta a admins.
4. `cd Back && npm test`, `cd Front && npm run typecheck && npm run build`.

# Criterios de aceptación del escenario original

Un checkout pagado con [MasterShop, manual con proveedor S, Venndelo] debe:

- crear 3 fulfillments: `mastershop`, `manual/S`, `venndelo`;
- enviar a MasterShop SOLO el ítem MasterShop;
- enviar a Venndelo SOLO el ítem Venndelo;
- notificar a S SOLO su ítem, por su canal configurado;
- dejar el pedido en `paid` con un timeline por fulfillment;
- ser idempotente ante reintentos y reentregas del webhook;
- no bloquear ningún envío por el fallo de otro.
