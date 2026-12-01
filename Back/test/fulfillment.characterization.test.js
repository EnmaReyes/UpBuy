// Caracterizacion del enrutamiento LEGADO (`resolveOrderProvider`).
//
// Desde la Fase 1 el cumplimiento usa `orderChannel.service.js` (Dropi manual
// es un canal valido). `resolveOrderProvider` sigue vivo solo para el flujo
// dormido de MasterShop, y estos tests fijan su contrato:
//   - Dropi/manual no es un canal soportado por ESTA funcion;
//   - un pedido mixto no elige proveedor por mayoria;
//   - un item sin proveedor bloquea el pedido completo;
//   - el supplierId congelado en el snapshot se ignora si el producto ya no
//     existe.
//
// No tocan la base: los items no traen ids, asi que el resolver cae al
// snapshot y no consulta SupplierProduct ni Product.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

const {
  SUPPORTED_PROVIDERS,
  resolveOrderProvider,
} = require("../Services/orders/providerRouting.service.js");

const item = (snapshot) => ({ productSnapshot: snapshot });

test("dropi todavia no es un proveedor integrado", () => {
  assert.equal(SUPPORTED_PROVIDERS.has("dropi"), false);
  assert.equal(SUPPORTED_PROVIDERS.has("mastershop"), true);
  assert.equal(SUPPORTED_PROVIDERS.has("venndelo"), true);
});

test("un pedido solo de dropi queda como proveedor no soportado", async () => {
  const routing = await resolveOrderProvider([item({ provider: "dropi" })]);

  assert.deepEqual(routing, {
    ok: false,
    reason: "proveedor_no_soportado",
    provider: "dropi",
  });
});

test("un pedido mixto no elige proveedor por mayoria", async () => {
  const routing = await resolveOrderProvider([
    item({ provider: "mastershop" }),
    item({ provider: "venndelo" }),
  ]);

  assert.equal(routing.ok, false);
  assert.equal(routing.reason, "pedido_mixto");
  assert.deepEqual([...routing.providers].sort(), ["mastershop", "venndelo"]);
});

test("un item sin proveedor bloquea el pedido completo", async () => {
  const routing = await resolveOrderProvider([item({})]);

  assert.equal(routing.ok, false);
  assert.equal(routing.reason, "item_sin_proveedor");
});

test("hoy se ignora el supplierId del snapshot si el producto ya no existe", async () => {
  // La Fase 1 debe leer supplierId del snapshot. Hoy solo mira
  // supplierProductId y provider, por eso el item queda sin proveedor.
  const routing = await resolveOrderProvider([
    item({ supplierId: "00000000-0000-0000-0000-000000000000" }),
  ]);

  assert.equal(routing.ok, false);
  assert.equal(routing.reason, "item_sin_proveedor");
});

test("un pedido sin items no se enruta", async () => {
  const routing = await resolveOrderProvider([]);

  assert.deepEqual(routing, { ok: false, reason: "sin_items" });
});
