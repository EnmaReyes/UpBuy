// Seleccion de proveedores de catalogo que el cron puede ejecutar.
//
// Un proveedor puede estar CONFIGURADO (credenciales presentes) y a la vez
// INACTIVO (dormido). El cron de catalogo solo debe correr los activos:
// desactivar la fila `suppliers` es la forma de apagar una integracion sin
// borrar codigo. La sincronizacion manual desde el panel queda igual.
const { Supplier } = require("../../DataBase/models/index.js");

const normalizeSlug = (value) => String(value || "").trim().toLowerCase();

// Puro: no toca la base. Recibe la lista de adaptadores y los slugs activos.
const selectRunnableAdapters = ({ adapters = [], activeSlugs = [] } = {}) => {
  const active = new Set(
    (Array.isArray(activeSlugs) ? activeSlugs : [])
      .map(normalizeSlug)
      .filter(Boolean),
  );

  return (Array.isArray(adapters) ? adapters : []).filter(
    (adapter) => adapter?.configured && active.has(normalizeSlug(adapter.slug)),
  );
};

const listActiveSupplierSlugs = async () => {
  const rows = await Supplier.findAll({
    where: { isActive: true },
    attributes: ["slug"],
    raw: true,
  });

  return rows.map((row) => normalizeSlug(row.slug)).filter(Boolean);
};

module.exports = {
  normalizeSlug,
  selectRunnableAdapters,
  listActiveSupplierSlugs,
};
