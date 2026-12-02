import { revalidatePath, revalidateTag } from "next/cache";
import { CATALOG_TAG, categoriesTag } from "@/services/catalog/tags";

// Invalidación del catálogo desde el backend (cron de sincronización, políticas
// automáticas de proveedor, etc.). El panel usa la Server Action
// `revalidateCatalog`; este endpoint cubre las mutaciones que no pasan por el
// navegador.
//
// Seguridad: exige la cabecera `x-upbuy-revalidate-secret` igual a
// CATALOG_REVALIDATE_SECRET. Sin secreto configurado responde 503 y no hace
// nada (falla cerrado).

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.CATALOG_REVALIDATE_SECRET ?? "";
  if (!secret) {
    return Response.json(
      { revalidated: false, message: "Revalidación no configurada" },
      { status: 503 },
    );
  }

  const provided = request.headers.get("x-upbuy-revalidate-secret") ?? "";
  if (!safeEqual(provided, secret)) {
    return Response.json(
      { revalidated: false, message: "No autorizado" },
      { status: 401 },
    );
  }

  revalidateTag(CATALOG_TAG, { expire: 0 });
  revalidateTag(categoriesTag(), { expire: 0 });
  revalidatePath("/");
  revalidatePath("/productos");
  revalidatePath("/producto/[slug]", "page");

  return Response.json({ revalidated: true, now: Date.now() });
}