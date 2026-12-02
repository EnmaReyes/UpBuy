"use client";

import { revalidateCatalog } from "@/services/catalog/revalidate";

// Aviso de cambio de catálogo desde el panel.
//
// Hace dos cosas:
//  1) Invalida el caché del servidor (Server Action `revalidateCatalog`).
//  2) Avisa a las pestañas de la tienda abiertas en el mismo navegador para
//     que se refresquen al instante (BroadcastChannel + evento `storage`).
//
// Otros navegadores se enteran por el polling de `CatalogLiveSync`.

export const CATALOG_CHANNEL = "upbuy.catalog";
export const CATALOG_STORAGE_KEY = "upbuy.catalog.version";

export function broadcastCatalogChange(): void {
  if (typeof window === "undefined") return;

  const stamp = String(Date.now());

  try {
    window.localStorage.setItem(CATALOG_STORAGE_KEY, stamp);
  } catch {
    // localStorage puede estar bloqueado (modo privado); el aviso por canal
    // sigue siendo útil.
  }

  try {
    const channel = new BroadcastChannel(CATALOG_CHANNEL);
    channel.postMessage({ type: "catalog-changed", at: stamp });
    channel.close();
  } catch {
    // Navegador sin BroadcastChannel: queda el evento `storage` y el polling.
  }
}

/** Invalida el caché público y avisa a las pestañas abiertas. Nunca lanza. */
export async function notifyCatalogChanged(): Promise<void> {
  broadcastCatalogChange();
  try {
    await revalidateCatalog();
  } catch {
    // Un fallo de revalidación no debe tumbar la mutación del panel.
  }
}