// Recomendaciones del carrito por proveedor mayorista.
//
// El objetivo es que el cliente complete su compra con productos del mismo
// origen fisico, para no dividir el pedido entre varios mayoristas. El
// mayorista nunca se expone: solo se devuelven productos en forma publica.
const { Op, literal } = require("sequelize");
const {
  Product,
} = require("../../DataBase/models/index.js");
const { PRODUCT_STATUS } = require("../../DataBase/models/enums.js");
const {
  publicShape,
  categoryInclude,
} = require("./catalogQuery.service.js");
const { colorsBySupplierProduct } = require("./variant.service.js");
const { unitsSoldOrderExpression } = require("./bestSellers.service.js");
const {
  sanitizeIds,
  pickDominantWholesaleSupplier,
} = require("./recommendations.logic.js");

const DEFAULT_LIMIT = 4;
const MAX_LIMIT = 8;

// GET /api/recommendations?ids=<uuid,uuid>&limit=4
const getCartRecommendations = async ({ ids, limit } = {}) => {
  const productIds = sanitizeIds(ids);
  const safeLimit = Math.min(
    Math.max(Number(limit) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  if (productIds.length === 0) {
    return {
      products: [],
      cartWholesaleSupplierCount: 0,
    };
  }

  // Solo se necesitan el id y el mayorista de cada linea del carrito.
  const cartRows = await Product.findAll({
    where: { id: productIds },
    attributes: ["id", "wholesaleSupplierId"],
    raw: true,
  });

  const { dominant, supplierCount } =
    pickDominantWholesaleSupplier(cartRows);

  if (!dominant) {
    return {
      products: [],
      cartWholesaleSupplierCount: supplierCount,
    };
  }

  // Candidatos: mismo mayorista, publicados, con stock y fuera del carrito.
  // Se buscan primero los ids (sin el JOIN de categorias, que duplicaria filas
  // y haria que `limit` devolviera menos productos distintos) y luego se
  // recuperan completos, conservando el orden.
  const where = {
    wholesaleSupplierId: dominant,
    status: PRODUCT_STATUS.ACTIVE,
    active: true,
    stock: { [Op.gt]: 0 },
    id: { [Op.notIn]: productIds },
  };

  const idRows = await Product.findAll({
    where,
    attributes: ["id"],
    order: [
      [literal(unitsSoldOrderExpression()), "DESC"],
      ["destacadas", "DESC"],
      ["createdAt", "DESC"],
    ],
    limit: safeLimit,
    subQuery: false,
    raw: true,
  });

  const candidateIds = idRows.map((row) => row.id);
  const rows =
    candidateIds.length > 0
      ? await Product.findAll({
          where: { id: candidateIds },
          include: [categoryInclude()],
        })
      : [];

  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = candidateIds.map((id) => byId.get(id)).filter(Boolean);

  const colorsByProduct = await colorsBySupplierProduct(
    ordered.map((row) => row.supplierProductId),
  );

  return {
    products: ordered.map((row) =>
      publicShape(row, {
        colors: colorsByProduct.get(row.supplierProductId) || [],
      }),
    ),
    cartWholesaleSupplierCount: supplierCount,
  };
};

module.exports = {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  getCartRecommendations,
};
