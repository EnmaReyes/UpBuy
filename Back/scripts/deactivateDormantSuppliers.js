// Apaga proveedores que quedan dormidos (Fase 0 de docs/CUMPLIMIENTO.md).
//
// Uso (desde Back/):
//   node scripts/deactivateDormantSuppliers.js
//   node scripts/deactivateDormantSuppliers.js --apply
//   node scripts/deactivateDormantSuppliers.js --apply --clear-credentials
//   node scripts/deactivateDormantSuppliers.js --slugs=mastershop,venndelo --apply
//   node scripts/deactivateDormantSuppliers.js --slugs=mastershop --activate --apply
//
// Sin --apply solo muestra lo que haria. No borra productos ni pedidos.
// Con --activate vuelve a encender los proveedores indicados (reactivar la
// integracion despues de haberla apagado momentaneamente).
//
// Desactivar la fila `suppliers` apaga el cron de catalogo (ver
// Services/catalog/catalogSelection.service.js). Las credenciales de entorno
// (MASTERSHOP_*, VENNDELO_*) se retiran aparte en Vercel y en .env.local:
// este script solo puede borrar las credenciales persistidas en la base.

const path = require("path");
// UPBUY_SKIP_DOTENV=1 permite apuntar a otra base (p. ej. la de produccion)
// pasando DATABASE_URL en el entorno, sin que .env.local lo sobrescriba.
if (process.env.UPBUY_SKIP_DOTENV !== "1") {
  require("dotenv").config();
  require("dotenv").config({
    path: path.join(__dirname, "..", ".env.local"),
    override: true,
  });
}

const { Op } = require("sequelize");
const { sequelize } = require("../DataBase/db.js");
const {
  Supplier,
  SupplierCredential,
} = require("../DataBase/models/index.js");

const DEFAULT_SLUGS = ["mastershop", "venndelo"];

const parseArgs = (argv) => {
  const args = {};
  for (const item of argv) {
    if (!item.startsWith("--")) continue;
    const [key, ...rest] = item.slice(2).split("=");
    args[key] = rest.length ? rest.join("=") : true;
  }
  return args;
};

const run = async () => {
  const args = parseArgs(process.argv.slice(2));
  const apply = Boolean(args.apply);
  const activate = Boolean(args.activate);
  const clearCredentials = Boolean(args["clear-credentials"]);
  const slugs = String(args.slugs || DEFAULT_SLUGS.join(","))
    .split(",")
    .map((slug) => slug.trim().toLowerCase())
    .filter(Boolean);

  if (slugs.length === 0) {
    console.log("No hay slugs para desactivar.");
    return;
  }

  await sequelize.authenticate();

  const suppliers = await Supplier.findAll({
    where: { slug: { [Op.in]: slugs } },
    attributes: ["id", "slug", "name", "isActive"],
    order: [["slug", "ASC"]],
  });

  if (suppliers.length === 0) {
    console.log(
      `No existe ninguno de los proveedores: ${slugs.join(", ")}.`,
    );
    return;
  }

  const missing = slugs.filter(
    (slug) => !suppliers.some((supplier) => supplier.slug === slug),
  );

  console.log(
    `Modo: ${apply ? "APLICAR" : "simulacion (usa --apply para escribir)"}; accion: ${activate ? "activar" : "desactivar"}`,
  );

  for (const supplier of suppliers) {
    const credentials = await SupplierCredential.count({
      where: { supplierId: supplier.id },
    });
    console.log(
      `- ${supplier.slug} (${supplier.name}): isActive=${supplier.isActive}; credenciales=${credentials}`,
    );
  }

  if (missing.length > 0) {
    console.log(`Aviso: no existen en la base: ${missing.join(", ")}.`);
  }

  if (!apply) {
    console.log("No se cambio nada. Ejecuta de nuevo con --apply.");
    return;
  }

  const [updated] = await Supplier.update(
    { isActive: activate },
    { where: { slug: { [Op.in]: slugs } } },
  );
  console.log(
    activate
      ? `Proveedores activados: ${updated}.`
      : `Proveedores desactivados: ${updated}.`,
  );

  if (activate) {
    console.log("Credenciales intactas (no aplica a la activacion).");
    return;
  }

  if (clearCredentials) {
    const ids = suppliers.map((supplier) => supplier.id);
    const deleted = await SupplierCredential.destroy({
      where: { supplierId: { [Op.in]: ids } },
    });
    console.log(`Credenciales borradas: ${deleted}.`);
    console.log(
      "Recuerda retirar MASTERSHOP_* y VENNDELO_* de Vercel y de .env.local.",
    );
  } else {
    console.log(
      "Credenciales intactas. Usa --clear-credentials para borrarlas.",
    );
  }
};

run()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error("Error:", error.message);
    await sequelize.close().catch(() => {});
    process.exitCode = 1;
  });
