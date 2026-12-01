# CUMPLIMIENTO — canal único y proveedores dormidos

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Ámbito:** pedidos web, cumplimiento, catálogo, proveedores

---

## 1. Contexto

Hoy un pedido web puede mezclar ítems de varios orígenes. El enrutamiento
(`Services/orders/providerRouting.service.js`) exige que **todos** los ítems
sean del mismo proveedor integrado; si hay mezcla, un ítem manual o un
proveedor sin integración de pedidos, responde `pedido_mixto`,
`item_sin_proveedor` o `proveedor_no_soportado` y **no encola nada**. El pago
queda aplicado, pero ningún proveedor recibe el pedido.

Además:

- Venndelo no cumplió las expectativas de variedad de catálogo.
- MasterShop tiene un problema abierto con el costo de los envíos.
- Dropi tiene un catálogo amplio, pero su integración por API todavía no está
  aprobada y **no ofrece exportación/importación CSV** de catálogo ni de
  pedidos. Todo se carga a mano en su panel.
- No hay pedidos reales: la tienda sigue en modo de prueba.

Mantener el modelo multi-proveedor ahora sería construir complejidad para un
escenario que el negocio no va a operar. La decisión es consolidar.

---

## 2. Decisión

1. **Un solo canal de cumplimiento activo: Dropi en modo manual.**
   Los productos se cargan en UPBUY con el formulario manual
   (`supplierId = dropi`); los pedidos pagados generan una tarea interna y el
   operador los carga a mano en el panel de Dropi.
2. **MasterShop queda dormido.**
   Su código se conserva, pero sus productos no se publican y su supplier queda
   inactivo. No se borra la integración.
3. **Venndelo se retira del producto.**
   Se apagan rutas, webhook, cron, seed y UI. Las tablas y columnas se dejan
   inertes para una limpieza posterior.
4. **Un pedido = un canal.**
   La unidad de cumplimiento es el pedido completo. No se crean sub-pedidos por
   proveedor en esta etapa.
5. **El checkout nunca se bloquea por mezcla de proveedores.**
   Si aparece un ítem inesperado (MasterShop, sin supplier o proveedor
   desconocido), el pedido se crea igual y la fulfillment queda en
   `needs_review`; se avisa a los administradores. Nunca se envía al proveedor
   equivocado ni se pierde la venta.
6. **La notificación al proveedor es una tarea interna.**
   Para Dropi no se envía correo ni WhatsApp: el operador carga el pedido a
   mano en el panel. Si en el futuro hay un proveedor humano, se evalúa un canal
   externo.
7. **Carga manual de productos.**
   La sección de alta del catálogo permite crear cada producto de Dropi con el
   formulario manual (costo, markup, SKU e enlace del proveedor, fotos,
   variantes). No hay importación CSV porque Dropi no la ofrece.
8. **COG: fórmula B como base, reconciliación después.**
   El envío que paga el cliente (`shippingCost`) se usa como estimación del
   envío que cobra Dropi (`providerShippingCost`). Cuando llegue la factura o
   la liquidación real, el admin registra el dato y el sistema calcula la
   variación. No se reescribe el histórico sin auditoría.

---

## 3. Modelo de cumplimiento

### 3.1 Fulfillment

En esta etapa se crea **una** fila por pedido en `order_fulfillments`:

| Campo | Uso |
| --- | --- |
| `orderId` | Pedido (único en esta etapa) |
| `supplierId` | Dropi u otro proveedor manual |
| `mode` | `manual` \| `mastershop` \| `unresolved` |
| `status` | `pending` \| `exported` \| `loaded` \| `shipped` \| `needs_review` \| `cancelled` |
| `externalId` | Id del pedido en el proveedor (cuando exista API) |
| `trackingCode` | Guía |
| `attempts`, `lastError` | Reintentos y diagnóstico |

El modelo deja la puerta abierta a más de una fila por pedido, pero la regla
de negocio actual es una sola.

### 3.2 Resolución de canal

`resolveOrderChannel(items)` (`Services/orders/orderChannel.service.js`)
devuelve:

- `manual`: todos los ítems pertenecen a un supplier activo con
  `ordersMode = manual` (hoy Dropi).
- `mastershop`: todos los ítems son de MasterShop y su supplier está activo.
- `unresolved`: mezcla, ítem sin supplier, supplier inactivo, desconocido o
  dormido. La fila se crea igual con `status = needs_review` y un
  `reviewReason` estable:

| `reviewReason` | Significado |
| --- | --- |
| `sin_items` | El pedido no tiene ítems |
| `item_sin_proveedor` | Hay un ítem sin supplier asignado |
| `pedido_mixto` | Mezcla de proveedores |
| `proveedor_desconocido` | El slug del proveedor ya no existe |
| `proveedor_inactivo` | El supplier está apagado |
| `proveedor_sin_canal` | `ordersMode = dormant` |

`ordersMode` vive en `suppliers` (`manual` | `mastershop` | `dormant`). No se
reutiliza `orders.provider`: esa columna tiene un CHECK histórico y otra
semántica.

La resolución no bloquea la venta: `syncOrderFulfillment` /
`syncPaidOrderFulfillment` crean o actualizan la fila activa y avisan a los
administradores cuando queda en revisión. Se llama desde el webhook de Wompi,
la confirmación manual de pago y el alta de un COD.

### 3.3 Estados y anulación manual

- El admin puede fijar el estado del pedido mientras los proveedores siguen
  pendientes. Ese estado se guarda como override y el auto-sync no lo pisa.
- Todo cambio manual deja `audit_logs` y `order_status_history`, con
  `fulfillmentId` cuando aplique.
- El panel muestra "estado fijado manualmente" para no confundirlo con el
  estado reportado por el proveedor.

---

## 4. COG y contabilidad

El cliente paga un solo envío, dentro del total de la compra:

- **Wompi:** producto + envío en el total.
- **Contra entrega:** Dropi cobra producto + envío al entregar.

Contabilidad:

```
netProfit = total
          - providerCost
          - providerShippingCost
          - gatewayFee
          - providerFee
```

- Al crear el pedido, `providerShippingCost = shippingCost` (fórmula B).
- Al liquidar el COG, el admin registra la factura de Dropi:
  `grossCollected`, `shippingCharged`, `commission`, `netRemitted`.
- El sistema recalcula `providerShippingCost`, compara lo remitido contra lo
  esperado y marca la variación. Si no hay factura, el pedido muestra
  "envío estimado".

---

## 5. Carga manual de productos de Dropi

Dropi **no ofrece exportación/importación CSV** de catálogo ni de pedidos, así
que el alta de productos se hace a mano desde el panel:

- Ruta: `/admin/articulos/nuevo` → formulario manual.
- Campos: SKU interno, nombre, descripción, **costo del proveedor**, markup para
  sugerir el precio, precio, precio de descuento, stock, proveedor, **SKU del
  proveedor**, **enlace al producto original**, categorías, imágenes por URL,
  tallas, colores y videos.
- Se guarda con `provider = dropi`, `supplierId` de Dropi,
  `providerSku` y `sourceUrl` (solo visible en el panel).
- `supplierProductId` queda `null`: el producto no depende de una sincronización.
- El formulario permite publicar en borrador o activo; la decisión es del admin.
- Las imágenes son URLs públicas (CDN de Dropi). Para servirlas con
  `next/image` hay que declarar el dominio en `Front/next.config.ts`
  (`images.remotePatterns`).
- No hay importación masiva: el buscador "Importar desde un proveedor" solo
  aplica a integraciones con catálogo (`supplier_products`), no a Dropi.

---

## 6. Consecuencias

### Positivas

- Desaparece el reparto de envíos entre bodegas.
- No se construye un modelo multi-proveedor que el negocio no usa.
- El cliente sigue viendo una sola tienda, un solo pedido y un solo envío.
- Un pedido pagado nunca se pierde en silencio.
- La carga de productos queda en un solo formulario, sin depender de una
  integración que Dropi no ofrece.

### Costos y riesgos

- Dropi en modo manual exige trabajo operativo (cargar cada producto y cada
  pedido a mano).
- La fórmula B puede desviarse de la factura real de Dropi hasta que se
  concilie.
- MasterShop y Venndelo siguen en el código hasta su retiro definitivo; hay
  que evitar que el cron de catálogo los reimporte.
- El esquema de Venndelo queda inerte y requiere una limpieza posterior.

---

## 7. Fases

1. **Fase 0 (hecha):** ADR, tests de caracterización y apagado de suppliers
   dormidos.
2. **Fase 1 (hecha):** canal único, `order_fulfillments`, red de seguridad
   `needs_review` sin bloquear checkout, `providerShippingCost` y exposición en
   el panel (`GET /api/admin/orders` devuelve `fulfillment`).
3. **Fase 2 (hecha):** carga manual de productos de Dropi desde el panel
   (costo, markup, SKU del proveedor, enlace original, imágenes y variantes).
   No hay importación CSV porque Dropi no la expone.
4. **Fase 3 (descartada):** importación CSV de productos. Se reemplaza por la
   carga manual de la fase 2.
5. **Fase 4:** apagar Venndelo (código/rutas/UI; esquema intacto).
6. **Fase 5:** integración Dropi por API cuando la aprueben.
7. **Fase 6:** tests, documentación y cierre.

---

## 8. No objetivos

- Repartir un pedido entre varios proveedores.
- Exponer al cliente el nombre del proveedor o sus estados crudos.
- Cobrar el envío por paquete al cliente.
- Borrar el esquema de Venndelo en esta etapa.
- Automatizar la carga en Dropi mientras no exista API aprobada.

---

## 9. Pendientes

- Confirmar la fórmula exacta de liquidación COG de Dropi (factura vs. envío
  declarado). Hasta entonces se usa la fórmula B con reconciliación.
- Confirmar el hostname del CDN de imágenes de Dropi para `remotePatterns`.
- Decidir si el precio de los productos importados se actualiza en bloque con
  una casilla explícita (hoy no se toca).
