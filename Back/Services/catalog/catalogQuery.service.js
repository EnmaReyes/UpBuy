// Consulta del catalogo publicado (tienda) y edicion administrativa.
//
// El checkout resuelve precios y stock por su cuenta (Services/pricing.js);
// este servicio es para LEER el catalogo y para que el admin lo edite.
const { Op, literal } = require("sequelize");
const {
  sequelize,
  Product,
  Category,
  ProductImage,
  Supplier,
  SupplierProduct,
  SupplierProductAsset,
} = require("../../DataBase/models/index.js");
const {
  PRODUCT_STATUS,
  PRODUCT_STATUS_VALUES,
} = require("../../DataBase/models/enums.js");
const { resolveProductPrice } = require("../prices.js");
const { isVisible } = require("./visibility.service.js");
const { unitsSoldOrderExpression } = require("./bestSellers.service.js");
const {
  loadProductVariations,
  publicVariants,
  colorsFromVariations,
  sizesFromVariations,
  colorsBySupplierProduct,
} = require("./variant.service.js");
const HttpError = require("../../Utils/HttpError.js");
const {
  normalizePromotionVideos,
} = require("../../Utils/promotionVideos.js");
const { normalizeImageUrl } = require("../../Utils/imageUrls.js");
const {
  normalizeProductSlug,
  normalizeColors,
  normalizeSourceUrl,
} = require("./productIdentity.service.js");
const {
  resolveWholesaleSupplierId,
} = require("./wholesaleSuppliers.service.js");

const NEW_ARRIVAL_WINDOW_DAYS = 30;

const toArray = (value) => (Array.isArray(value) ? value : []);

// Reescribe enlaces de Google Drive a su CDN publico estable. Se aplica
// tambien al leer para que el catalogo publico y el panel no dependan de que
// el backfill ya se haya ejecutado.
const normalizeImageList = (value) =>
  toArray(value)
    .map((image) =>
      normalizeImageUrl(typeof image === "string" ? image : image?.url),
    )
    .filter(Boolean);

const normalizeGallery = (gallery) =>
  Array.isArray(gallery)
    ? gallery.map((image) => ({
        ...image,
        url: normalizeImageUrl(image?.url) || image?.url,
      }))
    : gallery;

// Forma publica del producto: sin cost ni markup.
const publicShape = (product, extra = {}) => {
  const json = product.toJSON ? product.toJSON() : product;
  const resultado = resolveProductPrice(json);

  return {
    id: json.id,
    sku: json.sku,
    slug: json.slug,
    name: json.name,
    description: json.description,
    images: normalizeImageList(json.images),
    promotionVideos: toArray(json.promotionVideos),
    price: resultado.precioFinal,
    priceBase: resultado.precioOriginal,
    compareAtPrice: json.compareAtPrice ?? null,
    discountPercent: resultado.descuentoPorcentaje,
    currency: json.currency || "COP",
    stock: Number(json.stock) || 0,
    available: Boolean(json.active) && Number(json.stock) > 0,
    sizes: toArray(json.sizes),
    // Colores de variaciones reales (`extra.colors`) mandan; si no hay,
    // se usan los colores guardados en el producto (alta manual).
    colors:
      Array.isArray(extra.colors) && extra.colors.length > 0
        ? extra.colors
        : toArray(json.colors),
    combo: Boolean(json.combo),
    featured: Boolean(json.destacadas),
    categories: toArray(json.categories).map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
    })),
    createdAt: json.createdAt,
  };
};

const categoryInclude = (where) => ({
  model: Category,
  as: "categories",
  attributes: ["id", "name", "slug"],
  through: { attributes: [] },
  required: Boolean(where),
  ...(where ? { where } : {}),
});

// Los slugs de categoria son `[a-z0-9-]` (ver `slugify` en
// `categories.service.js`). Se normaliza la entrada y se valida el patron
// antes de construir el `WHERE`, para no romper la SQL ni filtrar por
// slugs que no pueden existir.
const CATEGORY_SLUG_RE = /^[a-z0-9-]+$/;
const normalizeCategorySlug = (value) => {
  const slug = String(value || "").trim().toLowerCase();
  return slug && CATEGORY_SLUG_RE.test(slug) ? slug : null;
};

// Filtra por categoria con `EXISTS` en vez de un JOIN sobre `product_categories`.
// Un producto puede estar en varias categorias: con JOIN se duplicarian filas y
// `LIMIT`/`OFFSET`/`COUNT` dejarian de contar productos. `EXISTS` no multiplica
// filas, es mas barato y permite paginar y contar sobre `products`.
const categoryExistsCondition = (slug) =>
  literal(
    `EXISTS (
      SELECT 1
        FROM product_categories pc
        JOIN categories c ON c.id = pc."categoryId"
       WHERE pc."productId" = "Product"."id"
         AND c.slug = '${slug}'
    )`,
  );

// Acepta `true`, `1` y `"1"`/`"true"`. El frontend manda `"1"`/`"true"`.
const isTruthyFlag = (value) =>
  value === true ||
  value === 1 ||
  value === "1" ||
  value === "true" ||
  value === "TRUE";

const listPublished = async ({
  q,
  category,
  featured,
  onlyNew,
  sort,
  limit = 24,
  offset = 0,
  includeInactive = false,
} = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 24, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);

  const where = includeInactive
    ? {}
    : { status: PRODUCT_STATUS.ACTIVE, active: true };

  const search = String(q || "").trim();
  if (search) {
    where.name = { [Op.iLike]: `%${search}%` };
  }
  if (isTruthyFlag(featured)) {
    where.destacadas = true;
  }

  const andConditions = [];
  if (isTruthyFlag(onlyNew)) {
    andConditions.push(
      literal(
        `COALESCE("Product"."publishedAt", "Product"."createdAt") >= NOW() - INTERVAL '${NEW_ARRIVAL_WINDOW_DAYS} days'`,
      ),
    );
  }
  // Filtro por categoria sin JOIN: no duplica productos en `products`.
  const categorySlug = normalizeCategorySlug(category);
  if (categorySlug) {
    andConditions.push(categoryExistsCondition(categorySlug));
  }
  if (andConditions.length > 0) {
    where[Op.and] = andConditions;
  }

  // `best_sellers` ordena por unidades vendidas (90 dias); si no hay ventas
  // cae al orden editorial: destacadas y luego las mas recientes.
  const order =
    String(sort || "") === "best_sellers"
      ? [
          [literal(unitsSoldOrderExpression()), "DESC"],
          ["destacadas", "DESC"],
          ["createdAt", "DESC"],
        ]
      : [
          ["destacadas", "DESC"],
          ["createdAt", "DESC"],
        ];

  // Consulta en dos pasos. La paginacion y el `COUNT` se calculan sobre
  // `products` SIN joins (no hay filas duplicadas por categoria), y luego se
  // recuperan los productos completos + sus categorias por id, restaurando el
  // orden. Asi `total`, `limit`/`offset` y el numero de productos por pagina
  // son correctos aunque un producto tenga varias categorias. (Antes:
  // `findAndCountAll` con `subQuery: false` + JOIN N:M aplicaba `LIMIT`/
  // `OFFSET` sobre filas crudas y perdia productos.)
  const idRows = await Product.findAll({
    where,
    attributes: ["id"],
    order,
    limit: safeLimit,
    offset: safeOffset,
    subQuery: false,
    raw: true,
  });
  const ids = idRows.map((row) => row.id);

  const total = await Product.count({ where, distinct: true, col: "id" });

  let rows = [];
  if (ids.length > 0) {
    const fetched = await Product.findAll({
      where: { id: ids },
      include: [categoryInclude()],
    });
    const byId = new Map(fetched.map((row) => [row.id, row]));
    rows = ids.map((id) => byId.get(id)).filter(Boolean);
  }

  // Colores en una sola consulta para toda la pagina (no N+1).
  const colorsByProduct = await colorsBySupplierProduct(
    rows.map((row) => row.supplierProductId),
  );

  return {
    products: rows.map((row) =>
      publicShape(row, {
        colors: colorsByProduct.get(row.supplierProductId) || [],
      }),
    ),
    total,
    limit: safeLimit,
    offset: safeOffset,
  };
};

const getBySlugOrSku = async (value) => {
  const key = String(value || "").trim();
  if (!key) throw new HttpError(400, "Falta el producto");

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const matches = [{ slug: key }, { sku: key }];
  if (isUuid) matches.push({ id: key });

  const product = await Product.findOne({
    where: {
      [Op.or]: matches,
      status: PRODUCT_STATUS.ACTIVE,
      active: true,
    },
    include: [
      categoryInclude(),
      { model: ProductImage, as: "gallery" },
    ],
  });

  if (!product) {
    throw new HttpError(404, "Producto no encontrado");
  }

  const shaped = publicShape(product);

  // El detalle es el unico lugar que carga las variaciones completas: el
  // listado se mantiene liviano (solo tallas y colores denormalizados).
  const variations = await loadProductVariations(product.supplierProductId);
  if (variations.length > 0) {
    shaped.sizes = sizesFromVariations(variations);
    shaped.colors = colorsFromVariations(variations);
    shaped.variants = publicVariants(variations);
  } else {
    shaped.variants = [];
  }

  return shaped;
};

// Listado administrativo: incluye borradores/archivados y campos internos.
const listAdmin = async ({
  q,
  status,
  provider,
  visibility,
  hasCategory,
  published,
  stock,
  limit = 24,
  offset = 0,
} = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 24, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);

  const where = {};
  const conditions = [];

  const search = String(q || "").trim();
  if (search) {
    // El panel busca por nombre o por SKU (propio o del proveedor).
    conditions.push({
      [Op.or]: [
        { name: { [Op.iLike]: `%${search}%` } },
        { sku: { [Op.iLike]: `%${search}%` } },
        { providerSku: { [Op.iLike]: `%${search}%` } },
      ],
    });
  }
  if (status) conditions.push({ status: String(status) });
  if (provider) conditions.push({ provider: String(provider) });

  // Visible = activo en la tienda (status active + active true). Oculto es su
  // complemento, incluidos borradores y archivados.
  if (visibility === "visible") {
    conditions.push({ status: PRODUCT_STATUS.ACTIVE, active: true });
  } else if (visibility === "hidden") {
    conditions.push({
      [Op.or]: [{ status: { [Op.ne]: PRODUCT_STATUS.ACTIVE } }, { active: false }],
    });
  }

  // published=1: productos ya promovidos desde el proveedor (no borrador);
  // published=0: solo borradores.
  if (published !== undefined && published !== "") {
    const flag = published === true || String(published) === "1" || String(published) === "true";
    conditions.push({
      status: flag ? { [Op.ne]: PRODUCT_STATUS.DRAFT } : PRODUCT_STATUS.DRAFT,
    });
  }

  if (hasCategory !== undefined && hasCategory !== "") {
    const flag = hasCategory === true || String(hasCategory) === "true" || String(hasCategory) === "1";
    const exists = `EXISTS (
      SELECT 1 FROM product_categories pc
       WHERE pc."productId" = "Product"."id"
    )`;
    conditions.push(literal(flag ? exists : `NOT ${exists}`));
  }

  if (stock === "in") conditions.push({ stock: { [Op.gt]: 0 } });
  else if (stock === "out") conditions.push({ stock: 0 });

  if (conditions.length > 0) where[Op.and] = conditions;

  const { rows, count } = await Product.findAndCountAll({
    where,
    include: [categoryInclude(), { model: ProductImage, as: "gallery" }],
    order: [["updatedAt", "DESC"]],
    limit: safeLimit,
    offset: safeOffset,
    distinct: true,
  });

  return {
    products: rows.map((row) => {
      const json = row.toJSON ? row.toJSON() : row;
      // `price` es el precio base; `precio` es el que se cobra. El descuento
      // se recalcula a partir de los precios, nunca se confia en el porcentaje.
      const resultado = resolveProductPrice(json);

      return {
        ...json,
        images: normalizeImageList(json.images),
        gallery: normalizeGallery(json.gallery),
        precio: resultado.precioFinal,
        precioOriginal: resultado.precioOriginal,
        descuentoPorcentaje: resultado.descuentoPorcentaje,
        discountPercent: resultado.descuentoPorcentaje,
        available: Boolean(row.active) && Number(row.stock) > 0,
      };
    }),
    total: count,
    limit: safeLimit,
    offset: safeOffset,
  };
};

// ---------------------------------------------------------------------------
// Bandeja global: importados sin publicar de TODOS los proveedores
// ---------------------------------------------------------------------------

// La curaduria de /admin/catalogo debe ver todo lo que entre por API, sin
// importar de que proveedor venga. La publicacion sigue siendo por proveedor
// (`/api/admin/suppliers/:slug/products/...`), pero la lectura es una sola.
const listUnpublished = async ({
  q,
  availability,
  provider,
  page = 1,
  limit = 20,
} = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);

  const conditions = [
    literal(`NOT EXISTS (
      SELECT 1 FROM products p
       WHERE p."supplierProductId" = "SupplierProduct"."id"
    )`),
  ];

  const search = String(q || "").trim();
  if (search) {
    conditions.push({
      [Op.or]: [
        { name: { [Op.iLike]: `%${search}%` } },
        { externalId: { [Op.iLike]: `%${search}%` } },
      ],
    });
  }

  if (availability === "true" || availability === true) {
    conditions.push({ availability: true });
  } else if (availability === "false" || availability === false) {
    conditions.push({ availability: false });
  }

  const supplierSlug = String(provider || "").trim();

  const { rows, count } = await SupplierProduct.findAndCountAll({
    where: { [Op.and]: conditions },
    include: [
      {
        model: Supplier,
        as: "supplier",
        attributes: ["id", "slug", "name"],
        required: true,
        ...(supplierSlug ? { where: { slug: supplierSlug } } : {}),
      },
      { model: SupplierProductAsset, as: "assets" },
    ],
    order: [["updatedAt", "DESC"]],
    limit: safeLimit,
    offset: (safePage - 1) * safeLimit,
    distinct: true,
  });

  return {
    products: rows.map((row) => {
      const json = row.toJSON ? row.toJSON() : row;
      json.assets = (json.assets || []).sort((a, b) => a.position - b.position);
      json.published = null;
      return json;
    }),
    total: count,
    page: safePage,
    limit: safeLimit,
  };
};

const getAdmin = async (id) => {
  const product = await Product.findByPk(id, {
    include: [categoryInclude(), { model: ProductImage, as: "gallery" }],
  });
  if (!product) throw new HttpError(404, "Producto no encontrado");
  const json = product.toJSON();
  const resultado = resolveProductPrice(json);
  return {
    ...json,
    images: normalizeImageList(json.images),
    gallery: normalizeGallery(json.gallery),
    precio: resultado.precioFinal,
    precioOriginal: resultado.precioOriginal,
    descuentoPorcentaje: resultado.descuentoPorcentaje,
    discountPercent: resultado.descuentoPorcentaje,
    available: Boolean(product.active) && Number(product.stock) > 0,
  };
};

// Campos que el admin puede personalizar. Al cambiarlos se marcan en
// manualOverrides para que la sincronizacion NO los pise.
const EDITABLE = {
  cost: (value) => Math.max(0, Math.round(Number(value) || 0)),
  price: (value) => {
    if (
      value === null ||
      value === undefined ||
      value === "" ||
      (typeof value === "string" && value.trim() === "")
    ) {
      throw new HttpError(400, "El precio es obligatorio");
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new HttpError(400, "El precio debe ser un numero valido");
    }
    return Math.round(parsed);
  },
  compareAtPrice: (value) => {
    if (
      value === null ||
      value === "" ||
      (typeof value === "string" && value.trim() === "")
    ) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new HttpError(400, "El precio de descuento debe ser un numero valido");
    }
    return Math.round(parsed);
  },
  name: (value) => String(value || "").trim().slice(0, 255),
  description: (value) => (value ? String(value).trim() : null),
  active: (value) => Boolean(value),
  status: (value) => {
    const status = String(value || "").trim();
    if (!PRODUCT_STATUS_VALUES.includes(status)) {
      throw new HttpError(400, "El estado del producto no es válido");
    }
    return status;
  },
  destacadas: (value) => Boolean(value),
  stock: (value) => Math.max(0, Math.trunc(Number(value) || 0)),
  sizes: (value) => (Array.isArray(value) ? value.map((s) => String(s).trim()).filter(Boolean) : []),
  colors: (value) => normalizeColors(value),
  promotionVideos: (value) => normalizePromotionVideos(value),
  providerSku: (value) => (value ? String(value).trim().slice(0, 100) : null),
  sourceUrl: (value) => normalizeSourceUrl(value),
};

// Slug publico: definicion unica compartida con el alta manual.
const normalizeSlug = normalizeProductSlug;

const updateProduct = async ({
  productId,
  patch = {},
  confirmSlugChange = false,
} = {}) => {
  const product = await Product.findByPk(productId);
  if (!product) throw new HttpError(404, "Producto no encontrado");

  // El stock de un producto de proveedor solo lo mueve la sincronizacion.
  if (patch.stock !== undefined && product.supplierProductId) {
    throw new HttpError(
      422,
      "El stock lo actualiza el proveedor; no se puede editar desde UPBUY",
    );
  }

  const updates = {};
  const overrides = { ...(product.manualOverrides || {}) };
  let categories = null;

  for (const [field, transform] of Object.entries(EDITABLE)) {
    if (patch[field] === undefined) continue;
    updates[field] = transform(patch[field]);
    if (
      [
        "price",
        "cost",
        "name",
        "description",
        "active",
        "stock",
        "sizes",
        "colors",
        "providerSku",
        "sourceUrl",
        "destacadas",
      ].includes(field)
    ) {
      overrides[field] = true;
    }
  }

  if (patch.slug !== undefined) {
    const slug = normalizeSlug(patch.slug);
    if (slug !== product.slug) {
      // Cambiar la URL de un producto visible rompe enlaces: exige confirmacion.
      if (isVisible(product) && !confirmSlugChange) {
        throw new HttpError(
          409,
          "El producto está visible: confirma el cambio de slug para no romper enlaces",
        );
      }
      const occupied = await Product.findOne({
        where: { slug, id: { [Op.ne]: product.id } },
        attributes: ["id"],
      });
      if (occupied) {
        throw new HttpError(409, "Ya existe un producto con ese slug");
      }
      updates.slug = slug;
    }
  }

  if (patch.categoryIds !== undefined) {
    if (!Array.isArray(patch.categoryIds)) {
      throw new HttpError(400, "categoryIds debe ser un arreglo");
    }
    const found = await Category.findAll({
      where: { id: [...new Set(patch.categoryIds)] },
      attributes: ["id"],
    });
    if (found.length !== new Set(patch.categoryIds).size) {
      throw new HttpError(400, "Alguna de las categorias no existe");
    }
    categories = found.map((row) => row.id);
    overrides.category = true;
  }

  // Proveedor mayorista: se puede asignar o quitar en cualquier momento,
  // incluido en productos que vienen de un proveedor sincronizado.
  if (patch.wholesaleSupplierId !== undefined) {
    updates.wholesaleSupplierId = await resolveWholesaleSupplierId(
      patch.wholesaleSupplierId,
    );
    // Decision del admin: la sincronizacion no la pisa ni la vuelve a rellenar.
    overrides.wholesaleSupplierId = true;
  }

  try {
    await sequelize.transaction(async (transaction) => {
      await product.update(
        { ...updates, manualOverrides: overrides },
        { transaction },
      );
      if (categories) {
        await product.setCategories(categories, { transaction });
      }
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") {
      throw new HttpError(409, "Ya existe un producto con ese slug");
    }
    throw error;
  }

  return getAdmin(product.id);
};

// Proveedores de catalogo disponibles para asignar en el alta manual.
// Solo se exponen los activos: el formulario no debe ofrecer proveedores
// inactivos que luego no podran sincronizar.
const listCatalogSuppliers = async () => {
  const rows = await Supplier.findAll({
    where: { isActive: true },
    attributes: ["id", "slug", "name", "isActive"],
    order: [["name", "ASC"]],
    raw: true,
  });
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
  }));
};

module.exports = {
  publicShape,
  categoryInclude,
  listPublished,
  getBySlugOrSku,
  listAdmin,
  listUnpublished,
  getAdmin,
  updateProduct,
  listCatalogSuppliers,
};