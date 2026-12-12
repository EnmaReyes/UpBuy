"use client";

import { useEffect } from "react";
import { trackPurchase, type MetaContentItem } from "@/lib/meta-pixel";

// Emite `Purchase` una sola vez por pedido.
//
// El evento se dispara cuando el pedido queda confirmado en pantalla, no cuando
// el dinero entra: en contra entrega el cobro ocurre al recibir y en Wompi lo
// confirma el webhook aparte. Se deduplica en localStorage con el id del pedido
// para no contar dos veces si el cliente recarga la pagina.
const PURCHASE_STORAGE_PREFIX = "upbuy.meta.purchase.";

export function MetaPurchase({
  orderId,
  items,
  total,
  currency,
}: {
  orderId: string;
  items: MetaContentItem[];
  total: number;
  currency: string;
}) {
  useEffect(() => {
    if (items.length === 0) return;

    const key = `${PURCHASE_STORAGE_PREFIX}${orderId}`;
    try {
      if (window.localStorage.getItem(key)) return;
    } catch {
      // Sin almacenamiento no se puede deduplicar: se emite una vez por montaje.
    }

    trackPurchase(orderId, items, total, currency);

    try {
      window.localStorage.setItem(key, new Date().toISOString());
    } catch {
      // Ignorado: la deduplicacion es una mejora, no un requisito.
    }
  }, [orderId, items, total, currency]);

  return null;
}
