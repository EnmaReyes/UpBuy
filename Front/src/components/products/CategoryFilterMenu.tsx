"use client";

import Link from "next/link";
import { Check, ChevronDown, SlidersHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

// Filtro de categorias compacto del catalogo.
//
// Vive dentro de la barra de filtros (inline en desktop) y abre una lista
// ordenada. Las opciones son enlaces reales de Next: conservan prefetch,
// "abrir en otra pestana", compartir URL e indexacion, y el contrato
// `?categoria=<slug>` no cambia.
//
// El href viene precalculado desde el servidor (no se le pasa una funcion al
// Client Component, que no es serializable).

export type CategoryFilterItem = {
  id: string;
  name: string;
  /** `null` para la opcion "Todas las categorias". */
  slug: string | null;
  href: string;
};

type CategoryFilterMenuProps = {
  items: CategoryFilterItem[];
  /** Slug activo segun la URL; `null` equivale a "Todas". */
  activeSlug: string | null;
};

export function CategoryFilterMenu({
  items,
  activeSlug,
}: CategoryFilterMenuProps) {
  const activeItem = activeSlug
    ? (items.find((item) => item.slug === activeSlug) ?? null)
    : null;
  const triggerLabel = activeItem?.name ?? "Todas las categorías";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Filtrar por categoría: ${triggerLabel}`}
        className={cn(
          "group inline-flex h-11 w-full shrink-0 items-center justify-between gap-3 rounded-xl border px-4 text-sm font-medium transition-colors outline-none focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:w-auto md:gap-1.5 md:px-2.5 md:text-xs lg:h-11 lg:gap-3 lg:px-4 lg:text-sm",
          activeItem
            ? "border-terracotta bg-terracotta/10 text-terracotta-deep"
            : "border-border bg-card text-carbon hover:border-terracotta/60 hover:text-terracotta-deep",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal
            className={cn(
              "h-4 w-4 shrink-0 transition-colors md:hidden lg:block",
              activeItem ? "text-terracotta-deep" : "text-muted-foreground",
            )}
            aria-hidden="true"
          />
          <span className="truncate">{triggerLabel}</span>
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[popup-open]:rotate-180"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        sideOffset={8}
        className="w-64 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-xl shadow-carbon/10"
      >
        <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Categorías
        </p>
        {items.map((item) => {
          const active = item.slug === activeSlug;
          return (
            <DropdownMenuLinkItem
              key={item.id}
              render={<Link href={item.href} />}
              closeOnClick
              aria-current={active ? "page" : undefined}
              className={cn(
                "my-0.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                active
                  ? "bg-terracotta/10 font-semibold text-terracotta-deep"
                  : "text-carbon hover:bg-muted",
              )}
            >
              <span className="flex-1 truncate">{item.name}</span>
              <Check
                className={cn(
                  "h-4 w-4 shrink-0 text-terracotta-deep transition-opacity",
                  active ? "opacity-100" : "opacity-0",
                )}
                aria-hidden="true"
              />
            </DropdownMenuLinkItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}