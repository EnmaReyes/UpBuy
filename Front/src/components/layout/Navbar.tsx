"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MorphicNavbar,
  type NavItem,
} from "@/components/kokonutui/morphic-navbar";
import { AccountButton } from "@/components/layout/AccountButton";
import { NotificationButton } from "@/components/layout/NotificationButton";
import { CartButton } from "@/components/cart/CartButton";
import {
  CATEGORIES_HREF,
  STYLE_SECTION_HASH,
  scrollToStyleSection,
  useCategoriesSection,
} from "@/hooks/use-categories-section";

// No se incluye "Novedades" ni orden por precio: el backend no expone esos
// filtros (solo `q`, `category` y `featured`), así que el catálogo los resuelve
// con sus propias pills y búsqueda.
//
// "Categorías" no navega: hace scroll a la sección de la Home. Su clave lleva
// el hash para que el enlace sea válido y compartible, pero el `onNavigate`
// que se añade más abajo intercepta el clic.
const NAV_ITEMS: Record<string, NavItem> = {
  "/": { name: "Inicio" },
  "/productos": { name: "Tienda" },
  [CATEGORIES_HREF]: { name: "Categorías", ariaCurrent: "location" },
  "/nosotros": { name: "Nosotros" },
  "/contacto": { name: "Contacto" },
};

// Navbar superior de escritorio. Por debajo de `md` desaparece: la navegacion
// vive en MobileTabBar y MobileMenu. El componente sigue montado en movil para
// que el efecto del hash de "Categorias" complete el scroll desde otra ruta.
export function Navbar() {
  const pathname = usePathname();
  const { goToStyleSection } = useCategoriesSection();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // En la Home el navbar se integra al Hero oscuro; en el resto de páginas
  // arranca sólido para que el texto claro no quede sobre fondos crema.
  const solid = scrolled || pathname !== "/";
  // En el dashboard de usuario el logo va un 30% más grande en escritorio.
  const isAccountArea = pathname.startsWith("/cuenta");

  const navItems = useMemo(() => {
    const items: Record<string, NavItem> = { ...NAV_ITEMS };
    const categories = items[CATEGORIES_HREF];
    if (categories) {
      items[CATEGORIES_HREF] = { ...categories, onNavigate: goToStyleSection };
    }
    return items;
  }, [goToStyleSection]);

  // Al llegar a la Home con el hash en la URL (clic desde otra ruta, enlace
  // compartido o recarga) se hace el scroll aquí. El efecto corre después del
  // commit, cuando la sección ya existe; el frame extra deja asentar el layout.
  useEffect(() => {
    if (pathname !== "/" || window.location.hash !== STYLE_SECTION_HASH) {
      return;
    }
    const frame = requestAnimationFrame(scrollToStyleSection);
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 hidden transition-colors duration-300 md:block",
        solid
          ? "bg-carbon/95 backdrop-blur-sm border-b border-cream/10"
          : "bg-transparent",
      )}
    >
      <div className="mx-auto grid h-16 max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:px-6 lg:px-10">
        <Link
          href="/"
          aria-label="UPBUY — Inicio"
          className="group flex shrink-0 items-center gap-1.5 justify-self-start"
        >
          <span className="font-heading text-lg font-bold tracking-tight text-cream sm:text-xl">
            <img
              src="/LogoTipo.png"
              alt="UPBUY"
              className="h-[64px] w-auto sm:h-[72px]"
            />
          </span>
          <span
            aria-hidden="true"
            className="mb-2 size-1.5 rounded-full bg-terracotta transition-transform duration-200 group-hover:scale-125 motion-reduce:transition-none"
          />
        </Link>

        {/* Split Nav de Kokonut UI: píldoras que se separan alrededor del
            enlace activo, con hover animado, scrub y proyección de flick. */}
        <div className="flex min-w-0 justify-center md:col-start-2">
          <MorphicNavbar
            className="px-0 py-0"
            defaultPath=""
            focusFallbackPath={isAccountArea ? "/" : undefined}
            items={navItems}
          />
        </div>

        <div className="col-start-3 flex items-center justify-end gap-0.5 sm:gap-2">
          <IconButton label="Buscar" href="/productos">
            <Search className="h-5 w-5" aria-hidden="true" />
          </IconButton>
          <AccountButton />
          <NotificationButton />
          <CartButton />
        </div>
      </div>
    </header>
  );
}

function IconButton({
  children,
  href,
  label,
}: {
  children: React.ReactNode;
  href: string;
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className="flex h-11 w-11 items-center justify-center rounded-xl text-cream transition-colors hover:bg-cream/10"
    >
      {children}
    </Link>
  );
}
