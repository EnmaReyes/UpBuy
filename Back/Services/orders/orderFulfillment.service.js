// Cumplimiento por pedido: crea la fila de `order_fulfillments` y aplica la
// red de seguridad.
//
// Regla central (docs/CUMPLIMIENTO.md): un pedido pagado SIEMPRE termina con
// una fila de cumplimiento. Si el canal no se puede resolver (mezcla, item
// sin proveedor, proveedor dormido), la fila queda en `needs_review` y se
// avisa a los administradores. Nunca se bloquea la venta ni se envia el pedido
// al proveedor equivocado.
//
// Es idempotente: se puede llamar desde el webhook, desde la confirmacion
// manual de pago y desde la creacion de un COD sin duplicar filas.
const {
  Order,
  OrderItem,
  OrderFulfillment,
} = require("../../DataBase/models/index.js");
const { Op } = require("sequelize");
const {
  FULFILLMENT_MODE,
  ORDER_FULFILLMENT_STATUS,
  FULFILLMENT_STATUS,
  PAYMENT_STATE,
  FULFILLMENT_REVIEW_REASON,
} = require("../../DataBase/models/enums.js");
const { resolveOrderChannel } = require("./orderChannel.service.js");
const { registrarAuditoria } = require("../orderService.js");
const { createLogger } = require("../../Utils/logger.js");
const { assertUuid } = require("../../Utils/ids.js");

const log = createLogger("order.fulfillment");

const REVIEW_REASON_LABELS = {
  [FULFILLMENT_REVIEW_REASON.SIN_ITEMS]: "El pedido no tiene items",
  [FULFILLMENT_REVIEW_REASON.ITEM_SIN_PROVEEDOR]:
    "Hay un item sin proveedor asignado",
  [FULFILLMENT_REVIEW_REASON.PEDIDO_MIXTO]:
    "El pedido mezcla productos de varios proveedores",
  [FULFILLMENT_REVIEW_REASON.PROVEEDOR_DESCONOCIDO]:
    "El proveedor del producto ya no existe",
  [FULFILLMENT_REVIEW_REASON.PROVEEDOR_INACTIVO]:
    "El proveedor del producto esta inactivo",
  [FULFILLMENT_REVIEW_REASON.PROVEEDOR_SIN_CANAL]:
    "El proveedor no tiene un canal de cumplimiento activo",
};

const reviewLabel = (reason) =>
  REVIEW_REASON_LABELS[reason] || "El pedido necesita revisión manual";

// Estados que significan "ya hay que cumplir el pedido". Se usa el estado del
// dinero y, como respaldo, el logistico (un COD nace `paid`).
const PAID_PAYMENT_STATES = [PAYMENT_STATE.SETTLED, PAYMENT_STATE.COLLECTED];
const PAID_FULFILLMENT_STATES = [
  FULFILLMENT_STATUS.PAID,
  FULFILLMENT_STATUS.PACKING,
  FULFILLMENT_STATUS.SHIPPED,
  FULFILLMENT_STATUS.DELIVERED,
];

const isOrderPaid = (order) =>
  Boolean(order) &&
  (PAID_PAYMENT_STATES.includes(order.paymentState) ||
    PAID_FULFILLMENT_STATES.includes(order.fulfillmentStatus));

const findActiveFulfillment = async (orderId, { transaction } = {}) =>
  OrderFulfillment.findOne({
    where: {
      orderId,
      status: { [Op.ne]: ORDER_FULFILLMENT_STATUS.CANCELLED },
    },
    ...(transaction ? { transaction } : {}),
  });

const notifyNeedsReview = async ({ order, fulfillment, reason }) => {
  try {
    const { notifyAdmins } = require("../notifications.js");
    await notifyAdmins({
      tipo: "pedido",
      titulo: `Pedido ${order.orderNumber} requiere revisión`,
      texto: `${reviewLabel(reason)}. Revisa el pedido antes de despacharlo.`,
      to: `/admin/pedidos/${order.id}`,
      claveForAdmin: (adminId) =>
        `pedido:${order.id}:revision:admin:${adminId}`,
    });
  } catch (error) {
    log.error("No se pudo avisar la revision del pedido", {
      orderId: order.id,
      error: error.message,
    });
  }

  await registrarAuditoria({
    entity: "order",
    entityId: order.id,
    action: "fulfillment_needs_review",
    after: {
      fulfillmentId: fulfillment.id,
      reason,
      mode: fulfillment.mode,
    },
    note: reviewLabel(reason),
  });
};

// Crea o actualiza la fila de cumplimiento activa del pedido. No exige que el
// pedido este pagado (eso lo controla syncPaidOrderFulfillment): asi el
// servicio tambien sirve para pruebas y para reabrir un pedido concreto.
const syncOrderFulfillment = async ({
  orderId,
  order = null,
  items = null,
  transaction = null,
  notify = true,
} = {}) => {
  assertUuid(orderId || order?.id, "pedido");

  const sourceOrder =
    order ||
    (await Order.findByPk(orderId, transaction ? { transaction } : undefined));
  if (!sourceOrder) {
    throw new Error("Pedido no encontrado para el cumplimiento");
  }

  const sourceItems =
    items ||
    (await OrderItem.findAll({
      where: { orderId: sourceOrder.id },
      ...(transaction ? { transaction } : {}),
    }));

  const resolution = await resolveOrderChannel(sourceItems, { transaction });
  const status = resolution.ok
    ? ORDER_FULFILLMENT_STATUS.PENDING
    : ORDER_FULFILLMENT_STATUS.NEEDS_REVIEW;

  const existing = await findActiveFulfillment(sourceOrder.id, { transaction });

  if (existing) {
    // Un pedido ya despachado/exportado no se reescribe: el trabajo manual
    // manda. Solo se actualiza mientras siga pendiente.
    const terminal = [
      ORDER_FULFILLMENT_STATUS.EXPORTED,
      ORDER_FULFILLMENT_STATUS.LOADED,
      ORDER_FULFILLMENT_STATUS.SHIPPED,
    ].includes(existing.status);

    if (terminal) {
      return { fulfillment: existing, resolution, created: false };
    }

    const previousReason = existing.reviewReason;

    await existing.update(
      {
        mode: resolution.mode,
        status,
        supplierId: resolution.supplierId || null,
        reviewReason: resolution.ok ? null : resolution.reason,
        metadata: resolution.providers
          ? { ...(existing.metadata || {}), providers: resolution.providers }
          : existing.metadata || {},
      },
      { transaction: transaction || undefined },
    );

    if (resolution.ok) {
      return { fulfillment: existing, resolution, created: false };
    }
    if (notify && previousReason !== resolution.reason) {
      await notifyNeedsReview({
        order: sourceOrder,
        fulfillment: existing,
        reason: resolution.reason,
      });
    }
    return { fulfillment: existing, resolution, created: false };
  }

  let fulfillment;
  try {
    fulfillment = await OrderFulfillment.create(
      {
        orderId: sourceOrder.id,
        supplierId: resolution.supplierId || null,
        mode: resolution.mode,
        status,
        reviewReason: resolution.ok ? null : resolution.reason,
        metadata: resolution.providers
          ? { providers: resolution.providers }
          : {},
      },
      { transaction: transaction || undefined },
    );
  } catch (error) {
    // Carrera con otro llamador (webhook + confirmacion manual): se reusa la
    // fila que gano el indice unico parcial.
    if (error?.name === "SequelizeUniqueConstraintError") {
      const raced = await findActiveFulfillment(sourceOrder.id, { transaction });
      if (raced) return { fulfillment: raced, resolution, created: false };
    }
    throw error;
  }

  if (!resolution.ok && notify) {
    await notifyNeedsReview({
      order: sourceOrder,
      fulfillment,
      reason: resolution.reason,
    });
  }

  log.info("Cumplimiento del pedido creado", {
    orderId: sourceOrder.id,
    fulfillmentId: fulfillment.id,
    mode: resolution.mode,
    status,
    reason: resolution.reason,
  });

  return { fulfillment, resolution, created: true };
};

// Version que solo actua cuando el pedido ya esta pagado. Todos los flujos de
// pago (Wompi, confirmacion manual, COD al crear) llaman aqui.
const syncPaidOrderFulfillment = async ({
  orderId,
  transaction = null,
  notify = true,
} = {}) => {
  assertUuid(orderId, "pedido");

  const order = await Order.findByPk(
    orderId,
    transaction ? { transaction } : undefined,
  );
  if (!order) return { skipped: "pedido_no_encontrado", orderId };
  if (!isOrderPaid(order)) {
    return {
      skipped: `pedido_no_pagado:${order.paymentState || "sin_estado"}`,
      orderId,
    };
  }

  return syncOrderFulfillment({ orderId, order, transaction, notify });
};

// Cancela la fila de cumplimiento activa (pedido cancelado antes de salir).
// No toca filas ya despachadas: si el proveedor ya la tiene, el panel lo
// maneja aparte.
const cancelOrderFulfillment = async ({ orderId, transaction = null } = {}) => {
  assertUuid(orderId, "pedido");

  const fulfillment = await findActiveFulfillment(orderId, { transaction });
  if (!fulfillment) return null;
  if (fulfillment.status === ORDER_FULFILLMENT_STATUS.SHIPPED) return fulfillment;

  await fulfillment.update(
    {
      status: ORDER_FULFILLMENT_STATUS.CANCELLED,
      reviewReason: null,
    },
    { transaction: transaction || undefined },
  );

  return fulfillment;
};

module.exports = {
  isOrderPaid,
  reviewLabel,
  findActiveFulfillment,
  syncOrderFulfillment,
  syncPaidOrderFulfillment,
  cancelOrderFulfillment,
  REVIEW_REASON_LABELS,
};
