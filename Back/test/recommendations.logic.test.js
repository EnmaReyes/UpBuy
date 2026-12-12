// Pruebas de la logica pura del motor de recomendaciones del carrito.
process.env.UPBUY_SKIP_DOTENV = "1";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  sanitizeIds,
  pickDominantWholesaleSupplier,
} = require("../Services/catalog/recommendations.logic.js");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

test("sanitizeIds acepta arreglo y cadena, descarta invalidos y duplicados", () => {
  assert.deepEqual(sanitizeIds([A, A, "no-es-uuid", B]), [A, B]);
  assert.deepEqual(sanitizeIds(`${A},${B}, ${C}`), [A, B, C]);
  assert.deepEqual(sanitizeIds(""), []);
});

test("sanitizeIds corta en 20 ids", () => {
  const many = Array.from({ length: 30 }, (_, index) => {
    const hex = (index + 1).toString(16).padStart(8, "0");
    return `${hex}-0000-4000-8000-000000000000`;
  });
  assert.equal(sanitizeIds(many).length, 20);
});

test("pickDominantWholesaleSupplier elige el mayorista con mas lineas", () => {
  const result = pickDominantWholesaleSupplier([
    { wholesaleSupplierId: A },
    { wholesaleSupplierId: A },
    { wholesaleSupplierId: B },
    { wholesaleSupplierId: null },
  ]);
  assert.equal(result.dominant, A);
  assert.equal(result.supplierCount, 2);
});

test("pickDominantWholesaleSupplier resuelve empates de forma estable", () => {
  const result = pickDominantWholesaleSupplier([
    { wholesaleSupplierId: B },
    { wholesaleSupplierId: A },
  ]);
  assert.equal(result.dominant, A);
});

test("pickDominantWholesaleSupplier sin mayoristas devuelve null", () => {
  const result = pickDominantWholesaleSupplier([
    { wholesaleSupplierId: null },
    {},
  ]);
  assert.equal(result.dominant, null);
  assert.equal(result.supplierCount, 0);
});
