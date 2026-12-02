"use server";

import { revalidatePath, updateTag } from "next/cache";
import { CATALOG_TAG, categoriesTag } from "@/services/catalog/tags";

// Invalidación on-demand de la tienda tras una mutación del panel.
//
// `updateTag` expira el caché de forma inmediata (el siguiente request espera
// datos frescos en vez de servir contenido viejo), ideal para "leer lo que
// acabo de escribir". `revalidatePath` purga además el ISR de la portada y el
// listado.
//
// Es idempotente y barata: se puede llamar en cada guardado del catálogo.
export async function revalidateCatalog(): Promise<void> {
  updateTag(CATALOG_TAG);
  updateTag(categoriesTag());

  revalidatePath("/");
  revalidatePath("/productos");
  revalidatePath("/producto/[slug]", "page");
}