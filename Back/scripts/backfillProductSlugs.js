/**
 * scripts/backfillProductSlugs.js
 *
 * Rellena el `slug` publico de los productos que quedaron sin el. Hasta ahora
 * el alta manual permitia crear un producto visible con `slug = null`, lo que
 * dejaba su tarjeta apuntando a /productos en lugar de /producto/[slug].
 *
 * Es idempotente:
 *   - Solo toca productos con `slug` nulo o vacio.
 *   - Nunca cambia un slug existente (no rompe enlaces publicados).
 *   - Si dos productos generan la misma base, agrega un sufijo numerico.
 *
 * Uso:
 *   node scripts/backfillProductSlugs.js
 *   node scripts/backfillProductSlugs.js --dry-run
 *
 * Nota: npm se queda con `--dry-run` al usar `npm run ... -- --dry-run`.
 * Para simular sin escribir, ejecuta el script con node directamente o usa
 * `--simular`.
 */
const path = require("path");
require("dotenv").config();
require("dotenv").config({
  path: path.join(__dirname, "..", ".env.local"),
  override: true,
});

const { Op } = require("sequelize");
const { sequelize, Product } = require("../DataBase/models/index.js");
const { buildProductSlug } = require(
  "../Services/catalog/productIdentity.service.js",
);
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("backfill.slugs");

const parseArgs = (argv) => ({
  dryRun: argv.includes("--dry-run") || argv.includes("--simular"),
});

// Devuelve un slug libre dentro de `taken`, agregando sufijo si hace falta.
const nextAvailableSlug = (name, sku, taken) => {
  const base = buildProductSlug(name, String(sku || "").toLowerCase()) || "producto";
  let candidate = base;
  let attempt = 1;
  while (attempt <= 1000) {
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
    attempt += 1;
    candidate = `${base}-${attempt}`;
  }
  throw new Error(`No se pudo generar un slug unico para el SKU ${sku}`);
};

const backfill = async ({ dryRun }) => {
  // Todos los slugs ocupados (incluye los que ya estan bien).
  const used = await Product.findAll({ attributes: ["slug"], raw: true });
  const taken = new Set(
    used.map((row) => row.slug).filter((slug) => Boolean(slug)),
  );

  const missing = await Product.findAll({
    where: {
      [Op.or]: [{ slug: null }, { slug: "" }],
    },
    attributes: ["id", "sku", "name", "slug"],
    order: [["createdAt", "ASC"]],
  });

  if (missing.length === 0) {
    log.info("No hay productos sin slug: nada que hacer");
    return { updated: 0, skipped: 0, dryRun };
  }

  const plan = missing.map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    slug: nextAvailableSlug(product.name, product.sku, taken),
  }));

  if (dryRun) {
    log.info("Dry run: no se escribe nada", { total: plan.length, plan });
    return { updated: 0, skipped: missing.length, dryRun };
  }

  await sequelize.transaction(async (transaction) => {
    for (const row of plan) {
      await Product.update(
        { slug: row.slug },
        { where: { id: row.id }, transaction },
      );
    }
  });

  log.info("Slugs publicos rellenados", {
    updated: plan.length,
    products: plan.map((row) => ({ sku: row.sku, slug: row.slug })),
  });

  return { updated: plan.length, skipped: 0, dryRun };
};

(async () => {
  try {
    const options = parseArgs(process.argv.slice(2));
    await sequelize.authenticate();
    await backfill(options);
  } catch (error) {
    log.error("No se pudieron rellenar los slugs", { message: error.message });
    process.exitCode = 1;
  } finally {
    await sequelize.close().catch(() => {});
  }
})();