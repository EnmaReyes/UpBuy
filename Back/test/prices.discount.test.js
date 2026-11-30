const test = require("node:test");
const assert = require("node:assert/strict");

const {
  calcularDescuentoPorcentaje,
  aplicarDescuento,
  resolveProductPrice,
} = require("../Services/prices.js");

test("calcularDescuentoPorcentaje compara precio original con precio final", () => {
  assert.equal(calcularDescuentoPorcentaje(100, 75), 25);
  assert.equal(calcularDescuentoPorcentaje(200, 50), 75);
  assert.equal(calcularDescuentoPorcentaje(100, 0), 100);
  assert.equal(calcularDescuentoPorcentaje(100, 100), 0);
  assert.equal(calcularDescuentoPorcentaje(100, 120), 0);
});

test("calcularDescuentoPorcentaje no inventa descuento con datos invalidos", () => {
  assert.equal(calcularDescuentoPorcentaje(0, 0), 0);
  assert.equal(calcularDescuentoPorcentaje(null, 50), 0);
  assert.equal(calcularDescuentoPorcentaje(100, null), 0);
  assert.equal(calcularDescuentoPorcentaje("no", 50), 0);
  assert.equal(calcularDescuentoPorcentaje(100, -1), 0);
  assert.equal(calcularDescuentoPorcentaje(100, Number.NaN), 0);
});

test("aplicarDescuento devuelve el porcentaje real tras redondear COP", () => {
  assert.deepEqual(aplicarDescuento(3, 50), {
    precioOriginal: 3,
    precioFinal: 2,
    descuentoPorcentaje: 33,
    descuentoUnitario: 1,
  });
});

test("resolveProductPrice recalcula desde los precios y no confia en entrada manual", () => {
  // Cualquier valor previo no es autoridad: la forma publica siempre vuelve
  // a calcular el porcentaje desde los precios reales.
  assert.deepEqual(
    resolveProductPrice({ price: 80, compareAtPrice: 100 }),
    {
      precioOriginal: 100,
      precioFinal: 80,
      descuentoPorcentaje: 20,
      descuentoUnitario: 20,
    },
  );
  assert.equal(
    resolveProductPrice({ price: 100, compareAtPrice: 80 }).precioFinal,
    80,
  );
  assert.equal(
    resolveProductPrice({ price: 100, compareAtPrice: null }).descuentoPorcentaje,
    0,
  );
});
