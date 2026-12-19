const { Op, fn, col } = require("sequelize");
const {
  sequelize,
  Order,
  OrderItem,
  Payment,
  OrderStatusHistory,
  OrderFulfillment,
  SyncLog,
  Usuarios,
  AuditLog,
} = require("../DataBase/models/index.js");
const {
  FULFILLMENT_STATUS,
  FULFILLMENT_STATUS_VALUES,
  FULFILLMENT_TRANSITIONS,
  PAYMENT_STATE,
  PAYMENT_STATE_VALUES,
  PAYMENT_STATUS,
  PAYMENT_METHOD_CODE,
  HISTORY_KIND,
  SALE_CHANNEL,
  SALE_CHANNEL_VALUES,
  PAYMENT_METHOD_VALUES,
  PROVIDER_VALUES,
  SUPPLIER_SLUG,
  STATUS_SOURCE,
} = require("../DataBase/models/enums.js");
const { releaseOrderStock, restoreOrderStock } = require("./orders.js");
const { registerPayment } = require("./payments.js");
const {
  transitionFulfillment,
  applyAccountingTotals,
} = require("./orderService.js");
const {
  FULFILLMENT_LABELS,
  PAYMENT_LABELS,
  mapProviderToCanonical,
} = require("./statusMachine.js");
const {
  REVIEW_REASON_LABELS,
  syncPaidOrderFulfillment,
  cancelOrderFulfillment,
} = require("./orders/orderFulfillment.service.js");
const { pushCurrentStatus } = require("./syncService.js");
const HttpError = require("../Utils/HttpError.js");
const { createLogger } = require("../Utils/logger.js");
const { assertUuid } = require("../Utils/ids.js");
const { parseBogotaDay: parseDay, startOfTodayBogota } = require("../Utils/dates.js");

const log = createLogger("admin.orders");

const STATUS_LABELS = FULFILLMENT_LABELS;

// Etiquetas del cumplimiento por pedido (order_fulfillments). Solo las ve el
// administrador.
const FULFILLMENT_MODE_LABELS = {
  manual: "Carga manual",
  mastershop: "MasterShop (API)",
  unresolved: "Sin resolver",
};

const ORDER_FULFILLMENT_LABELS = {
  pending: "Pendiente de despacho",
  exported: "Exportado",
  loaded: "Cargado en el proveedor",
  shipped: "Despachado",
  needs_review: "Requiere revisión",
  cancelled: "Cancelado",
};

// Consultas y acciones del panel de administracion.
// Toda la informacion sensible del comprador se expone aqui, por eso las
// rutas que usan este servicio estan detras de requireAdmin.

const ADMIN_ORDER_INCLUDE = [
  { model: OrderItem, as: "items" },
  { model: Payment, as: "payments" },
  {
    model: OrderStatusHistory,
    as: "history",
    include: [
      {
        model: Usuarios,
        as: "changedBy",
        attributes: ["id", "username", "email"],
      },
    ],
  },
  {
    model: Usuarios,
    as: "user",
    attributes: ["id", "username", "email", "name", "lastName", "image"],
  },
  {
    model: OrderFulfillment,
    as: "fulfillments",
    separate: true,
    order: [["createdAt", "ASC"]],
  },
];

const ADMIN_ORDER_SORT = [
  [{ model: OrderItem, as: "items" }, "createdAt", "ASC"],
  [{ model: Payment, as: "payments" }, "createdAt", "DESC"],
  [{ model: OrderStatusHistory, as: "history" }, "createdAt", "ASC"],
];

// Las fechas del panel se interpretan como dias completos en hora de Colombia
// (ver Utils/dates.js).

const parseLimit = (limit) => Math.min(Math.max(Number(limit) || 20, 1), 100);
const parseOffset = (offset) => Math.max(Number(offset) || 0, 0);

// Construye el WHERE de la lista administrativa. Se comparte con la
// exportacion CSV para que ambos usen exactamente los mismos filtros.
const BUYER_TYPES = ["registered", "guest", "claimed_guest"];

const buyerTypeFor = (data) => {
  if (data?.claimedAt) return "claimed_guest";
  if (data?.userId) return "registered";
  return "guest";
};

const buildOrderWhere = ({
  status,
  paymentStatus,
  channel,
  paymentMethod,
  paymentMethodCode,
  provider,
  outOfSync,
  buyerType,
  q,
  from,
  to,
} = {}) => {
  const where = {};

  if (buyerType) {
    if (!BUYER_TYPES.includes(buyerType)) {
      throw new HttpError(400, "Tipo de comprador inválido");
    }
    if (buyerType === "registered") {
      where.userId = { [Op.ne]: null };
      where.claimedAt = null;
    } else if (buyerType === "guest") {
      where.userId = null;
      where.claimedAt = null;
    } else {
      where.claimedAt = { [Op.ne]: null };
    }
  }

  if (status) {
    if (!FULFILLMENT_STATUS_VALUES.includes(status)) {
      throw new HttpError(400, "Estado de pedido inválido");
    }
    where.fulfillmentStatus = status;
  }

  if (paymentStatus) {
    if (!PAYMENT_STATE_VALUES.includes(paymentStatus)) {
      throw new HttpError(400, "Estado de pago inválido");
    }
    where.paymentState = paymentStatus;
  }

  if (channel) {
    if (!SALE_CHANNEL_VALUES.includes(channel)) {
      throw new HttpError(400, "Canal de venta inválido");
    }
    where.channel = channel;
  }

  if (paymentMethod) {
    if (!PAYMENT_METHOD_VALUES.includes(paymentMethod)) {
      throw new HttpError(400, "Método de pago inválido");
    }
    where.paymentMethod = paymentMethod;
  }

  if (paymentMethodCode) {
    if (!Object.values(PAYMENT_METHOD_CODE).includes(paymentMethodCode)) {
      throw new HttpError(400, "Método de pago inválido");
    }
    where.paymentMethodCode = paymentMethodCode;
  }

  if (provider) {
    if (!PROVIDER_VALUES.includes(provider)) {
      throw new HttpError(400, "Proveedor inválido");
    }
    where.provider = provider;
  }

  // Solo los desincronizados: es el filtro del contador de proveedores.
  if (outOfSync === true || outOfSync === "1" || outOfSync === "true") {
    where.providerOutOfSync = true;
  }

  const search = String(q || "").trim();
  if (search) {
    const term = `%${search}%`;
    const digits = search.replace(/\D+/g, "");
    const or = [
      { orderNumber: { [Op.iLike]: term } },
      { email: { [Op.iLike]: term } },
      { phone: { [Op.iLike]: term } },
      { recipientName: { [Op.iLike]: term } },
    ];
    // Busqueda por UUID exacto (sin castear toda la columna).
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search)) {
      or.push({ id: search });
    }
    if (digits) {
      or.push({ phoneNormalized: { [Op.iLike]: `%${digits}%` } });
    }
    where[Op.or] = or;
  }

  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt[Op.gte] = parseDay(from, "from");
    if (to) where.createdAt[Op.lte] = parseDay(to, "to", true);
  }

  return where;
};

// GET /api/admin/orders
const listOrdersAdmin = async ({
  status,
  paymentStatus,
  channel,
  paymentMethod,
  paymentMethodCode,
  provider,
  outOfSync,
  buyerType,
  q,
  from,
  to,
  limit,
  offset,
} = {}) => {
  const where = buildOrderWhere({
    status,
    paymentStatus,
    channel,
    paymentMethod,
    paymentMethodCode,
    provider,
    outOfSync,
    buyerType,
    q,
    from,
    to,
  });

  const safeLimit = parseLimit(limit);
  const safeOffset = parseOffset(offset);

  const { rows, count } = await Order.findAndCountAll({
    where,
    include: [
      { model: OrderItem, as: "items" },
      {
        model: Usuarios,
        as: "user",
        attributes: ["id", "username", "email"],
      },
      {
        model: OrderFulfillment,
        as: "fulfillments",
        attributes: [
          "id",
          "status",
          "mode",
          "reviewReason",
          "supplierId",
          "trackingCode",
          "attempts",
          "exportedAt",
          "loadedAt",
          "shippedAt",
        ],
        required: false,
      },
    ],
    order: [["createdAt", "DESC"]],
    limit: safeLimit,
    offset: safeOffset,
    distinct: true,
  });

  return {
    // El estado crudo del proveedor no se expone ni en la lista.
    orders: rows.map((order) => {
      const data = order.toJSON();
      delete data.providerStatus;
      data.fulfillment = buildFulfillmentSummary(data.fulfillments);
      data.buyerType = buyerTypeFor(data);
      return data;
    }),
    total: count,
    limit: safeLimit,
    offset: safeOffset,
  };
};

// ---------------------------------------------------------------------------
// Avisos de compra en vivo (ADM-5)
//
// `GET /api/admin/orders/recent` alimenta el polling del panel. Solo mira las
// compras que entraron por la tienda web: las ventas manuales o importadas por
// CSV no generan aviso.
//
// Contrato:
//   - sin `since`  -> ultimos 20 pedidos web, del mas antiguo al mas nuevo
//                     (primera carga del panel: sirve de linea base).
//   - con `since`  -> pedidos web con createdAt > since, en orden ascendente.
//   - `since` invalido -> 400.
//   - `serverTime` se toma ANTES de consultar para que el siguiente `since` no
//     se salte pedidos creados mientras corria la consulta. Un pedido repetido
//     es inofensivo: el front deduplica por id.
// ---------------------------------------------------------------------------

const RECENT_WEB_LIMIT = 20;

const listRecentWebOrders = async ({ since } = {}) => {
  const where = { channel: SALE_CHANNEL.WEB };
  const rawSince = String(since ?? "").trim();

  if (rawSince) {
    const date = new Date(rawSince);
    if (Number.isNaN(date.getTime())) {
      throw new HttpError(400, "El parámetro since no es una fecha válida");
    }
    where.createdAt = { [Op.gt]: date };
  }

  const serverTime = new Date().toISOString();

  // Con `since` interesa lo primero que llego despues de esa marca. Sin
  // `since` (primera carga) interesan los ultimos 20: se consultan al reves y
  // se devuelven igualmente en orden ascendente.
  const rows = await Order.findAll({
    where,
    include: [
      { model: OrderItem, as: "items" },
      {
        model: Usuarios,
        as: "user",
        attributes: ["id", "username", "email"],
      },
    ],
    order: [["createdAt", rawSince ? "ASC" : "DESC"]],
    limit: RECENT_WEB_LIMIT,
  });

  if (!rawSince) rows.reverse();

  const orders = rows.map((order) => {
    const data = order.toJSON();
    delete data.providerStatus;
    data.buyerType = buyerTypeFor(data);
    return data;
  });

  return { orders, count: orders.length, serverTime };
};

// GET /api/admin/orders/:id
const getOrderAdmin = async (orderId) => {
  assertUuid(orderId, "pedido");

  const order = await Order.findByPk(orderId, {
    include: ADMIN_ORDER_INCLUDE,
    order: ADMIN_ORDER_SORT,
  });

  if (!order) {
    throw new HttpError(404, "Pedido no encontrado");
  }
  return order;
};

// ---------------------------------------------------------------------------
// Sincronizacion y vista de detalle (ADM-2)
//
// El panel nunca recibe el estado crudo del proveedor. `providerSync` traduce
// ese estado a los canonicos con `mapProviderToCanonical` y resume la ultima
// corrida de `SyncLog`. Las transiciones permitidas tambien se calculan aqui:
// el front no duplica la maquina de estados.
// ---------------------------------------------------------------------------

const SYNC_HISTORY_LIMIT = 20;

const serializeSyncLog = (log) => ({
  id: log.id,
  provider: log.provider,
  direction: log.direction,
  attempt: log.attempt,
  ok: Boolean(log.ok),
  error: log.error ? String(log.error).slice(0, 500) : null,
  createdAt: log.createdAt,
});

// GET /api/admin/orders/:id/sync-history
const listOrderSyncHistory = async (orderId) => {
  assertUuid(orderId, "pedido");

  const logs = await SyncLog.findAll({
    where: { orderId },
    order: [["createdAt", "DESC"]],
    limit: SYNC_HISTORY_LIMIT,
  });

  return logs.map(serializeSyncLog);
};

const allowedFulfillmentTransitions = (fulfillmentStatus) =>
  (FULFILLMENT_TRANSITIONS[fulfillmentStatus] || []).map((value) => ({
    value,
    label: FULFILLMENT_LABELS[value] || value,
    requiresTracking: value === FULFILLMENT_STATUS.SHIPPED,
    requiresStepUp: value === FULFILLMENT_STATUS.CANCELLED,
  }));

// Resumen de la fila activa de cumplimiento. Toma la primera no cancelada:
// las canceladas quedan como historial.
const buildFulfillmentSummary = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const active = list.find((row) => row.status !== "cancelled") || null;
  if (!active) return null;

  return {
    id: active.id,
    mode: active.mode,
    modeLabel: FULFILLMENT_MODE_LABELS[active.mode] || null,
    status: active.status,
    statusLabel:
      ORDER_FULFILLMENT_LABELS[active.status] || active.status || null,
    reviewReason: active.reviewReason || null,
    reviewLabel: active.reviewReason
      ? REVIEW_REASON_LABELS[active.reviewReason] || null
      : null,
    needsReview: active.status === "needs_review",
    supplierId: active.supplierId || null,
    trackingCode: active.trackingCode || null,
    attempts: active.attempts ?? 0,
    exportedAt: active.exportedAt || null,
    loadedAt: active.loadedAt || null,
    shippedAt: active.shippedAt || null,
  };
};

// Convierte el pedido (instancia o plano) en la respuesta del panel.
const decorateAdminOrder = (order, syncLogs = []) => {
  const data =
    typeof order?.toJSON === "function" ? order.toJSON() : { ...(order || {}) };

  // El estado crudo jamas sale al cliente.
  delete data.providerStatus;

  const lastLog = syncLogs[0] || null;
  const mapped =
    data.provider && order?.providerStatus
      ? mapProviderToCanonical(data.provider, order.providerStatus)
      : {};

  // MasterShop no escribe `orders.provider` (el CHECK solo admite dropi): su
  // presencia se deduce de las columnas ms*. Asi el panel no lo muestra como
  // "sin proveedor" y puede ofrecer el reintento propio.
  const msProvider =
    !data.provider && (data.msIdOrder || data.msSyncState)
      ? SUPPLIER_SLUG.MASTERSHOP
      : null;
  const provider = data.provider || msProvider;
  const isMastershop = provider === SUPPLIER_SLUG.MASTERSHOP;
  const msAttention =
    isMastershop && ["needs_review", "failed"].includes(data.msSyncState || "");

  const msStateLabels = {
    pending: "Pendiente de enviar",
    synced: "Creado en MasterShop",
    needs_review: "Requiere revisión",
    failed: "Falló el envío",
    disabled: "Desactivado",
  };

  const msSyncError =
    isMastershop && data.msSyncError
      ? String(data.msSyncError).slice(0, 500)
      : null;

  data.providerSync = {
    provider,
    providerOrderId: data.provider
      ? data.providerOrderId
      : data.msIdOrder
        ? String(data.msIdOrder)
        : null,
    outOfSync: Boolean(data.providerOutOfSync) || msAttention,
    manualOverride: Boolean(data.manualOverride),
    lastSyncAt: isMastershop
      ? data.msSyncedAt || lastLog?.createdAt || null
      : (lastLog?.createdAt ?? null),
    lastSyncOk: isMastershop
      ? data.msSyncState === "synced"
        ? true
        : msAttention
          ? false
          : null
      : lastLog
        ? Boolean(lastLog.ok)
        : null,
    lastSyncDirection: isMastershop
      ? "out"
      : (lastLog?.direction ?? null),
    lastSyncError: isMastershop
      ? msSyncError
      : lastLog && !lastLog.ok
        ? lastLog.error || null
        : null,
    // En MasterShop el estado canonico ya es el de UpBuy (fuente de verdad);
    // nunca se expone el estado crudo del proveedor.
    fulfillmentStatus: isMastershop
      ? data.fulfillmentStatus || null
      : mapped.fulfillmentStatus || null,
    fulfillmentLabel: isMastershop
      ? data.fulfillmentStatus
        ? FULFILLMENT_LABELS[data.fulfillmentStatus] ||
          data.fulfillmentStatus
        : null
      : mapped.fulfillmentStatus
        ? FULFILLMENT_LABELS[mapped.fulfillmentStatus] ||
          mapped.fulfillmentStatus
        : null,
    paymentState: isMastershop
      ? data.paymentState || null
      : mapped.paymentState || null,
    paymentLabel: isMastershop
      ? data.paymentState
        ? PAYMENT_LABELS[data.paymentState] || data.paymentState
        : null
      : mapped.paymentState
        ? PAYMENT_LABELS[mapped.paymentState] || mapped.paymentState
        : null,
    // Datos propios de la sincronizacion con MasterShop.
    msIdOrder: data.msIdOrder ?? null,
    msSyncState: data.msSyncState ?? null,
    msSyncStateLabel: isMastershop
      ? msStateLabels[data.msSyncState] || data.msSyncState || null
      : null,
    msSyncError: msSyncError,
    msSyncedAt: data.msSyncedAt ?? null,
  };

  // Cumplimiento (fase 1): el panel ve en que canal va el pedido y, sobre
  // todo, si quedo en la red de seguridad (`needs_review`). El cliente nunca
  // recibe este bloque.
  data.fulfillment = buildFulfillmentSummary(data.fulfillments);

  data.lastSyncAt = data.providerSync.lastSyncAt;
  data.lastSyncOk = data.providerSync.lastSyncOk;
  data.allowedTransitions = allowedFulfillmentTransitions(
    data.fulfillmentStatus,
  );
  data.buyerType = buyerTypeFor(data);

  return data;
};

const getOrderAdminDetail = async (orderId) => {
  const order = await getOrderAdmin(orderId);
  const [syncLogs, claimLogs] = await Promise.all([
    listOrderSyncHistory(order.id),
    AuditLog.findAll({
      where: { entity: "order", entityId: order.id, action: "claimed" },
      include: [
        {
          model: Usuarios,
          as: "actor",
          attributes: ["id", "username", "email"],
        },
      ],
      order: [["createdAt", "ASC"]],
    }),
  ]);
  const data = decorateAdminOrder(order, syncLogs);
  data.claims = claimLogs.map((entry) => ({
    id: entry.id,
    createdAt: entry.createdAt,
    method: entry.after?.claimMethod || null,
    note: entry.note || null,
    actor: entry.actor
      ? {
          id: entry.actor.id,
          username: entry.actor.username,
          email: entry.actor.email,
        }
      : null,
  }));
  return data;
};

// PATCH /api/admin/orders/:id/status
//
// El estado logistico solo avanza por las transiciones permitidas. Cuando se
// marca como pagado se registra tambien el cambio de estado de pago.
//
// Todas las reglas viven en Services/orderService.js (la misma que usa el
// cron y los webhooks): transicion invalida -> 422, "enviado" exige guia, y
// en COD el pago se mueve solo.
const changeOrderStatus = async ({
  orderId,
  status,
  note,
  adminId,
  trackingNumber,
  trackingUrl,
  pushToProvider = false,
  ip = null,
  requestId = null,
}) => {
  assertUuid(orderId, "pedido");

  if (!FULFILLMENT_STATUS_VALUES.includes(status)) {
    throw new HttpError(400, "Estado de pedido inválido");
  }

  const transaction = await sequelize.transaction();
  // Se declara fuera del try para poder usarlo al notificar, despues del commit.
  let order = null;

  try {
    order = await Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!order) {
      throw new HttpError(404, "Pedido no encontrado");
    }

    const cleanNote = note ? String(note).trim().slice(0, 1000) : null;

    // Un pedido cancelado devuelve el producto al catalogo.
    if (status === FULFILLMENT_STATUS.CANCELLED) {
      await releaseOrderStock(order, transaction);
    }

    // La transicion valida, los efectos (guia, COD) y la auditoria los
    // aplica el servicio de pedidos.
    await transitionFulfillment({
      order,
      to: status,
      transaction,
      actorUserId: adminId,
      source: STATUS_SOURCE.MANUAL_ADMIN,
      note: cleanNote,
      trackingNumber,
      trackingUrl,
      ip,
      requestId,
    });

    if (status === FULFILLMENT_STATUS.PAID) {
      // El pago se registra en la tabla payments (fuente unica de verdad),
      // no solo en orders.paymentState.
      await restoreOrderStock(order, transaction);

      const approved = await Payment.findOne({
        where: { orderId: order.id, status: PAYMENT_STATUS.APROBADO },
        transaction,
      });

      if (!approved) {
        await registerPayment({
          orderId: order.id,
          status: PAYMENT_STATUS.APROBADO,
          paymentMethodType: order.paymentMethod,
          actorUserId: adminId,
          note: "Pago confirmado manualmente por administrador",
          transaction,
        });
      }
    }

    // La utilidad se recalcula por si el cambio de estado afecta los
    // costos (un pedido entregado ya no tiene costo de envio pendiente).
    applyAccountingTotals(order);
    await order.save({ transaction });

    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  // Notificacion al cliente sobre el cambio de estado.
  try {
    const { createNotification } = require("./notifications.js");
    await createNotification({
      userId: order.userId,
      tipo: "pedido",
      titulo: `Pedido ${order.orderNumber}: ${STATUS_LABELS[status] || status}`,
      texto: "El estado de tu pedido cambió. Toca para ver el detalle.",
      to: `/pedido/${order.id}`,
      clave: `pedido:${order.id}:${status}`,
    });
  } catch (error) {
    log.error("No se pudo crear la notificación", {
      orderId: order.id,
      error: error.message,
    });
  }

  // Confirmacion manual del pago: encolar para MasterShop si corresponde.
  // Es idempotente y no bloquea la respuesta si el proveedor falla.
  if (status === FULFILLMENT_STATUS.PAID) {
    try {
      const {
        enqueueMastershopOrderIfNeeded,
      } = require("./mastershopOrders.service.js");
      await enqueueMastershopOrderIfNeeded({ orderId: order.id });
    } catch (error) {
      log.error("No se pudo encolar el pedido pagado para MasterShop", {
        orderId: order.id,
        error: error.message,
      });
    }

    // Red de seguridad del cumplimiento: el pago confirmado a mano tambien
    // deja fila manual (Dropi) o en needs_review.
    try {
      await syncPaidOrderFulfillment({ orderId: order.id });
    } catch (error) {
      log.error("No se pudo registrar el cumplimiento del pago manual", {
        orderId: order.id,
        error: error.message,
      });
    }
  }

  if (status === FULFILLMENT_STATUS.CANCELLED) {
    try {
      await cancelOrderFulfillment({ orderId: order.id });
    } catch (error) {
      log.error("No se pudo cancelar el cumplimiento del pedido", {
        orderId: order.id,
        error: error.message,
      });
    }
  }

  // Empujar el cambio al proveedor es OPCIONAL y nunca revierte lo local:
  // si falla, el pedido queda con providerOutOfSync para que el panel lo
  // muestre.
  let providerPush = null;
  if (pushToProvider) {
    const fresh = await Order.findByPk(order.id);
    providerPush = await pushCurrentStatus({
      order: fresh,
      actorUserId: adminId,
    });
  }

  // La cancelacion SIEMPRE se empuja a MasterShop (si el pedido existe alla):
  // evitar que el proveedor despache un pedido anulado en UpBuy es critico.
  // Nunca revierte lo local: un fallo queda en msCancelState para reintento.
  let mastershopCancel = null;
  if (status === FULFILLMENT_STATUS.CANCELLED) {
    try {
      const {
        cancelMastershopOrder,
      } = require("./mastershopOrders.service.js");
      mastershopCancel = await cancelMastershopOrder({ orderId: order.id });
    } catch (error) {
      log.error("No se pudo empujar la cancelación a MasterShop", {
        orderId: order.id,
        error: error.message,
      });
      mastershopCancel = { ok: false, error: error.message };
    }
  }

  const result = await getOrderAdminDetail(orderId);
  if (providerPush) {
    result.providerPush = providerPush;
  }
  if (mastershopCancel && !mastershopCancel.skipped) {
    result.mastershopCancel = mastershopCancel;
  }
  return result;
};

// PATCH /api/admin/orders/:id/tracking
const updateTracking = async ({
  orderId,
  trackingCarrier,
  trackingNumber,
}) => {
  assertUuid(orderId, "pedido");

  const order = await Order.findByPk(orderId);

  if (!order) {
    throw new HttpError(404, "Pedido no encontrado");
  }
  if (order.fulfillmentStatus === FULFILLMENT_STATUS.CANCELLED) {
    throw new HttpError(
      409,
      "No se puede editar el envío de un pedido cancelado",
    );
  }

  const carrier =
    trackingCarrier === undefined
      ? order.trackingCarrier
      : String(trackingCarrier || "").trim().slice(0, 100) || null;
  const number =
    trackingNumber === undefined
      ? order.trackingNumber
      : String(trackingNumber || "").trim().slice(0, 100) || null;

  if (carrier === null && number === null) {
    throw new HttpError(400, "Indica al menos la transportadora o la guía");
  }

  order.trackingCarrier = carrier;
  order.trackingNumber = number;
  await order.save();

  return getOrderAdminDetail(orderId);
};

// GET /api/admin/orders/stats — resumen para el tablero
const orderStats = async () => {
  const [
    statusRows,
    paymentRows,
    ordersToday,
    guestUnclaimed,
    guestClaimed,
    registeredOrders,
    totalOrdersCount,
  ] = await Promise.all([
    Order.findAll({
      attributes: [
        "fulfillmentStatus",
        [fn("count", col("id")), "count"],
        [fn("coalesce", fn("sum", col("total")), 0), "total"],
        [fn("coalesce", fn("sum", col("netProfit")), 0), "profit"],
      ],
      group: ["fulfillmentStatus"],
      raw: true,
    }),
    Order.findAll({
      attributes: [
        "paymentState",
        [fn("count", col("id")), "count"],
        [fn("coalesce", fn("sum", col("total")), 0), "total"],
      ],
      group: ["paymentState"],
      raw: true,
    }),
    Order.count({ where: { createdAt: { [Op.gte]: startOfTodayBogota() } } }),
    Order.count({ where: { userId: null, claimedAt: null } }),
    Order.count({ where: { claimedAt: { [Op.ne]: null } } }),
    Order.count({ where: { userId: { [Op.ne]: null }, claimedAt: null } }),
    Order.count(),
  ]);

  const byStatus = FULFILLMENT_STATUS_VALUES.reduce((acc, value) => {
    acc[value] = { count: 0, total: 0, profit: 0 };
    return acc;
  }, {});

  for (const row of statusRows) {
    byStatus[row.fulfillmentStatus] = {
      count: Number(row.count) || 0,
      total: Number(row.total) || 0,
      profit: Number(row.profit) || 0,
    };
  }

  const byPaymentStatus = PAYMENT_STATE_VALUES.reduce((acc, value) => {
    acc[value] = { count: 0, total: 0 };
    return acc;
  }, {});

  for (const row of paymentRows) {
    byPaymentStatus[row.paymentState] = {
      count: Number(row.count) || 0,
      total: Number(row.total) || 0,
    };
  }

  const totalOrders = Object.values(byStatus).reduce(
    (sum, item) => sum + item.count,
    0,
  );

  const guestPurchases = guestUnclaimed + guestClaimed;
  const percent = (part, total) =>
    total > 0 ? Math.round((part / total) * 1000) / 10 : 0;

  return {
    totalOrders,
    ordersToday,
    // Metricas de compradores invitados y afiliacion posterior.
    guestMetrics: {
      guestOrders: guestUnclaimed,
      claimedGuestOrders: guestClaimed,
      guestPurchases,
      registeredOrders,
      affiliationRate: percent(guestClaimed, guestPurchases),
      guestShare: percent(guestPurchases, totalOrdersCount),
    },
    byStatus,
    byPaymentStatus,
    // Alias en espanol para no romper el panel actual.
    approvedRevenue: byPaymentStatus[PAYMENT_STATE.SETTLED]?.total || 0,
    // Utilidad ganada: pedidos entregados.
    earnedProfit:
      byStatus[FULFILLMENT_STATUS.DELIVERED]?.profit || 0,
    // Efectivo ya cobrado al cliente (en transito + liquidado).
    cashIn:
      (byPaymentStatus[PAYMENT_STATE.SETTLED]?.total || 0) +
      (byPaymentStatus[PAYMENT_STATE.COLLECTED]?.total || 0),
    // Dinero que viene en camino: COD entregado, pendiente de liquidacion.
    pendingCash: byPaymentStatus[PAYMENT_STATE.PENDING_COLLECTION]?.total || 0,
  };
};

// GET /api/admin/orders/ventas?periodo=dia|semana|mes|anio
// Contabilidad de ventas: solo pedidos con pago aprobado y no cancelados.
const salesByPeriod = async ({ periodo } = {}) => {
  const periodosValidos = ["dia", "semana", "mes", "anio"];
  const p = periodosValidos.includes(periodo) ? periodo : "mes";
  const bucket = { dia: "day", semana: "week", mes: "month", anio: "year" }[p];
  const n = { dia: 30, semana: 12, mes: 12, anio: 5 }[p];

  const BOGOTA = 5 * 60 * 60 * 1000;
  const toBogota = (d) => new Date(d.getTime() - BOGOTA);
  const fromBogota = (d) => new Date(d.getTime() + BOGOTA);

  const truncBogota = (d) => {
    const b = toBogota(d);
    if (bucket === "day") b.setUTCHours(0, 0, 0, 0);
    else if (bucket === "week") {
      const day = b.getUTCDay();
      const diff = day === 0 ? -6 : 1 - day;
      b.setUTCDate(b.getUTCDate() + diff);
      b.setUTCHours(0, 0, 0, 0);
    } else if (bucket === "month") {
      b.setUTCDate(1);
      b.setUTCHours(0, 0, 0, 0);
    } else {
      b.setUTCMonth(0, 1);
      b.setUTCHours(0, 0, 0, 0);
    }
    return fromBogota(b);
  };

  const now = new Date();
  const currentStart = truncBogota(now);
  const buckets = [];
  const seen = new Set();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(currentStart);
    if (bucket === "day") d.setUTCDate(d.getUTCDate() - i);
    else if (bucket === "week") d.setUTCDate(d.getUTCDate() - i * 7);
    else if (bucket === "month") d.setUTCMonth(d.getUTCMonth() - i);
    else d.setUTCFullYear(d.getUTCFullYear() - i);
    const b = truncBogota(d);
    const key = b.toISOString();
    if (seen.has(key)) continue;
    seen.add(key);
    buckets.push(b);
  }
  const desde = buckets[0];

  const { QueryTypes } = require("sequelize");
  const queryResult = await sequelize.query(
    `SELECT (date_trunc(:bucket, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Bogota')) AS bucket,
            COUNT(*)::int AS count,
            COALESCE(SUM(total), 0)::bigint AS total,
            COALESCE(SUM("netProfit"), 0)::bigint AS profit
     FROM orders
     WHERE "paymentState" = 'settled'
       AND "fulfillmentStatus" <> 'cancelled'
       AND "createdAt" >= :desde
     GROUP BY bucket
     ORDER BY bucket ASC`,
    { replacements: { bucket, desde }, type: QueryTypes.SELECT },
  );

  // QueryTypes.SELECT devuelve las filas directamente; algunas versiones
  // envuelven el resultado en [rows, metadata]. Se acepta cualquiera.
  const rows = Array.isArray(queryResult?.[0])
    ? queryResult[0]
    : queryResult || [];

  const map = new Map();
  for (const row of rows || []) {
    const bogDate = new Date(row.bucket);
    const realDate = fromBogota(bogDate);
    map.set(realDate.toISOString(), {
      count: Number(row.count) || 0,
      total: Number(row.total) || 0,
    });
  }

  const serie = buckets.map((b) => {
    const v = map.get(b.toISOString()) || { count: 0, total: 0 };
    return {
      label: formatBucketLabel(b, bucket),
      total: v.total,
      count: v.count,
      fecha: b.toISOString(),
    };
  });

  const actual = serie[serie.length - 1] || { label: "", total: 0, count: 0 };
  const anterior =
    serie.length >= 2
      ? serie[serie.length - 2]
      : { label: "", total: 0, count: 0 };

  const totalPeriodo = serie.reduce((s, x) => s + x.total, 0);
  const countPeriodo = serie.reduce((s, x) => s + x.count, 0);

  return {
    periodo: p,
    actual,
    anterior,
    serie,
    total: totalPeriodo,
    count: countPeriodo,
  };
};

function formatBucketLabel(d, bucket) {
  const bog = new Date(d.getTime() - 5 * 60 * 60 * 1000);
  if (bucket === "day" || bucket === "week") {
    return new Intl.DateTimeFormat("es-CO", {
      day: "2-digit",
      month: "short",
    }).format(bog);
  }
  if (bucket === "month") {
    return new Intl.DateTimeFormat("es-CO", {
      month: "short",
      year: "numeric",
    }).format(bog);
  }
  return new Intl.DateTimeFormat("es-CO", { year: "numeric" }).format(bog);
}

// ---------------------------------------------------------------------------
// Exportacion CSV para operar en el panel del proveedor (ADM-4)
// ---------------------------------------------------------------------------

const CSV_MAX_ROWS = 5000;

// Los estados se exportan YA traducidos: nunca se escribe el string crudo del
// proveedor ni el codigo interno en un archivo que sale del panel.
const CSV_CHANNEL_LABELS = {
  web: "Tienda web",
  presencial: "Presencial",
  whatsapp: "WhatsApp",
  otro: "Otro",
};

const CSV_PAYMENT_CODE_LABELS = {
  wompi: "Wompi",
  cod_dropi: "Contra entrega (Dropi)",
  cod_vendelo: "Contra entrega (Vendelo)",
};

const csvCell = (value) => {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const csvRow = (values) => values.map(csvCell).join(",");

const buildOrdersCsv = (orders = []) => {
  const header = [
    "pedido",
    "fecha",
    "canal",
    "cliente",
    "telefono",
    "email",
    "direccion",
    "ciudad",
    "departamento",
    "productos",
    "cantidad_total",
    "total",
    "metodo_pago",
    "estado_pago",
    "estado_cumplimiento",
    "transportadora",
    "guia",
    "id_proveedor",
    "referencia_externa",
    "notas",
  ];

  const rows = orders.map((order) => {
    const data = typeof order.toJSON === "function" ? order.toJSON() : order;
    const items = Array.isArray(data.items) ? data.items : [];
    const products = items
      .map((item) => {
        const size = item.size ? ` (${item.size})` : "";
        return `${item.quantity || 1}x ${item.title || item.sku || ""}${size}`;
      })
      .join(" | ");
    const quantity = items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0,
    );

    return csvRow([
      data.orderNumber,
      data.createdAt ? new Date(data.createdAt).toISOString() : "",
      CSV_CHANNEL_LABELS[data.channel] || "",
      data.recipientName || "",
      data.phone || "",
      data.email || "",
      data.address || "",
      data.city || "",
      data.department || "",
      products,
      quantity,
      data.total ?? "",
      CSV_PAYMENT_CODE_LABELS[data.paymentMethodCode] ||
        data.paymentMethod ||
        "",
      PAYMENT_LABELS[data.paymentState] || "",
      FULFILLMENT_LABELS[data.fulfillmentStatus] || "",
      data.trackingCarrier || "",
      data.trackingNumber || "",
      data.providerOrderId || "",
      data.externalRef || "",
      data.notes || "",
    ]);
  });

  // BOM para que Excel abra el archivo como UTF-8 (tildes correctas).
  return `\uFEFF${[csvRow(header), ...rows].join("\r\n")}`;
};

// GET /api/admin/orders/export.csv
const exportOrdersCsv = async ({
  status,
  paymentStatus,
  channel,
  paymentMethod,
  paymentMethodCode,
  provider,
  outOfSync,
  buyerType,
  q,
  from,
  to,
} = {}) => {
  const where = buildOrderWhere({
    status,
    paymentStatus,
    channel,
    paymentMethod,
    paymentMethodCode,
    provider,
    outOfSync,
    buyerType,
    q,
    from,
    to,
  });

  const orders = await Order.findAll({
    where,
    include: [
      { model: OrderItem, as: "items" },
      {
        model: Usuarios,
        as: "user",
        attributes: ["id", "username", "email"],
      },
    ],
    order: [
      ["createdAt", "DESC"],
      [{ model: OrderItem, as: "items" }, "createdAt", "ASC"],
    ],
    limit: CSV_MAX_ROWS,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const scope = provider ? `-${provider}` : "";
  return {
    filename: `upbuy-pedidos${scope}-${stamp}.csv`,
    total: orders.length,
    truncated: orders.length >= CSV_MAX_ROWS,
    csv: buildOrdersCsv(orders),
  };
};

module.exports = {
  listOrdersAdmin,
  listRecentWebOrders,
  buyerTypeFor,
  getOrderAdmin,
  getOrderAdminDetail,
  listOrderSyncHistory,
  decorateAdminOrder,
  allowedFulfillmentTransitions,
  changeOrderStatus,
  updateTracking,
  orderStats,
  salesByPeriod,
  exportOrdersCsv,
  buildOrdersCsv,
};
