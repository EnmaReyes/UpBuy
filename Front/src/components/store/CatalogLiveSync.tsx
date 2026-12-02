"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  CATALOG_CHANNEL,
  CATALOG_STORAGE_KEY,
} from "@/services/catalog/notify";

// Sincronización en vivo de la tienda con el catálogo.
//
// - Consulta `/api/catalog/version` cada 25 s SOLO con la pestaña visible.
//   Es una consulta barata (un `MAX(updatedAt)`); si cambia, refresca la ruta.
// - Escucha el aviso instantáneo del panel en el mismo navegador
//   (BroadcastChannel + `storage`) y refresca sin esperar al polling.
// - Al volver a la pestaña refresca de inmediato.
//
// Solo actúa en páginas de catálogo: no molesta en carrito, checkout ni cuenta.

const POLL_MS = 25_000;

function isCatalogPage(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === "/" ||
    pathname === "/productos" ||
    pathname.startsWith("/productos/") ||
    pathname.startsWith("/producto/")
  );
}

export function CatalogLiveSync() {
  const router = useRouter();
  const pathname = usePathname();
  const enabled = isCatalogPage(pathname);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let version: string | null = null;
    let hasBaseline = false;
    let channel: BroadcastChannel | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const refresh = () => {
      if (active) router.refresh();
    };

    const check = async () => {
      if (!active || document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/catalog/version", {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;

        const data = (await response.json()) as { updatedAt?: string | null };
        const next =
          typeof data?.updatedAt === "string" && data.updatedAt
            ? data.updatedAt
            : null;

        if (next && hasBaseline && next !== version) refresh();
        if (next) version = next;
        hasBaseline = true;
      } catch {
        // Sin red o backend caído: la tienda sigue con lo que ya tiene.
      }
    };

    const schedule = () => {
      clearTimer();
      if (!active || document.visibilityState !== "visible") return;
      timer = setTimeout(async () => {
        await check();
        schedule();
      }, POLL_MS);
    };

    const start = () => {
      if (!active || document.visibilityState !== "visible") return;
      clearTimer();
      void check().finally(schedule);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") start();
      else clearTimer();
    };

    const onFocus = () => {
      void check();
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === CATALOG_STORAGE_KEY) refresh();
    };

    try {
      channel = new BroadcastChannel(CATALOG_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        if (event.data?.type === "catalog-changed") refresh();
      };
    } catch {
      channel = null;
    }

    start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);

    return () => {
      active = false;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      if (channel) channel.close();
    };
  }, [enabled, router]);

  return null;
}