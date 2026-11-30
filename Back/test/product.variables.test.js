// Variables de producto: tallas y colores.
// `normalizeColors` es puro; `normalizeSizes` vive en el alta manual, aqui se
// verifica la canonicalizacion de color compartida y que la talla exija una
// seleccion valida reutilizando `findExactVariation`.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { normalizeColors } = require("../Services/catalog/productIdentity.service.js");
const { findExactVariation } = require("../Services/catalog/variant.service.js");
const { normalizeAttributeValue } = require("../Utils/attributes.js");

test("normalizeColors: vacio -> []", () => {
  assert.deepEqual(normalizeColors(undefined), []);
  assert.deepEqual(normalizeColors(null), []);
  assert.deepEqual(normalizeColors([]), []);
});

test("normalizeColors: recorta, quita vacios y repetidos sin tildes ni mayusculas", () => {
  assert.deepEqual(
    normalizeColors(["Negro", "  blanco ", "", "Azul", "azul", "Verde", "NEGRO", "Ázul".normalize("NFD")]),
    ["Negro", "blanco", "Azul", "Verde"],
  );
});

test("normalizeColors: conserva texto original para mostrar", () => {
  assert.deepEqual(normalizeColors(["Verde Oliva", "rojo"]), ["Verde Oliva", "rojo"]);
});

test("normalizeColors: acota longitud y cantidad", () => {
  const long = normalizeColors(["x".repeat(100)]);
  assert.equal(long[0].length, 40);
  const many = normalizeColors(Array.from({ length: 80 }, (_, i) => `c${i}`));
  assert.equal(many.length, 50);
});

test("normalizeColors: no arreglo -> 400", () => {
  assert.throws(() => normalizeColors("rojo"), (err) => err.status === 400 || err.statusCode === 400);
});

test("normalizeAttributeValue: compara sin tildes ni mayusculas", () => {
  assert.equal(normalizeAttributeValue("Azúl"), normalizeAttributeValue("AZUL"));
});

test("findExactVariation: color+talla resuelve UNA variante; ambiguo no elige la primera", () => {
  const variations = [
    { id: "1", attributes: { size: "M", color: "Negro" } },
    { id: "2", attributes: { size: "M", color: "Negro" } },
  ];
  const ambiguo = findExactVariation(variations, { size: "M", color: "Negro" });
  assert.equal(ambiguo.status, "ambiguo");
  const ok = findExactVariation(variations.slice(0, 1), { size: "M", color: "negro" });
  assert.equal(ok.status, "ok");
  assert.equal(ok.variation.id, "1");
});
