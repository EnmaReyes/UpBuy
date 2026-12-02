// Etiquetas de caché del catálogo público.
//
// Se aplican en `apiFetch` (option `tags`) y permiten invalidar on-demand la
// tienda cuando el admin cambia visibilidad, precio o curaduría. El namespace
// `catalog` es el tag "paraguas": invalidarlo refresca portada, listado,
// detalle y categorías de una sola vez.

export const CATALOG_TAG = "catalog";

export const categoriesTag = (): string => "catalog:categories";

export const productTag = (slug: string): string => `catalog:product:${slug}`;