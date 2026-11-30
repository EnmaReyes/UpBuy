// Back/Services/shippingService.js
//
// Calculo centralizado del envio al cliente (COP enteros).
//
// Politica nacional plana: el costo depende SOLO del subtotal elegible
// (productos despues de descuentos por item), nunca de la ciudad, el
// departamento, la zona ni la distancia.
//
//   - subtotal <  120.000 COP -> envio 30.000 COP (shippingFree = false)
//   - subtotal >= 120.000 COP -> envio 0 COP      (shippingFree = true)
//
// `remaining` es cuanto falta para alcanzar el envio gratis; sirve para los
// mensajes del checkout ("te faltan X para envio gratis").
//
// El costo logistico del proveedor NO se calcula aqui: vive en
// `Order.providerCost` y es independiente de lo que se le cobra al cliente.

const HttpError = require("../Utils/HttpError.js");

const MIN_FREE_THRESHOLD = 120000; // COP
const STANDARD_SHIPPING = 30000; // COP

/**
 * Calcula el envio a partir del subtotal elegible.
 * @param {number} subtotal - Subtotal en COP (entero >= 0).
 * @returns {{ shippingCost: number, shippingFree: boolean, remaining: number }}
 */
function calculateShipping(subtotal) {
  const base = Math.round(Number(subtotal));
  if (!Number.isFinite(base) || base < 0) {
    throw new HttpError(400, "Subtotal invalido para calcular el envio");
  }

  if (base < MIN_FREE_THRESHOLD) {
    return {
      shippingCost: STANDARD_SHIPPING,
      shippingFree: false,
      remaining: MIN_FREE_THRESHOLD - base,
    };
  }

  return {
    shippingCost: 0,
    shippingFree: true,
    remaining: 0,
  };
}

module.exports = {
  calculateShipping,
  MIN_FREE_THRESHOLD,
  STANDARD_SHIPPING,
};
