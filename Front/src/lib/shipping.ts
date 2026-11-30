// Politica de envio al cliente (espejo de Back/Services/shippingService.js).
//
// El backend es la fuente de verdad: recalcula y valida el envio al crear el
// pedido y es quien cobra en Wompi. Esta logica SOLO sirve para previsualizar
// en carrito/checkout mientras el usuario arma su pedido; nunca se envia al
// backend ni se usa para construir el total que se cobra.
//
// Regla nacional plana (COP enteros):
//   - subtotal < 120.000  -> envio 30.000
//   - subtotal >= 120.000 -> envio gratis

export const SHIPPING_FREE_THRESHOLD = 120_000;
export const SHIPPING_STANDARD_COST = 30_000;

export type ShippingPreview = {
  /** Costo de envio en COP enteros. */
  shippingCost: number;
  /** true si el subtotal alcanza el umbral de envio gratis. */
  shippingFree: boolean;
  /** Cuanto falta para el envio gratis; 0 si ya es gratis. */
  remaining: number;
};

/** Previsualiza el envio a partir del subtotal elegible (sin descuento manual). */
export function calculateShippingPreview(subtotal: number): ShippingPreview {
  const base = Math.max(0, Math.round(Number(subtotal) || 0));

  if (base < SHIPPING_FREE_THRESHOLD) {
    return {
      shippingCost: SHIPPING_STANDARD_COST,
      shippingFree: false,
      remaining: SHIPPING_FREE_THRESHOLD - base,
    };
  }

  return { shippingCost: 0, shippingFree: true, remaining: 0 };
}
