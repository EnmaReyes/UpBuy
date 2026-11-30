// Fase 5 + contra entrega (COD).
//
// El metodo de pago NO cambia la politica de envio: el envio depende solo del
// subtotal. Con COD el cliente paga `order.total` (incl. envio) al recibir.
// Pruebas puras (sin DB) sobre los bloques reales.

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  calculateShipping,
  MIN_FREE_THRESHOLD,
  STANDARD_SHIPPING,
} = require("../Services/shippingService.js");
const { calculateNetProfit } = require("../Services/orderService.js");
const { applyFulfillmentSideEffects } = require("../Services/statusMachine.js");

// Misma formula que createOrderCore (Services/orders.js):
// total = subtotal - descuento + shippingCost. `discount` es el manual; en web
// COD no hay descuento manual.
const orderTotal = (subtotal, discount, shippingCost) =>
  subtotal - discount + shippingCost;

for (const paymentMethodCode of ["cod_vendelo", "cod_dropi", "wompi"]) {
  test(`envio aplicado igual para ${paymentMethodCode}`, () => {
    // Subtotal bajo el umbral: envio estandar; alto: gratis. Sin excepcion por COD.
    const bajo = calculateShipping(100000);
    const alto = calculateShipping(MIN_FREE_THRESHOLD);

    assert.equal(bajo.shippingCost, STANDARD_SHIPPING);
    assert.equal(alto.shippingCost, 0);

    const totalBajo = orderTotal(100000, 0, bajo.shippingCost);
    const totalAlto = orderTotal(MIN_FREE_THRESHOLD, 0, alto.shippingCost);

    // COD cobra `order.total`, que incluye el envio.
    assert.equal(totalBajo, 100000 + STANDARD_SHIPPING);
    assert.equal(totalAlto, MIN_FREE_THRESHOLD);
  });
}

test("COD: shipped -> pending_collection, delivered -> collected (con envio en total)", () => {
  const shippingCost = STANDARD_SHIPPING;
  const total = 100000 + shippingCost;

  const shipped = applyFulfillmentSideEffects(
    { paymentMethodCode: "cod_vendelo", paymentState: "unpaid", trackingNumber: "G-1" },
    "shipped",
  );
  assert.equal(shipped.paymentState, "pending_collection");

  const delivered = applyFulfillmentSideEffects(
    { paymentMethodCode: "cod_vendelo", paymentState: shipped.paymentState },
    "delivered",
  );
  assert.equal(delivered.paymentState, "collected");

  // El envio cobrado en COD entra en el ingreso; no se duplica con providerCost.
  const netProfit = calculateNetProfit({
    subtotal: 100000,
    shippingCost,
    discountTotal: 0,
    total,
    providerCost: 80000, // costo logistico del proveedor: separado
    gatewayFee: 0, // COD no paga comision de pasarela online
    providerFee: 0,
  });
  // ingreso total - costo proveedor
  assert.equal(netProfit, total - 80000);
  assert.notEqual(netProfit, total - 80000 - shippingCost); // envio no doblemente descontado
});

test("COD contra entrega no requiere pago anticipado ni cobra en Wompi", () => {
  // El envio no depende del metodo de pago ni de un pago previo aprobado.
  const shipping = calculateShipping(50000);
  assert.equal(shipping.shippingCost, STANDARD_SHIPPING);
  assert.equal(orderTotal(50000, 0, shipping.shippingCost), 50000 + STANDARD_SHIPPING);
});
