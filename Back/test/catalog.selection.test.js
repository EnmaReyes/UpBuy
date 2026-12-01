// Seleccion de adaptadores que el cron de catalogo puede ejecutar.
//
// Regla: un proveedor configurado pero inactivo (dormido) no se sincroniza.
// Es la forma de apagar MasterShop o Venndelo sin borrar su integracion.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

const {
  selectRunnableAdapters,
} = require("../Services/catalog/catalogSelection.service.js");

const adapters = [
  { slug: "venndelo", configured: true },
  { slug: "mastershop", configured: true },
  { slug: "dropi", configured: false },
];

test("solo corre adaptadores activos y configurados", () => {
  const runnable = selectRunnableAdapters({
    adapters,
    activeSlugs: ["mastershop", "dropi"],
  });

  assert.deepEqual(
    runnable.map((adapter) => adapter.slug),
    ["mastershop"],
  );
});

test("un proveedor configurado pero inactivo no se ejecuta", () => {
  const runnable = selectRunnableAdapters({
    adapters,
    activeSlugs: [],
  });

  assert.deepEqual(runnable, []);
});

test("normaliza mayusculas y espacios en los slugs", () => {
  const runnable = selectRunnableAdapters({
    adapters,
    activeSlugs: ["  MASTERSHOP  "],
  });

  assert.deepEqual(
    runnable.map((adapter) => adapter.slug),
    ["mastershop"],
  );
});
