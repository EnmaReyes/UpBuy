import { apiFetch } from "@/services/api/client";
import type { CartRecommendations } from "@/types/catalog";

// Recomendaciones del carrito por proveedor mayorista. Es una lectura pública
// (sin cookies): el backend resuelve el mayorista y devuelve solo productos.
export async function getCartRecommendations(
  productIds: string[],
): Promise<CartRecommendations> {
  return apiFetch<CartRecommendations>("/api/recommendations", {
    query: {
      ids: productIds.join(","),
      limit: 4,
    },
    // El carrito cambia seguido: no reutilizar una respuesta vieja.
    revalidate: 0,
  });
}
