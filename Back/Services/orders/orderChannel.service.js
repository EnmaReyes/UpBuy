// Resolucion del canal de cumplimiento de un pedido.
//
// A diferencia de providerRouting (que exige un proveedor con integracion de
// pedidos y se usa solo por el flujo dormido de MasterShop), esta capa decide
// COMO se cumple el pedido y NUNCA bloquea la venta:
//
//   manual      -> todos los items son de un proveedor con ordersMode=manual
//                  (hoy: Dropi, carga manual por CSV/panel).
//   mastershop  -> todos los items son de MasterShop y su supplier esta activo.
//   unresolved  -> mezcla, item sin proveedor, proveedor inactivo/desconocido
//                  o sin canal. El pedido se crea y queda en needs_review.
//
// La fuente del proveedor de cada item es la misma de providerRouting:
// order_items.supplierProductId -> supplier_products.supplierId -> suppliers,
// con respaldo en el snapshot y en el producto vivo.
const { Supplier } = require("../../DataBase/models/index.js");
const {
  FULFILLMENT_MODE,
  FULFILLMENT_REVIEW_REASON,
  SUPPLIER_ORDERS_MODE,
} = require("../../DataBase/models/enums.js");
const { resolveItemProviderSlug } = require("./providerRouting.service.js");

const slugOf = (value) => {
  const slug = String(value || "").trim().toLowerCase();
  return slug || null;
};

const reviewResult = (reason, extra = {}) => ({
  ok: false,
  mode: FULFILLMENT_MODE.UNRESOLVED,
  needsReview: true,
  reason,
  ...extra,
});

// Puro: decide con los slugs de los items y los suppliers ya cargados.
// `suppliersBySlug` es un Map slug -> { id, slug, isActive, ordersMode }.
const decideChannel = ({ itemSlugs = [], suppliersBySlug = new Map() } = {}) => {
  const slugs = itemSlugs.map(slugOf);

  if (slugs.length === 0) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.SIN_ITEMS);
  }
  if (slugs.some((slug) => !slug)) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.ITEM_SIN_PROVEEDOR);
  }

  const unique = [...new Set(slugs)];
  if (unique.length > 1) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.PEDIDO_MIXTO, {
      providers: unique,
    });
  }

  const slug = unique[0];
  const supplier = suppliersBySlug.get(slug);

  if (!supplier) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.PROVEEDOR_DESCONOCIDO, {
      provider: slug,
    });
  }
  if (!supplier.isActive) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.PROVEEDOR_INACTIVO, {
      provider: slug,
      supplierId: supplier.id,
    });
  }

  const ordersMode = supplier.ordersMode || SUPPLIER_ORDERS_MODE.MANUAL;
  if (ordersMode === SUPPLIER_ORDERS_MODE.DORMANT) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.PROVEEDOR_SIN_CANAL, {
      provider: slug,
      supplierId: supplier.id,
    });
  }

  // Por ahora el unico canal automatico es MasterShop. Cualquier otro
  // proveedor activo con ordersMode=manual se cumple a mano.
  const mode =
    ordersMode === SUPPLIER_ORDERS_MODE.MASTERSHOP
      ? FULFILLMENT_MODE.MASTERSHOP
      : FULFILLMENT_MODE.MANUAL;

  return {
    ok: true,
    mode,
    needsReview: false,
    reason: "resuelto",
    provider: slug,
    supplierId: supplier.id,
  };
};

const loadSuppliersBySlug = async (slugs, { transaction } = {}) => {
  const unique = [...new Set(slugs.map(slugOf).filter(Boolean))];
  if (unique.length === 0) return new Map();

  const rows = await Supplier.findAll({
    where: { slug: unique },
    attributes: ["id", "slug", "isActive", "ordersMode"],
    ...(transaction ? { transaction } : {}),
  });

  return new Map(rows.map((row) => [slugOf(row.slug), row]));
};

// Devuelve { ok, mode, needsReview, reason, provider?, supplierId?,
// providers? }. Nunca lanza por un pedido raro: eso es justamente lo que la
// red de seguridad reporta.
const resolveOrderChannel = async (items, { transaction } = {}) => {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return reviewResult(FULFILLMENT_REVIEW_REASON.SIN_ITEMS);
  }

  const cache = {
    supplierProductSlug: new Map(),
    supplierSlug: new Map(),
    productSlug: new Map(),
  };

  const itemSlugs = [];
  for (const item of list) {
    itemSlugs.push(await resolveItemProviderSlug(item, cache));
  }

  const suppliersBySlug = await loadSuppliersBySlug(itemSlugs, { transaction });

  return decideChannel({ itemSlugs, suppliersBySlug });
};

module.exports = {
  decideChannel,
  loadSuppliersBySlug,
  resolveOrderChannel,
};
