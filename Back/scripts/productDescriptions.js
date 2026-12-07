/**
 * scripts/productDescriptions.js
 *
 * Herramienta de dos pasos para revisar y actualizar las descripciones del
 * catalogo visible sin entrar al panel articulo por articulo.
 *
 *   Paso 1 (exportar el catalogo visible):
 *     node scripts/productDescriptions.js --export catalog.json
 *
 *   Paso 2 (aplicar las descripciones redactadas, en modo prueba):
 *     node scripts/productDescriptions.js --apply descriptions.json
 *
 *   Paso 3 (escribir de verdad, con respaldo previo):
 *     node scripts/productDescriptions.js --apply descriptions.json --write
 *
 * Reglas:
 *   - `--export` solo lee. Vuelca los productos publicados y activos con los
 *     datos necesarios para redactar (nombre, categoria, imagenes, precio,
 *     tallas, colores y la descripcion actual).
 *   - `--apply` NO escribe salvo que se pase `--write`. Antes de escribir
 *     guarda un respaldo con las descripciones anteriores en
 *     `scripts/backups/`.
 *   - Al actualizar, marca `manualOverrides.description = true` para que la
 *     sincronizacion del proveedor no sobrescriba el texto en el proximo sync.
 *   - El archivo de entrada acepta un arreglo de `{ id | sku, description }`
 *     o un objeto mapa `{ "<id o sku>": "descripcion" }`.
 *
 * La conexion usa DATABASE_URL del entorno (Back/.env o Back/.env.local). Para
 * Neon hay que definir DB_SSL=true; si no se define, el script lo asume en
 * esta corrida para no fallar contra una base gestionada.
 */
const fs = require("fs");
const path = require("path");
require("dotenv").config();
require("dotenv").config({
  path: path.join(__dirname, "..", ".env.local"),
  override: true,
});

// Neon exige SSL. Se asume activo si no se especifica lo contrario.
if (process.env.DB_SSL === undefined || process.env.DB_SSL === "") {
  process.env.DB_SSL = "true";
}

const { sequelize, Product, Category } = require("../DataBase/models/index.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("product.descriptions");

const BACKUP_DIR = path.join(__dirname, "backups");

const parseArgs = (argv) => {
  const args = { export: null, apply: null, write: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--export") args.export = argv[i + 1] || null;
    else if (token === "--apply") args.apply = argv[i + 1] || null;
    else if (token === "--write" || token === "--si") args.write = true;
  }
  return args;
};

// Acepta .json o .js (el .js permite escribir multilinea sin escapar saltos).
const readInput = (file) => {
  const abs = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  if (abs.toLowerCase().endsWith(".js")) {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    return require(abs);
  }
  return JSON.parse(fs.readFileSync(abs, "utf8"));
};

const writeJson = (file, data) => {
  const abs = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  return abs;
};

// Normaliza la entrada a una lista de { key, description }.
const normalizeEntries = (input) => {
  if (Array.isArray(input)) {
    return input.map((row) => ({
      key: String(row.id || row.sku || "").trim(),
      description: row.description,
    }));
  }
  if (input && typeof input === "object") {
    return Object.entries(input).map(([key, description]) => ({
      key: String(key).trim(),
      description,
    }));
  }
  throw new Error("El archivo de entrada no tiene el formato esperado");
};

const exportCatalog = async ({ file }) => {
  const products = await Product.findAll({
    where: { active: true, status: "active" },
    attributes: [
      "id",
      "sku",
      "slug",
      "name",
      "description",
      "price",
      "compareAtPrice",
      "stock",
      "provider",
      "sizes",
      "colors",
      "images",
      "manualOverrides",
    ],
    include: [
      { model: Category, as: "categories", attributes: ["name"], through: { attributes: [] } },
    ],
    order: [["createdAt", "ASC"]],
  });

  const rows = products.map((p) => ({
    id: p.id,
    sku: p.sku,
    slug: p.slug,
    name: p.name,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    stock: p.stock,
    provider: p.provider,
    categories: (p.categories || []).map((c) => c.name),
    sizes: p.sizes || [],
    colors: p.colors || [],
    images: p.images || [],
    descriptionOverridden: Boolean((p.manualOverrides || {}).description),
    description: p.description,
  }));

  const out = writeJson(file, rows);
  log.info("Catalogo visible exportado", { total: rows.length, file: out });
  return rows.length;
};

const applyDescriptions = async ({ file, write }) => {
  const raw = readInput(file);
  const entries = normalizeEntries(raw).filter((e) => e.key);
  if (entries.length === 0) {
    throw new Error("El archivo de entrada no contiene articulos");
  }

  const products = await Product.findAll({
    attributes: ["id", "sku", "name", "description", "manualOverrides"],
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const bySku = new Map(products.map((p) => [String(p.sku), p]));

  const plan = [];
  const missing = [];
  for (const entry of entries) {
    const product = byId.get(entry.key) || bySku.get(entry.key);
    if (!product) {
      missing.push(entry.key);
      continue;
    }
    const description =
      entry.description === null || entry.description === undefined
        ? null
        : String(entry.description).trim();
    if (!description) {
      missing.push(`${entry.key} (descripcion vacia)`);
      continue;
    }
    plan.push({ product, description });
  }

  if (missing.length > 0) {
    log.warn("Entradas sin producto o sin texto (se omiten)", { missing });
  }

  const preview = plan.map((row) => ({
    sku: row.product.sku,
    name: row.product.name,
    cambia: (row.product.description || "").trim() !== row.description,
    caracteresAntes: (row.product.description || "").length,
    caracteresDespues: row.description.length,
  }));

  if (!write) {
    log.info("Modo prueba: no se escribe nada. Usa --write para aplicar", {
      total: plan.length,
      preview,
    });
    return { updated: 0, planned: plan.length, dryRun: true };
  }

  // Respaldo con las descripciones anteriores antes de tocar la base.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupFile = path.join(BACKUP_DIR, `descriptions-${stamp}.json`);
  writeJson(
    backupFile,
    plan.map((row) => ({
      id: row.product.id,
      sku: row.product.sku,
      name: row.product.name,
      description: row.product.description,
      manualOverrides: row.product.manualOverrides || {},
    })),
  );
  log.info("Respaldo escrito", { file: backupFile, total: plan.length });

  let updated = 0;
  await sequelize.transaction(async (transaction) => {
    for (const row of plan) {
      const overrides = { ...(row.product.manualOverrides || {}) };
      overrides.description = true;
      await row.product.update(
        { description: row.description, manualOverrides: overrides },
        { transaction },
      );
      updated += 1;
    }
  });

  log.info("Descripciones actualizadas", { updated, backup: backupFile });
  return { updated, planned: plan.length, dryRun: false, backup: backupFile };
};

(async () => {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.export && !args.apply) {
      log.error(
        "Uso: --export <archivo.json> | --apply <archivo.json> [--write]",
      );
      process.exitCode = 1;
      return;
    }

    await sequelize.authenticate();

    if (args.export) {
      await exportCatalog({ file: args.export });
    } else {
      await applyDescriptions({ file: args.apply, write: args.write });
    }
  } catch (error) {
    log.error("Fallo la operacion", { message: error.message });
    process.exitCode = 1;
  } finally {
    await sequelize.close().catch(() => {});
  }
})();
