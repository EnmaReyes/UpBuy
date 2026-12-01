// Resolucion del canal de cumplimiento de un pedido (fase 1).
//
// Regla central: la venta NUNCA se bloquea. Si el pedido mezcla proveedores,
// tiene un item sin proveedor o usa un proveedor inactivo/dormido, se crea
// igual y queda en `needs_review`.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

const {
  decideChannel,
} = require("../Services/orders/orderChannel.service.js");
const { calculateNetProfit } = require("../Services/orderService.js");

const supplier = (overrides = {}) => ({
  id: overrides.id || "11111111-1111-1111-1111-111111111111",
  slug: overrides.slug || "dropi",
  isActive: overrides.isActive ?? true,
  ordersMode: overrides.ordersMode || "manual",
  ...overrides,
});

const mapOf = (...suppliers) =>
  new Map(suppliers.map((item) => [item.slug, item]));

test("un pedido de Dropi se resuelve como cumplimiento manual", () => {
  const result = decideChannel({
    itemSlugs: ["dropi", "dropi"],
    suppliersBySlug: mapOf(supplier({ slug: "dropi" })),
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, "manual");
  assert.equal(result.needsReview, false);
  assert.equal(result.provider, "dropi");
});

test("un pedido de MasterShop activo se resuelve como mastershop", () => {
  const result = decideChannel({
    itemSlugs: ["mastershop"],
    suppliersBySlug: mapOf(
      supplier({ slug: "mastershop", ordersMode: "mastershop" }),
    ),
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, "mastershop");
});

test("un pedido mixto no bloquea: queda en revision", () => {
  const result = decideChannel({
    itemSlugs: ["dropi", "mastershop"],
    suppliersBySlug: mapOf(
      supplier({ slug: "dropi" }),
      supplier({ slug: "mastershop", ordersMode: "mastershop" }),
    ),
  });

  assert.equal(result.ok, false);
  assert.equal(result.mode, "unresolved");
  assert.equal(result.needsReview, true);
  assert.equal(result.reason, "pedido_mixto");
  assert.deepEqual(result.providers.sort(), ["dropi", "mastershop"]);
});

test("un item sin proveedor queda en revision", () => {
  const result = decideChannel({
    itemSlugs: ["dropi", null],
    suppliersBySlug: mapOf(supplier()),
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "item_sin_proveedor");
});

test("un pedido sin items queda en revision", () => {
  const result = decideChannel({ itemSlugs: [], suppliersBySlug: new Map() });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "sin_items");
});

test("un proveedor desconocido queda en revision", () => {
  const result = decideChannel({
    itemSlugs: ["proveedor-fantasma"],
    suppliersBySlug: new Map(),
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "proveedor_desconocido");
});

test("un proveedor inactivo queda en revision", () => {
  const result = decideChannel({
    itemSlugs: ["mastershop"],
    suppliersBySlug: mapOf(
      supplier({ slug: "mastershop", ordersMode: "mastershop", isActive: false }),
    ),
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "proveedor_inactivo");
  assert.equal(result.supplierId, "11111111-1111-1111-1111-111111111111");
});

test("un proveedor dormido queda en revision", () => {
  const result = decideChannel({
    itemSlugs: ["venndelo"],
    suppliersBySlug: mapOf(
      supplier({ slug: "venndelo", ordersMode: "dormant" }),
    ),
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "proveedor_sin_canal");
});

test("los slugs se normalizan antes de comparar", () => {
  const result = decideChannel({
    itemSlugs: ["  DROPI  "],
    suppliersBySlug: mapOf(supplier({ slug: "dropi" })),
  });

  assert.equal(result.ok, true);
  assert.equal(result.mode, "manual");
});

// ---------------------------------------------------------------------------
// Envio del proveedor (formula B) en la utilidad
// ---------------------------------------------------------------------------

test("netProfit resta el envio que cobra el proveedor", () => {
  const net = calculateNetProfit({
    subtotal: 100000,
    shippingCost: 10000,
    providerCost: 60000,
    providerShippingCost: 10000,
    gatewayFee: 3000,
    providerFee: 0,
  });

  // 110000 - 60000 - 10000 - 3000
  assert.equal(net, 37000);
});

test("netProfit sin envio del proveedor conserva el calculo anterior", () => {
  const net = calculateNetProfit({
    subtotal: 100000,
    shippingCost: 10000,
    providerCost: 60000,
    gatewayFee: 3000,
  });

  assert.equal(net, 47000);
});
