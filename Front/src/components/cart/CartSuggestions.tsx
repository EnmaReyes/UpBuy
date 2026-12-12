"use client";

import { useEffect, useMemo, useState } from "react";
import { Sparkles, Truck, X } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { formatPrice } from "@/lib/format";
import { SHIPPING_FREE_THRESHOLD } from "@/lib/shipping";
import { getCartRecommendations } from "@/services/catalog/recommendations";
import { toCardData } from "@/services/catalog/mappers";
import { ProductCard } from "@/components/products/ProductCard";
import type { CartRecommendations } from "@/types/catalog";

// Sugerencias del carrito.
//
// El backend agrupa los productos por proveedor mayorista y devuelve piezas
// del mayorista dominante. Aquí solo se muestra el aviso y las tarjetas: el
// mayorista en sí nunca se nombra.
//
// - Con subtotal bajo el umbral de envío gratis, el aviso se plantea como
//   ahorro de envío.
// - Con subtotal alto, la recomendación es suave y se puede descartar.
// - Nunca se muestra si el backend no devuelve sugerencias (sin mayorista o
//   sin productos disponibles).

const DEBOUNCE_MS = 300;

export function CartSuggestions() {
  const { items, subtotal, hydrated } = useCart();
  const [data, setData] = useState<CartRecommendations | null>(null);
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(
    null,
  );

  // Firma estable del contenido del carrito: cambiar cantidades no vuelve a
  // consultar; agregar o quitar productos sí.
  const signature = useMemo(
    () =>
      Array.from(new Set(items.map((item) => item.productId)))
        .sort()
        .join(","),
    [items],
  );

  useEffect(() => {
    if (!hydrated || !signature) {
      setData(null);
      return;
    }

    // Evita mostrar sugerencias de un carrito anterior mientras llega la
    // respuesta del carrito actual.
    setData(null);

    const ids = signature.split(",");
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await getCartRecommendations(ids);
        if (!cancelled) setData(result);
      } catch {
        // Es un widget optimista: si el backend no responde, no rompe el
        // carrito ni muestra un error.
        if (!cancelled) setData(null);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [signature, hydrated]);

  const products = useMemo(
    () => (data?.products ?? []).map((product) => toCardData(product)),
    [data],
  );

  // Al cambiar el carrito, un descarte anterior deja de aplicar.
  useEffect(() => {
    setDismissedSignature(null);
  }, [signature]);

  if (!hydrated || products.length === 0) return null;
  if (dismissedSignature === signature) return null;

  const belowThreshold = subtotal < SHIPPING_FREE_THRESHOLD;
  const multipleSuppliers = (data?.cartWholesaleSupplierCount ?? 0) > 1;
  const remaining = Math.max(SHIPPING_FREE_THRESHOLD - subtotal, 0);

  return (
    <section
      aria-labelledby="cart-suggestions-title"
      className="mt-8 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-terracotta/10 text-terracotta-deep"
        >
          {belowThreshold ? (
            <Truck className="h-5 w-5" />
          ) : (
            <Sparkles className="h-5 w-5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <h2
            id="cart-suggestions-title"
            className="font-heading text-base font-semibold text-carbon"
          >
            {belowThreshold
              ? "Ahorra el envío con piezas del mismo proveedor"
              : "Completa tu pedido"}
          </h2>
          <p
            aria-live="polite"
            className="mt-1 text-sm leading-relaxed text-muted-foreground"
          >
            {belowThreshold
              ? `Te faltan ${formatPrice(remaining)} para envío gratis. Estas piezas salen del mismo origen que tu carrito, así no se divide el despacho.`
              : multipleSuppliers
                ? "Tu carrito combina varios orígenes de despacho. Estas piezas vienen del mismo proveedor que la mayoría de tu pedido."
                : "Piezas que se despachan junto con tu pedido, del mismo proveedor."}
          </p>
        </div>

        {!belowThreshold ? (
          <button
            type="button"
            onClick={() => setDismissedSignature(signature)}
            aria-label="Ocultar sugerencias"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {products.map((product) => (
          <li key={product.id} className="min-w-0">
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
