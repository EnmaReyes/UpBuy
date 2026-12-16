/**
 * scripts/normalizeImageUrls.js
 *
 * Corrige las URLs de imagen guardadas con enlaces de Google Drive atados a la
 * sesion del admin (`lh3.google.com/u/0/d/<id>=w...-iv1?auditContext=...`).
 * Esos enlaces devuelven HTML en vez de imagen a un visitante sin cookies de
 * Google, por lo que Safari/iOS y Edge no los pintan. Se reescriben a la URL
 * publica estable (`lh3.googleusercontent.com/d/<id>=w1600`).
 *
 * Revisa:
 *   - `products.images` (cache JSON que usa la tienda publica)
 *   - `product_images.url` (galeria del admin)
 *   - `order_items."imageUrl"` (foto congelada en pedidos historicos)
 *
 * Es idempotente: una segunda ejecucion no encuentra nada que cambiar.
 *
 * Uso:
 *   node scripts/normalizeImageUrls.js --dry-run
 *   node scripts/normalizeImageUrls.js
 *   npm run db:normalize-images -- --simular
 */
const path = require("path");
require("dotenv").config();
require("dotenv").config({
  path: path.join(__dirname, "..", ".env.local"),
  override: true,
});

const { Op } = require("sequelize");
const {
  sequelize,
  Product,
  ProductImage,
  OrderItem,
} = require("../DataBase/models/index.js");
const { normalizeImageUrl } = require("../Utils/imageUrls.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("normalize.images");

const parseArgs = (argv) => ({
  dryRun: argv.includes("--dry-run") || argv.includes("--simular"),
});

const normalizeList = (list) => {
  if (!Array.isArray(list)) return [];
  return list.map((image) => {
    const raw = typeof image === "string" ? image : image?.url;
    return normalizeImageUrl(raw);
  });
};

const sameList = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

const normalizeImages = async ({ dryRun }) => {
  const products = await Product.findAll({
    attributes: ["id", "sku", "images"],
    raw: false,
  });

  const productPlan = [];
  for (const product of products) {
    const current = Array.isArray(product.images) ? product.images : [];
    const next = normalizeList(current);
    if (next.length !== current.length || !sameList(current, next)) {
      productPlan.push({ id: product.id, sku: product.sku, from: current, to: next });
    }
  }

  const galleryRows = await ProductImage.findAll({
    where: { url: { [Op.iLike]: "%google%" } },
    attributes: ["id", "productId", "url"],
  });
  const galleryPlan = [];
  for (const row of galleryRows) {
    const next = normalizeImageUrl(row.url);
    if (next && next !== row.url) {
      galleryPlan.push({ id: row.id, before: row.url, after: next });
    }
  }

  const orderRows = await OrderItem.findAll({
    where: { imageUrl: { [Op.iLike]: "%google%" } },
    attributes: ["id", "imageUrl"],
  });
  const orderPlan = [];
  for (const row of orderRows) {
    const next = normalizeImageUrl(row.imageUrl);
    if (next && next !== row.imageUrl) {
      orderPlan.push({ id: row.id, before: row.imageUrl, after: next });
    }
  }

  const summary = {
    dryRun,
    products: productPlan.length,
    productImages: galleryPlan.length,
    orderItems: orderPlan.length,
  };

  if (dryRun) {
    log.info("Simulacion: no se escribe nada", {
      ...summary,
      sampleProducts: productPlan.slice(0, 5).map((row) => row.sku),
    });
    return summary;
  }

  await sequelize.transaction(async (transaction) => {
    for (const row of productPlan) {
      await Product.update(
        { images: row.to },
        { where: { id: row.id }, transaction, silent: true },
      );
    }
    for (const row of galleryPlan) {
      await ProductImage.update(
        { url: row.after },
        { where: { id: row.id }, transaction, silent: true },
      );
    }
    for (const row of orderPlan) {
      await OrderItem.update(
        { imageUrl: row.after },
        { where: { id: row.id }, transaction, silent: true },
      );
    }
  });

  log.info("URLs de imagen normalizadas", summary);
  return summary;
};

(async () => {
  try {
    const options = parseArgs(process.argv.slice(2));
    await sequelize.authenticate();
    await normalizeImages(options);
  } catch (error) {
    log.error("No se pudieron normalizar las URLs de imagen", {
      message: error.message,
    });
    process.exitCode = 1;
  } finally {
    await sequelize.close().catch(() => {});
  }
})();
