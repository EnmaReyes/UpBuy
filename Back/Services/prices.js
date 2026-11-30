// Resolucion de precios de los productos publicados (modelo Product).
//
// Upbuy es la fuente de verdad: el precio de venta vive en `products.price` y
// NUNCA se recalcula a partir del precio del proveedor. `cost` y `markup` solo
// sirven para sugerir un precio por defecto cuando el administrador todavia no
// ha fijado uno.
//
// Antes esto se resolvia con las tablas price_variants/product_prices (tarifa
// global por talla). Ese modelo no encaja con un catalogo de dropshipping, que
// tiene precios por producto, por eso se retiro.
const { Product } = require("../DataBase/models/index.js");
const HttpError = require("../Utils/HttpError.js");

const PRODUCT_TYPES = ["product"];
const COMBO_TIPO = "unico";

// Precio sugerido a partir del costo del proveedor y el markup del producto.
const suggestedPrice = (cost, markup) => {
  const base = Number(cost) || 0;
  const pct = Number.isFinite(Number(markup)) ? Number(markup) : 30;
  return Math.round(base * (1 + pct / 100));
};

// Resuelve el precio de un producto.
// Orden: precio fijo del admin -> precio sugerido por costo+markup -> error.
const resolvePrice = async ({ productId, tipo, kind = "unit", transaction }) => {
  const product = await Product.findByPk(productId, {
    transaction,
    ...(transaction ? { lock: transaction.LOCK.UPDATE } : {}),
  });

  if (!product) {
    throw new HttpError(404, "El producto ya no existe");
  }

  const fixed = Number(product.price) || 0;
  const cost = Number(product.cost) || 0;

  let precio = fixed;
  let source = "product";

  if (precio <= 0 && cost > 0) {
    precio = suggestedPrice(cost, product.markup);
    source = "computed";
  }

  if (!Number.isFinite(precio) || precio <= 0) {
    throw new HttpError(409, "El producto no tiene un precio configurado");
  }

  return {
    precio,
    precioAnterior: product.compareAtPrice ? Number(product.compareAtPrice) : null,
    source,
    productId: product.id,
    productType: "product",
    tipo,
    kind,
    activo: product.active,
  };
};

const normalizarDescuentoPorcentaje = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 100) return 0;
  return parsed;
};

// Calcula el porcentaje REAL comparando el precio original con el precio final.
// No confia en un porcentaje escrito a mano: si no hay datos validos o no hay
// ahorro, el descuento es 0. Los precios del catalogo son enteros en COP.
const calcularDescuentoPorcentaje = (precioOriginal, precioDescuento) => {
  if (
    precioOriginal === null ||
    precioOriginal === undefined ||
    precioDescuento === null ||
    precioDescuento === undefined ||
    (typeof precioOriginal === "string" && precioOriginal.trim() === "") ||
    (typeof precioDescuento === "string" && precioDescuento.trim() === "")
  ) {
    return 0;
  }

  const original = Number(precioOriginal);
  const descuento = Number(precioDescuento);

  if (
    !Number.isFinite(original) ||
    !Number.isFinite(descuento) ||
    original <= 0 ||
    descuento < 0
  ) {
    return 0;
  }

  const porcentaje = ((original - descuento) / original) * 100;
  if (!Number.isFinite(porcentaje)) return 0;

  return Math.min(100, Math.max(0, Math.round(porcentaje)));
};

const aplicarDescuento = (precioBase, descuentoPorcentaje) => {
  const pct = normalizarDescuentoPorcentaje(descuentoPorcentaje);
  const precioOriginal =
    Number.isFinite(Number(precioBase)) && Number(precioBase) > 0
      ? Math.round(Number(precioBase))
      : 0;

  if (pct === 0) {
    return {
      precioOriginal,
      precioFinal: precioOriginal,
      descuentoPorcentaje: 0,
      descuentoUnitario: 0,
    };
  }

  const precioFinal = Math.round((precioOriginal * (100 - pct)) / 100);

  return {
    precioOriginal,
    precioFinal,
    descuentoPorcentaje: calcularDescuentoPorcentaje(
      precioOriginal,
      precioFinal,
    ),
    descuentoUnitario: Math.max(precioOriginal - precioFinal, 0),
  };
};

// Resuelve la forma publica y la usada en checkout desde los dos precios reales.
// `compareAtPrice` puede representar el precio original antes del descuento o el
// precio ya descontado; en ambos casos se devuelve original + precio final.
// `descuentoPorcentaje` no es una entrada editable y se recalcula siempre.
const resolveProductPrice = (product = {}) => {
  const numeroPrecio = (value) => {
    if (
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim() === "")
    ) {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
  };

  const precioBase = numeroPrecio(product.price) ?? 0;
  const precioComparado = numeroPrecio(product.compareAtPrice);
  let precioOriginal = precioBase;
  let precioFinal = precioBase;

  if (precioComparado !== null) {
    if (precioComparado > precioBase) {
      // Modelo habitual: precio ya descontado + precio original tachado.
      precioOriginal = precioComparado;
      precioFinal = precioBase;
    } else if (precioComparado < precioBase) {
      // Tambien se acepta precio original + precio de descuento.
      precioOriginal = precioBase;
      precioFinal = precioComparado;
    }
  }

  precioFinal = Math.max(0, precioFinal);
  precioOriginal = Math.max(precioFinal, precioOriginal);

  return {
    precioOriginal,
    precioFinal,
    descuentoPorcentaje: calcularDescuentoPorcentaje(
      precioOriginal,
      precioFinal,
    ),
    descuentoUnitario: Math.max(precioOriginal - precioFinal, 0),
  };
};

const buildPriceSnapshot = (price, productType, tipo, kind) => ({
  source: price.source,
  productType,
  tipo,
  kind,
  precio: Number(price.precio),
  precioAnterior: price.precioAnterior ?? null,
  capturedAt: new Date().toISOString(),
});

module.exports = {
  PRODUCT_TYPES,
  COMBO_TIPO,
  suggestedPrice,
  resolvePrice,
  normalizarDescuentoPorcentaje,
  calcularDescuentoPorcentaje,
  aplicarDescuento,
  resolveProductPrice,
  buildPriceSnapshot,
};
