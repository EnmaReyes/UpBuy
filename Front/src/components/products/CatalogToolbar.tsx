import Link from "next/link";
import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

type CatalogToolbarProps = {
  total: number;
  activeCategoryName: string | null;
  q: string | null;
  categorySlug: string | null;
  featured: boolean;
  onlyNew: boolean;
  bestSellers: boolean;
  /**
   * Filtro de categorias ya resuelto en el servidor (dropdown). Se recibe como
   * nodo para mantener la barra como Server Component y el filtro como cliente.
   */
  categoryFilter?: ReactNode;
};

// Barra del catalogo: conteo, categorias, busqueda y filtros de curaduria.
// Es un formulario GET nativo: funciona sin JavaScript y los filtros quedan en
// la URL (compartibles e indexables). El backend admite `q`, `category`,
// `featured`, `new`, `sort`, `limit` y `offset`.
//
// Responsive: en movil todo se apila a ancho completo; desde `md` la categoria,
// la busqueda y los chips comparten una sola fila (inline en desktop).
export function CatalogToolbar({
  total,
  activeCategoryName,
  q,
  categorySlug,
  featured,
  onlyNew,
  bestSellers,
  categoryFilter,
}: CatalogToolbarProps) {
  const hasFilters = Boolean(
    q || categorySlug || featured || onlyNew || bestSellers,
  );

  return (
    <div className="border-b border-border pb-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <span className="font-semibold text-carbon tabular-nums">{total}</span>{" "}
          {total === 1 ? "producto" : "productos"}
          {activeCategoryName ? ` en ${activeCategoryName}` : ""}
          {onlyNew ? " recién llegados" : ""}
          {bestSellers ? " ordenados por ventas" : ""}
          {q ? ` para “${q}”` : ""}
        </p>

        {hasFilters ? (
          <Link
            href="/productos"
            className="shrink-0 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-carbon hover:underline"
          >
            Limpiar
          </Link>
        ) : null}
      </div>

      <form
        action="/productos"
        method="get"
        role="search"
        className="flex flex-col gap-3 md:flex-row md:flex-nowrap md:items-center md:gap-2"
      >
        {categoryFilter}
        {categorySlug ? (
          <input type="hidden" name="categoria" value={categorySlug} />
        ) : null}

        <div className="relative w-full md:min-w-0 md:flex-1 lg:min-w-44">
          <label htmlFor="catalog-q" className="sr-only">
            Buscar productos
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="catalog-q"
            name="q"
            type="search"
            defaultValue={q ?? ""}
            placeholder="Buscar por nombre"
            className="h-11 w-full rounded-xl border border-border bg-card pr-3 pl-9 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:h-10 lg:h-11"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap md:gap-1.5">
          <FilterCheckbox
            name="destacados"
            label="Destacados"
            defaultChecked={featured}
          />
          <FilterCheckbox
            name="nuevos"
            label="Novedades"
            defaultChecked={onlyNew}
          />
          <FilterCheckbox
            name="mas_vendidos"
            label="Más vendidos"
            defaultChecked={bestSellers}
          />
        </div>

        <button
          type="submit"
          className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-carbon px-5 text-sm font-semibold text-cream transition-colors hover:bg-terracotta-deep md:h-10 md:w-auto md:flex-none md:px-3.5 md:text-xs lg:h-11 lg:px-5 lg:text-sm"
        >
          Filtrar
        </button>
      </form>
    </div>
  );
}

function FilterCheckbox({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label
      className={cn(
        "flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm text-carbon transition-colors",
        "hover:border-terracotta/60",
        "md:h-10 md:gap-1 md:px-1.5 md:text-xs lg:h-11 lg:gap-2 lg:px-3 lg:text-sm",
      )}
    >
      <input
        type="checkbox"
        name={name}
        value="1"
        defaultChecked={defaultChecked}
        className="h-4 w-4 rounded border-border accent-[#A94200]"
      />
      {label}
    </label>
  );
}