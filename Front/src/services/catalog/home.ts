import { apiFetch } from "@/services/api/client";
import { CATALOG_TAG } from "@/services/catalog/tags";
import type { HomePayload } from "@/types/catalog";

// Portada pública: las tres secciones curadas + categorías. Una sola llamada
// para que todo el render sea coherente; ISR de 60 s con invalidación on-demand
// (tag `catalog`) para que un cambio de visibilidad se vea al instante.
export async function getHomePayload(): Promise<HomePayload> {
  return apiFetch<HomePayload>("/api/home", {
    revalidate: 60,
    tags: [CATALOG_TAG],
  });
}