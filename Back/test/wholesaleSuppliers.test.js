// Pruebas de la extraccion del mayorista declarado por el proveedor.
//
// `ownerNameFromRawData` es pura: no toca la base ni la red. MasterShop
// entrega el nombre del vendedor real en `productOwner.publicName`.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

const {
  ownerNameFromRawData,
} = require("../Services/catalog/wholesaleSuppliers.service.js");

test("ownerNameFromRawData lee productOwner.publicName y recorta espacios", () => {
  assert.equal(
    ownerNameFromRawData({ productOwner: { publicName: "  TULA STORE  " } }),
    "TULA STORE",
  );
});

test("ownerNameFromRawData devuelve cadena vacia si el proveedor no lo informa", () => {
  assert.equal(ownerNameFromRawData(null), "");
  assert.equal(ownerNameFromRawData({}), "");
  assert.equal(ownerNameFromRawData({ productOwner: {} }), "");
  assert.equal(ownerNameFromRawData({ productOwner: "TULA" }), "");
});

test("ownerNameFromRawData limita el nombre a 120 caracteres", () => {
  const name = ownerNameFromRawData({
    productOwner: { publicName: "x".repeat(200) },
  });
  assert.equal(name.length, 120);
});
