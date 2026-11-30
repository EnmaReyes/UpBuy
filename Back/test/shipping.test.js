// Pruebas de la politica de envio: nacional plana, por subtotal.

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateShipping,
  MIN_FREE_THRESHOLD,
  STANDARD_SHIPPING,
} = require("../Services/shippingService.js");

test("envio gratis a partir de 120.000 COP", () => {
  const casos = [
    { subtotal: 0, expectedCost: 30000, expectedFree: false, expectedRemaining: 120000 },
    { subtotal: 50000, expectedCost: 30000, expectedFree: false, expectedRemaining: 70000 },
    { subtotal: 119999, expectedCost: 30000, expectedFree: false, expectedRemaining: 1 },
    { subtotal: 120000, expectedCost: 0, expectedFree: true, expectedRemaining: 0 },
    { subtotal: 150000, expectedCost: 0, expectedFree: true, expectedRemaining: 0 },
  ];

  for (const caso of casos) {
    const result = calculateShipping(caso.subtotal);
    assert.equal(result.shippingCost, caso.expectedCost, `subtotal ${caso.subtotal}`);
    assert.equal(result.shippingFree, caso.expectedFree, `subtotal ${caso.subtotal}`);
    assert.equal(result.remaining, caso.expectedRemaining, `subtotal ${caso.subtotal}`);
  }
});

test("el umbral y la tarifa son los publicados al cliente", () => {
  assert.equal(MIN_FREE_THRESHOLD, 120000);
  assert.equal(STANDARD_SHIPPING, 30000);
});

test("un subtotal invalido se rechaza con 400", () => {
  for (const subtotal of [-1, Number.NaN, Number.POSITIVE_INFINITY, "nada"]) {
    assert.throws(
      () => calculateShipping(subtotal),
      (error) => error.status === 400,
      `subtotal ${String(subtotal)}`,
    );
  }
});

test("un subtotal decimal se redondea a pesos enteros", () => {
  const result = calculateShipping(50000.4);
  assert.equal(result.shippingCost, STANDARD_SHIPPING);
  assert.equal(result.remaining, MIN_FREE_THRESHOLD - 50000);
});
