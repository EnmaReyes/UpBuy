// Acciones administrativas del catalogo UPBUY: visibilidad, lotes e imagenes.
//
// La logica de decision vive en visibility.service (puro). Este servicio solo
// resuelve filas, valida entradas y aplica el plan en la base.
const {
  sequelize,
  Product,
  Category,
  ProductImage,
  Supplier,
  SupplierProduct,
  SupplierProductAsset,
  AuditLog,
} = require("../../DataBase/models/index.js");
const {
  PRODUCT_STATUS,
  PRODUCT_STATUS_VALUES,
  PRODUCT_BULK_ACTION,
  PRODUCT_PROVIDER_VALUES,
} = require("../../DataBase/models/enums.js");
const { buildBulkPlan } = require("./visibility.service.js");
const { rebuildProductImages } = require("./catalogSync.service.js");
const catalogQuery = require("./catalogQuery.service.js");
const HttpError = require("../../Utils/HttpError.js");
const { createLogger } = require("../../Utils/logger.js");
const { normalizePromotionVideos } = require("../../Utils/promotionVideos.js");
const {
  normalizeImageUrl,
  verifyImageUrl,
} = require("../../Utils/imageUrls.js");
const { isTest } = require("../../config.js");
const {
  normalizeProductSlug,
  normalizeColors,
  normalizeSourceUrl,
  buildProductSlug,
} = require("./productIdentity.service.js");
const { RESTORE_FIELDS } = require("./productOwnership.service.js");
const {
  resolveWholesaleSupplierId,
} = require("./wholesaleSuppliers.service.js");

const log = createLogger("catalogAdmin");

const MAX_IMAGES = 8;

// Alias local: alta y edicion comparten la misma definicion canonica de slug.
const normalizeSlug = normalizeProductSlug;

// Normaliza la lista de imagenes del alta. Acepta strings o `{ url }`.
const normalizeCreateImages = (images) => {
  if (images === undefined || images === null) return [];
  if (!Array.isArray(images)) {
    throw new HttpError(400, "images debe ser un arreglo");
  }
  if (images.length > MAX_IMAGES) {
    throw new HttpError(400, `Maximo ${MAX_IMAGES} imagenes por producto`);
  }

  const seen = new Set();
  const result = [];
  for (const entry of images) {
    const raw = typeof entry === "string" ? entry : entry?.url;
    const url = normalizeImageUrl(raw);
    if (!url) throw new HttpError(400, "Cada imagen necesita una URL");

    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new HttpError(400, "La URL de la imagen no es valida");
    }
    if (parsed.protocol !== "https:") {
      throw new HttpError(400, "Las imagenes deben usar https");
    }
    if (seen.has(url)) continue;
    seen.add(url);
    result.push(url);
  }
  return result;
};

// Traduce el fallo de verificacion de una URL a un mensaje claro para el
// panel. Google Drive suele fallar cuando el archivo no es publico o cuando
// el admin copio una URL de su propia sesion.
const describeImageFailure = (url, result) => {
  const reason = String(result?.reason || "");
  if (reason === "not_image") {
    return `La imagen ${url} no es publica: el enlace devuelve una pagina en vez de una imagen. Si es de Google Drive, comparte el archivo como "Cualquier persona con el enlace".`;
  }
  if (reason.startsWith("http_")) {
    const status = reason.slice("http_".length);
    return `No se pudo cargar la imagen ${url} (respondio ${status}). Verifica que el enlace sea publico y que el archivo exista.`;
  }
  if (reason === "too_large") {
    return `La imagen ${url} es demasiado pesada (maximo 15 MB).`;
  }
  if (reason === "timeout") {
    return `La imagen ${url} tardo demasiado en responder. Intenta con un enlace mas ligero o de otro host.`;
  }
  return `No se pudo verificar la imagen ${url}. Usa un enlace https publico que apunte directo a una imagen.`;
};

// Antes de guardar se comprueba que cada URL entregue una imagen publica.
// En pruebas se omite para no depender de la red.
const assertVerifiedImages = async (urls) => {
  if (isTest) return;
  const list = [...new Set(urls.filter(Boolean))];
  if (list.length === 0) return;

  const results = await Promise.all(list.map((url) => verifyImageUrl(url)));
  const failedIndex = results.findIndex((result) => !result.ok);
  if (failedIndex >= 0) {
    throw new HttpError(
      400,
      describeImageFailure(list[failedIndex], results[failedIndex]),
    );
  }
};

const toInt = (value, fallback = 0) => {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? parsed : fallback;
};

// Moneda ISO de 3 letras. Si llega algo invalido se usa COP: nunca se guarda
// un codigo a medias en la columna CHAR(3).
const CURRENCY_CODE = /^[A-Z]{3}$/;
const normalizeCurrency = (value) => {
  const code = String(value || "COP").trim().toUpperCase();
  return CURRENCY_CODE.test(code) ? code : "COP";
};

// Tallas: lista corta, sin vacios ni repetidos, cada una acotada al ancho util
// de la ficha publica.
const MAX_SIZES = 50;
const normalizeSizes = (sizes) => {
  if (sizes === undefined || sizes === null) return [];
  if (!Array.isArray(sizes)) {
    throw new HttpError(400, "sizes debe ser un arreglo");
  }
  const seen = new Set();
  const result = [];
  for (const raw of sizes) {
    const size = String(raw ?? "").trim();
    if (!size || seen.has(size)) continue;
    seen.add(size);
    result.push(size.slice(0, 40));
    if (result.length >= MAX_SIZES) break;
  }
  return result;
};

// Genera un slug publico unico cuando el admin no lo escribe. Parte del nombre
// y del SKU (unico por definicion) y agrega un sufijo numerico si aun asi
// colisiona. Es la misma idea que usa el sync del proveedor: ningun producto
// publicado queda sin URL de detalle.
const buildAvailableSlug = async (name, seed) => {
  const base = buildProductSlug(name, String(seed || "").toLowerCase()) || "producto";
  let candidate = base;
  let attempt = 1;
  // Tope defensivo: no se consulta la base en un bucle sin fin.
  while (attempt <= 50) {
    const taken = await Product.findOne({
      where: { slug: candidate },
      attributes: ["id"],
    });
    if (!taken) return candidate;
    attempt += 1;
    candidate = `${base}-${attempt}`;
  }
  throw new HttpError(
    409,
    "No se pudo generar una URL publica unica para el producto",
  );
};

// Prefijo del SKU publico por proveedor. Dropi -> DROP, Venndelo -> VEN,
// MasterShop -> MS. Un proveedor sin alias usa su slug en mayusculas (max. 6).
const PROVIDER_SKU_PREFIX = {
  manual: "UPBUY",
  upbuy: "UPBUY",
  dropi: "DROP",
  venndelo: "VEN",
  mastershop: "MS",
};

const providerSkuPrefix = (provider) => {
  const slug = String(provider || "").trim().toLowerCase();
  if (PROVIDER_SKU_PREFIX[slug]) return PROVIDER_SKU_PREFIX[slug];
  const clean = slug.replace(/[^a-z0-9]/g, "").toUpperCase();
  return clean ? clean.slice(0, 6) : "UPBUY";
};

// Limpia el id del proveedor para que quepa en el SKU (sin espacios ni signos
// raros). Se conserva el valor original en `providerSku`.
const cleanSkuPart = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^A-Za-z0-9._-]/g, "")
    .slice(0, 80);

// SKU a partir del proveedor + su id: `DROP-2165090`. Devuelve null cuando
// falta el proveedor real o el id; en ese caso se usa la secuencia UPBUY-###.
const buildProviderBasedSku = (provider, providerSku) => {
  const id = cleanSkuPart(providerSku).toUpperCase();
  if (!id) return null;
  const prefix = providerSkuPrefix(provider);
  if (prefix === "UPBUY") return null;
  return `${prefix}-${id}`.slice(0, 100);
};

// Siguiente numero de la secuencia del SKU por defecto (UPBUY-001, 002...).
const nextDefaultProductSku = async () => {
  try {
    const [rows] = await sequelize.query(
      "SELECT nextval('product_sku_seq') AS n",
    );
    const n = Number(rows?.[0]?.n) || 1;
    return `UPBUY-${String(n).padStart(3, "0")}`;
  } catch (error) {
    // Respaldo si la secuencia aun no existe (migracion sin aplicar).
    const [rows] = await sequelize.query(
      `SELECT COALESCE(MAX((substring(sku from 7))::int), 0) AS max
         FROM products
        WHERE sku ~ '^UPBUY-[0-9]+$'`,
    );
    const n = (Number(rows?.[0]?.max) || 0) + 1;
    return `UPBUY-${String(n).padStart(3, "0")}`;
  }
};

// Garantiza que el SKU generado no choque con uno existente (sufijo -2, -3...).
const nextAvailableSku = async (base) => {
  let candidate = base;
  let attempt = 1;
  while (attempt <= 50) {
    const taken = await Product.findOne({
      where: { sku: candidate },
      attributes: ["id"],
    });
    if (!taken) return candidate;
    attempt += 1;
    candidate = `${base}-${attempt}`.slice(0, 100);
  }
  throw new HttpError(409, "No se pudo generar un SKU unico para el producto");
};

// SKU final del alta manual:
//   - el que escriba el admin, si viene y esta libre;
//   - PREFIX-ID si hay proveedor asignado e id del proveedor;
//   - UPBUY-### en cualquier otro caso.
const resolveProductSku = async (explicitSku, provider, providerSku) => {
  if (explicitSku) {
    if (explicitSku.length > 100) {
      throw new HttpError(400, "El SKU no puede superar 100 caracteres");
    }
    const taken = await Product.findOne({
      where: { sku: explicitSku },
      attributes: ["id"],
    });
    if (taken) throw new HttpError(409, "Ya existe un producto con ese SKU");
    return explicitSku;
  }

  const candidate = buildProviderBasedSku(provider, providerSku);
  if (candidate) return nextAvailableSku(candidate);
  return nextDefaultProductSku();
};

// POST /api/admin/products  (alta manual)
const createProduct = async ({ patch = {}, uid = null, ip = null } = {}) => {
  const explicitSku = String(patch.sku || "").trim();
  const name = String(patch.name || "").trim().slice(0, 255);
  if (
    patch.price === undefined ||
    patch.price === null ||
    (typeof patch.price === "string" && patch.price.trim() === "") ||
    patch.price === ""
  ) {
    throw new HttpError(400, "El precio es obligatorio");
  }
  const priceInput = Number(patch.price);
  if (!Number.isFinite(priceInput) || priceInput < 0) {
    throw new HttpError(400, "El precio debe ser un numero valido");
  }
  const price = Math.round(priceInput);
  const cost = Math.max(0, Math.round(Number(patch.cost) || 0));
  // Markup derivado del costo y el precio final: el admin fija los montos y el
  // backend mantiene el porcentaje coherente. Sin costo no hay base de calculo.
  const markup =
    cost > 0
      ? Math.min(1000, Math.max(0, Math.round(((price - cost) / cost) * 100)))
      : 0;

  if (!name) throw new HttpError(400, "El nombre es obligatorio");

  // Proveedor de origen: `manual` por defecto, un slug conocido o uno nuevo
  // escrito desde el panel (por ejemplo un proveedor propio todavia no
  // registrado). Solo aceptamos slugs simples para no ensuciar la columna.
  const providerInput = String(patch.provider || "").trim().toLowerCase();
  const provider =
    PRODUCT_PROVIDER_VALUES.includes(providerInput) ||
    /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(providerInput)
      ? providerInput.slice(0, 60)
      : "manual";

  // Proveedor asignado (opcional): debe existir y estar activo.
  let supplierId = null;
  if (patch.supplierId) {
    const supplier = await Supplier.findByPk(String(patch.supplierId), {
      attributes: ["id", "isActive"],
    });
    if (!supplier) throw new HttpError(400, "El proveedor asignado no existe");
    if (!supplier.isActive) {
      throw new HttpError(400, "El proveedor asignado esta inactivo");
    }
    supplierId = supplier.id;
  }

  // Proveedor mayorista (origen fisico). Opcional; si viene, debe existir y
  // estar activo. No reemplaza al proveedor de plataforma de arriba.
  const wholesaleSupplierId = await resolveWholesaleSupplierId(
    patch.wholesaleSupplierId,
  );

  const providerSkuInput = String(patch.providerSku || "").trim().slice(0, 100);

  // Un mismo producto del proveedor no debe entrar dos veces: el par
  // (proveedor, ID del proveedor) es la identidad externa. Se rechaza con 409
  // en vez de generar un SKU con sufijo y duplicar el catalogo.
  if (provider !== "manual" && providerSkuInput) {
    const duplicated = await Product.findOne({
      where: { provider, providerSku: providerSkuInput },
      attributes: ["id", "sku"],
    });
    if (duplicated) {
      throw new HttpError(
        409,
        `Ya existe un producto de ${provider} con ese ID (SKU ${duplicated.sku})`,
      );
    }
  }

  // El SKU se deriva (proveedor + id, o secuencia UPBUY) cuando el admin no lo
  // escribe. Asi el panel no inventa identificadores distintos para el mismo
  // producto.
  const sku = await resolveProductSku(
    explicitSku,
    provider,
    providerSkuInput,
  );

  // Slug publico. Si el admin lo escribe se respeta y valida; si lo deja vacio
  // (el campo es opcional en el panel) se genera desde el nombre y el SKU, para
  // que el producto siempre tenga una URL de detalle navegable.
  let slug;
  const slugInput = String(patch.slug ?? "").trim();
  if (slugInput) {
    slug = normalizeSlug(slugInput);
    const slugTaken = await Product.findOne({
      where: { slug },
      attributes: ["id"],
    });
    if (slugTaken) throw new HttpError(409, "Ya existe un producto con ese slug");
  } else {
    slug = await buildAvailableSlug(name, sku);
  }

  const status = PRODUCT_STATUS_VALUES.includes(String(patch.status))
    ? String(patch.status)
    : PRODUCT_STATUS.DRAFT;
  const active = patch.active === undefined ? true : Boolean(patch.active);

  // El porcentaje de descuento no es una entrada editable: se deriva en
  // lectura comparando `price` con el precio original/descuento (`compareAtPrice`).
  let compareAtPrice = null;
  if (
    patch.compareAtPrice !== undefined &&
    patch.compareAtPrice !== null &&
    patch.compareAtPrice !== "" &&
    !(typeof patch.compareAtPrice === "string" && patch.compareAtPrice.trim() === "")
  ) {
    compareAtPrice = Number(patch.compareAtPrice);
    if (!Number.isFinite(compareAtPrice) || compareAtPrice < 0) {
      throw new HttpError(400, "El precio de descuento debe ser un numero valido");
    }
    compareAtPrice = Math.round(compareAtPrice);
  }

  const images = normalizeCreateImages(patch.images);
  await assertVerifiedImages(images);
  const sourceUrl = normalizeSourceUrl(patch.sourceUrl);
  const sizes = normalizeSizes(patch.sizes);
  const colors = normalizeColors(patch.colors);
  const promotionVideos = normalizePromotionVideos(patch.promotionVideos);
  const currency = normalizeCurrency(patch.currency);
  const categoryIds = Array.isArray(patch.categoryIds) ? patch.categoryIds : [];

  // Las categorias se validan antes de abrir la transaccion: un id invalido no
  // debe dejar el producto a medio crear.
  let categories = [];
  if (categoryIds.length > 0) {
    categories = await Category.findAll({
      where: { id: categoryIds },
      attributes: ["id"],
    });
    if (categories.length !== categoryIds.length) {
      throw new HttpError(400, "Alguna de las categorias no existe");
    }
  }

  const overrides =
    patch.manualOverrides && typeof patch.manualOverrides === "object"
      ? { ...patch.manualOverrides }
      : {};

  const publishedAt =
    status === PRODUCT_STATUS.ACTIVE && active ? new Date() : null;

  let product;
  await sequelize.transaction(async (transaction) => {
    try {
      product = await Product.create(
        {
          sku,
          slug,
          name,
          description: patch.description
            ? String(patch.description).trim()
            : null,
          images,
          promotionVideos,
          cost,
          markup,
          price,
          compareAtPrice,
          currency,
          stock: Math.max(0, toInt(patch.stock, 0)),
          active,
          status,
          provider,
          providerSku: providerSkuInput || null,
          sourceUrl,
          sizes,
          colors,
          destacadas: Boolean(patch.destacadas),
          combo: Boolean(patch.combo),
          descuentoPorcentaje: null,
          manualOverrides: overrides,
          publishedAt,
          supplierId,
          wholesaleSupplierId: wholesaleSupplierId ?? null,
          uid,
        },
        { transaction },
      );
    } catch (error) {
      // Condicion de carrera: otra peticion pudo insertar el mismo SKU/slug
      // entre la comprobacion previa y este insert. Se traduce al mismo 409.
      if (error?.name === "SequelizeUniqueConstraintError") {
        const field = String(error?.errors?.[0]?.path || "");
        if (field.includes("slug")) {
          throw new HttpError(409, "Ya existe un producto con ese slug");
        }
        throw new HttpError(409, "Ya existe un producto con ese SKU");
      }
      throw error;
    }

    // Galeria normalizada (misma forma que usa la edicion de imagenes).
    if (images.length > 0) {
      await ProductImage.bulkCreate(
        images.map((url, index) => ({
          productId: product.id,
          externalAssetId: null,
          url,
          position: index + 1,
          isPrimary: index === 0,
        })),
        { transaction },
      );
    }

    if (categories.length > 0) {
      await product.setCategories(
        categories.map((row) => row.id),
        { transaction },
      );
    }

    // Auditoria: el alta es una accion sensible del panel. Igual que en los
    // pedidos, un fallo al auditar no revierte la creacion.
    try {
      await AuditLog.create(
        {
          userId: uid || null,
          entity: "product",
          entityId: product.id,
          action: "create",
          before: null,
          after: {
            sku: product.sku,
            name: product.name,
            status: product.status,
            active: product.active,
            provider: product.provider,
            supplierId: product.supplierId,
            wholesaleSupplierId: product.wholesaleSupplierId,
          },
          ip: ip || null,
        },
        { transaction },
      );
    } catch (error) {
      log.error("No se pudo auditar la creacion del producto", {
        productId: product.id,
        error: error.message,
      });
    }
  });

  log.info("Producto creado manualmente", {
    productId: product.id,
    sku: product.sku,
    provider: product.provider,
    supplierId: product.supplierId,
  });

  return catalogQuery.getAdmin(product.id);
};

// POST /api/admin/products/:id/visibility
const setVisibility = async ({ productId, visible } = {}) => {
  if (typeof visible !== "boolean") {
    throw new HttpError(400, "visible debe ser true o false");
  }

  const product = await Product.findByPk(productId);
  if (!product) throw new HttpError(404, "Producto no encontrado");

  const overrides = { ...(product.manualOverrides || {}), active: true };
  await product.update({
    // Ocultar no cambia el estado editorial; hacer visible reactiva el estado.
    ...(visible ? { status: PRODUCT_STATUS.ACTIVE } : {}),
    // Primera publicacion: la ventana de "Novedades" empieza a contar aqui.
    ...(visible && !product.publishedAt ? { publishedAt: new Date() } : {}),
    active: visible,
    manualOverrides: overrides,
  });

  return catalogQuery.getAdmin(product.id);
};

const uniqueIds = (ids) => {
  const seen = new Set();
  const result = [];
  for (const value of ids) {
    const id = String(value || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
};

// POST /api/admin/products/bulk
const bulk = async ({ ids, action, payload = {} } = {}) => {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new HttpError(400, "ids debe ser un arreglo con al menos un producto");
  }

  const requestedIds = uniqueIds(ids);

  // Para categorias se valida primero que existan: un id invalido no debe
  // dejar medio lote aplicado.
  let categoryIds = null;
  if (action === PRODUCT_BULK_ACTION.SET_CATEGORIES) {
    if (!Array.isArray(payload?.categoryIds)) {
      throw new HttpError(400, "categoryIds debe ser un arreglo");
    }
    const validCategoryIds = uniqueIds(payload.categoryIds);
    if (validCategoryIds.length > 0) {
      const found = await Category.findAll({
        where: { id: validCategoryIds },
        attributes: ["id"],
      });
      if (found.length !== validCategoryIds.length) {
        throw new HttpError(400, "Alguna de las categorías no existe");
      }
    }
    categoryIds = validCategoryIds;
  }

  const products = await Product.findAll({
    where: { id: requestedIds },
    include: [{ model: Category, as: "categories", attributes: ["id"], through: { attributes: [] } }],
  });
  const productsById = new Map(
    products.map((product) => [product.id, product]),
  );

  const missing = requestedIds
    .filter((id) => !productsById.has(id))
    .map((id) => ({ id, motivo: "Producto no encontrado" }));

  const plan = buildBulkPlan({
    products,
    action,
    payload: categoryIds ? { ...payload, categoryIds } : payload,
  });

  const skipped = [...missing, ...plan.skipped];
  let updated = 0;

  await sequelize.transaction(async (transaction) => {
    for (const item of plan.updates) {
      const product = productsById.get(item.id);
      if (!product) {
        skipped.push({ id: item.id, motivo: "Producto no encontrado" });
        continue;
      }

      await product.update(item.values || {}, { transaction });

      // Publicar en lote tambien fija la primera fecha de publicacion.
      const values = item.values || {};
      if (
        values.status === PRODUCT_STATUS.ACTIVE &&
        values.active === true &&
        !product.publishedAt
      ) {
        await product.update({ publishedAt: new Date() }, { transaction });
      }

      if (item.categoryIds) {
        const current = (product.categories || []).map((category) => category.id);
        const next =
          item.categoryMode === "add"
            ? uniqueIds([...current, ...item.categoryIds])
            : uniqueIds(item.categoryIds);
        await product.setCategories(next, { transaction });
      }

      updated += 1;
    }
  });

  return { requested: requestedIds.length, updated, skipped };
};

const normalizeImages = (images) => {
  if (!Array.isArray(images)) {
    throw new HttpError(400, "images debe ser un arreglo");
  }
  if (images.length > MAX_IMAGES) {
    throw new HttpError(400, `Máximo ${MAX_IMAGES} imágenes por producto`);
  }

  const seen = new Set();
  const result = [];

  for (const entry of images) {
    const raw = typeof entry === "string" ? entry : entry?.url;
    const url = normalizeImageUrl(raw);
    if (!url) throw new HttpError(400, "Cada imagen necesita una URL");

    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new HttpError(400, "La URL de la imagen no es válida");
    }
    if (parsed.protocol !== "https:") {
      throw new HttpError(400, "Las imágenes deben usar https");
    }
    if (seen.has(url)) continue;
    seen.add(url);
    result.push({ url });
  }

  return result;
};

// PUT /api/admin/products/:id/images
const setImages = async ({ productId, images } = {}) => {
  const normalized = normalizeImages(images);
  await assertVerifiedImages(normalized.map((image) => image.url));

  await sequelize.transaction(async (transaction) => {
    const product = await Product.findByPk(productId, { transaction });
    if (!product) throw new HttpError(404, "Producto no encontrado");

    await ProductImage.destroy({
      where: { productId: product.id },
      transaction,
    });

    if (normalized.length > 0) {
      await ProductImage.bulkCreate(
        normalized.map((image, index) => ({
          productId: product.id,
          externalAssetId: null,
          url: image.url,
          position: index + 1,
          isPrimary: index === 0,
        })),
        { transaction },
      );
    }

    await product.update(
      {
        images: normalized.map((image) => image.url),
        manualOverrides: { ...(product.manualOverrides || {}), images: true },
      },
      { transaction },
    );
  });

  return catalogQuery.getAdmin(productId);
};

// POST /api/admin/products/:id/images/restore
const restoreImages = async ({ productId } = {}) => {
  const product = await Product.findByPk(productId);
  if (!product) throw new HttpError(404, "Producto no encontrado");
  if (!product.supplierProductId) {
    throw new HttpError(
      409,
      "El producto no viene de un proveedor: no hay imágenes para restaurar",
    );
  }

  const supplierProduct = await SupplierProduct.findByPk(
    product.supplierProductId,
  );
  if (!supplierProduct) {
    throw new HttpError(
      409,
      "El producto del proveedor ya no existe: no hay imágenes para restaurar",
    );
  }

  await sequelize.transaction(async (transaction) => {
    const fresh = await Product.findByPk(productId, { transaction });
    if (!fresh) throw new HttpError(404, "Producto no encontrado");

    const assets = await SupplierProductAsset.findAll({
      where: { supplierProductId: product.supplierProductId },
      transaction,
    });
    const urls = await rebuildProductImages(fresh, assets, transaction);

    const overrides = { ...(fresh.manualOverrides || {}) };
    delete overrides.images;

    await fresh.update(
      { images: urls, manualOverrides: overrides },
      { transaction },
    );
  });

  return catalogQuery.getAdmin(productId);
};

// Devuelve al proveedor el control de los campos que el admin habia
// personalizado. `fields` vacio u omitido restaura todos los overrides.
const restoreSync = async ({ productId, fields, uid = null } = {}) => {
  const product = await Product.findByPk(productId);
  if (!product) throw new HttpError(404, "Producto no encontrado");

  let requested = RESTORE_FIELDS;
  if (fields !== undefined && fields !== null) {
    if (!Array.isArray(fields)) {
      throw new HttpError(400, "fields debe ser un arreglo");
    }
    requested = [...new Set(fields.map(String))];
    const invalid = requested.filter((field) => !RESTORE_FIELDS.includes(field));
    if (invalid.length > 0) {
      throw new HttpError(400, `Campos no restaurables: ${invalid.join(", ")}`);
    }
  }

  const before = { ...(product.manualOverrides || {}) };
  const after = { ...before };
  for (const field of requested) delete after[field];

  await sequelize.transaction(async (transaction) => {
    await product.update({ manualOverrides: after }, { transaction });
    try {
      await AuditLog.create(
        {
          userId: uid || null,
          entity: "product",
          entityId: product.id,
          action: "restore_sync",
          before,
          after,
          ip: null,
        },
        { transaction },
      );
    } catch (error) {
      log.error("No se pudo auditar la restauracion de sincronizacion", {
        productId: product.id,
        error: error.message,
      });
    }
  });

  log.info("Sincronizacion restaurada", {
    productId: product.id,
    fields: requested,
    uid,
  });

  return catalogQuery.getAdmin(product.id);
};

module.exports = {
  createProduct,
  setVisibility,
  bulk,
  setImages,
  restoreImages,
  restoreSync,
  MAX_IMAGES,
};
