import { apiFetch, ApiError } from "@/services/api/client";
import { normalizeImageUrl } from "@/lib/image-url";
import { CATALOG_TAG, categoriesTag, productTag } from "@/services/catalog/tags";
import type {
  CatalogQuery,
  Category,
  PaginatedProducts,
  ProductImageRef,
  PublicProduct,
} from "@/types/catalog";

// Servicio del catálogo público. Único punto que conoce las rutas del backend:
// si cambian, solo se toca este archivo.

const DEFAULT_LIMIT = 12;

export async function listProducts(
  query: CatalogQuery = {},
): Promise<PaginatedProducts> {
  // El listado vive en una página `force-dynamic`: sin caché propia para que la
  // visibilidad de un producto se refleje al instante.
  return apiFetch<PaginatedProducts>("/api/products", {
    query: {
      q: query.q,
      category: query.category,
      featured: query.featured ? "true" : undefined,
      new: query.onlyNew ? "1" : undefined,
      sort: query.sort,
      limit: query.limit ?? DEFAULT_LIMIT,
      offset: query.offset ?? 0,
    },
    revalidate: 0,
    tags: [CATALOG_TAG],
  });
}

/** Devuelve `null` si el producto no existe (404). Otros errores se propagan. */
export async function getProductBySlug(
  slug: string,
): Promise<PublicProduct | null> {
  try {
    return await apiFetch<PublicProduct>(
      `/api/products/${encodeURIComponent(slug)}`,
      {
        // El detalle es dinámico: un producto oculto debe dejar de responder
        // de inmediato, sin ventana de caché.
        revalidate: 0,
        tags: [CATALOG_TAG, productTag(slug)],
      },
    );
  } catch (error) {
    if (error instanceof ApiError && error.isNotFound) return null;
    throw error;
  }
}

export async function listCategories(): Promise<Category[]> {
  const data = await apiFetch<{ categories: Category[] }>("/api/categories", {
    tags: [CATALOG_TAG, categoriesTag()],
  });
  return data.categories ?? [];
}

/** Primera URL utilizable de las imágenes del producto. */
export function getCoverImage(product: {
  images?: ProductImageRef[];
}): string | null {
  const first = product.images?.[0];
  if (!first) return null;
  const raw = typeof first === "string" ? first : first.url;
  return normalizeImageUrl(raw);
}

/** Normaliza `images` a una lista de URLs válidas. */
export function getImageUrls(images?: ProductImageRef[]): string[] {
  if (!images) return [];
  return images
    .map((image) =>
      normalizeImageUrl(typeof image === "string" ? image : image?.url),
    )
    .filter((url): url is string => Boolean(url));
}