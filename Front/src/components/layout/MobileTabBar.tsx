"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Menu, ShoppingBag, Store, UserRound } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";
import { useCart } from "@/context/cart-context";
import { useSessionProbe } from "@/hooks/use-session-probe";
import { getDashboardRoute } from "@/lib/dashboard-route";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { useMobileMenu } from "@/components/layout/MobileMenuProvider";

type TabKey = "inicio" | "tienda" | "cuenta" | "carrito" | "menu";

// Resorte del indicador: rapido al salir, sin rebote exagerado al frenar.
const SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 } as const;

// Barra inferior movil. Sustituye al navbar superior por debajo de `md`:
// capsula flotante carbon, iconos crema y un circulo terracota que se desliza
// al item activo. Sin texto visible: los nombres van en `aria-label`.
export function MobileTabBar() {
  const pathname = usePathname();
  const { isOpen, toggle } = useMobileMenu();
  const shouldReduceMotion = usePrefersReducedMotion();
  const { user } = useSessionProbe();
  const { count, hydrated } = useCart();

  // Item activo por ruta. En rutas sin item propio (nosotros, checkout,
  // legales...) no se resalta ninguno.
  const routeKey: TabKey | null = (() => {
    if (pathname === "/") return "inicio";
    if (pathname === "/productos" || pathname.startsWith("/producto/")) {
      return "tienda";
    }
    if (pathname === "/carrito") return "carrito";
    if (
      pathname.startsWith("/cuenta") ||
      pathname === "/login" ||
      pathname === "/registro" ||
      pathname.startsWith("/admin")
    ) {
      return "cuenta";
    }
    return null;
  })();

  // Con el drawer abierto el activo es el boton Menu; al cerrar vuelve a la ruta.
  const activeKey: TabKey | null = isOpen ? "menu" : routeKey;

  const hasItems = hydrated && count > 0;
  const accountHref = getDashboardRoute(user);
  const accountLabel = user ? "Mi cuenta" : "Ingresar";
  const cartLabel = hasItems
    ? `Carrito, ${count} ${count === 1 ? "producto" : "productos"}`
    : "Carrito";

  return (
    <motion.nav
      aria-label="Navegación principal móvil"
      data-animate
      initial={shouldReduceMotion ? false : { y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={
        shouldReduceMotion
          ? { duration: 0 }
          : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
      }
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[55] md:hidden"
    >
      <div className="grid h-16 grid-cols-5 overflow-visible rounded-full border border-cream/10 bg-carbon/95 p-2 shadow-[0_18px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl">
        <TabLink
          href="/"
          label="UPBUY — Inicio"
          active={activeKey === "inicio"}
          reduce={shouldReduceMotion}
        >
          <Image
            src="/LogoTipo.png"
            alt=""
            width={28}
            height={28}
            className="relative z-10 h-7 w-7 object-contain"
          />
        </TabLink>

        <TabLink
          href="/productos"
          label="Tienda"
          active={activeKey === "tienda"}
          reduce={shouldReduceMotion}
        >
          <Store className="relative z-10 h-5 w-5" aria-hidden="true" />
        </TabLink>

        <TabLink
          href={accountHref}
          label={accountLabel}
          active={activeKey === "cuenta"}
          reduce={shouldReduceMotion}
        >
          {user ? (
            <UserAvatar
              user={user}
              size="sm"
              ariaLabel={accountLabel}
              className="relative z-10"
            />
          ) : (
            <UserRound className="relative z-10 h-5 w-5" aria-hidden="true" />
          )}
        </TabLink>

        <TabLink
          href="/carrito"
          label={cartLabel}
          active={activeKey === "carrito"}
          reduce={shouldReduceMotion}
        >
          <span className="relative z-10 flex items-center justify-center">
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            {hasItems ? (
              <span
                aria-hidden="true"
                className="absolute -top-2 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-terracotta px-1 text-[10px] font-bold text-carbon [font-variant-numeric:tabular-nums]"
              >
                {count > 99 ? "99+" : count}
              </span>
            ) : null}
          </span>
        </TabLink>

        <TabButton
          label={isOpen ? "Cerrar menú" : "Abrir menú"}
          active={activeKey === "menu"}
          reduce={shouldReduceMotion}
          expanded={isOpen}
          onClick={toggle}
        >
          <Menu className="relative z-10 h-5 w-5" aria-hidden="true" />
        </TabButton>
      </div>
    </motion.nav>
  );
}

// Circulo seleccionador. Con movimiento reducido se pinta estatico: nada de
// resorte ni interpolacion de posicion.
function TabIndicator({ reduce }: { reduce: boolean }) {
  if (reduce) {
    return (
      <span
        aria-hidden="true"
        className="absolute inset-0 m-auto size-11 rounded-full bg-terracotta"
      />
    );
  }

  return (
    <motion.span
      aria-hidden="true"
      layoutId="upbuy-mobile-tab-indicator"
      initial={false}
      transition={SPRING}
      className="absolute inset-0 m-auto size-11 rounded-full bg-terracotta shadow-[0_10px_30px_-10px_rgba(211,84,0,0.9)]"
    />
  );
}

const TAB_CLASS =
  "relative flex h-12 w-full items-center justify-center rounded-full text-cream/60 outline-none transition-transform duration-150 active:scale-90 focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-carbon motion-reduce:transition-none motion-reduce:active:scale-100";

function TabLink({
  href,
  label,
  active,
  reduce,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  reduce: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={cn(TAB_CLASS, active && "text-cream")}
    >
      {active ? <TabIndicator reduce={reduce} /> : null}
      {children}
    </Link>
  );
}

function TabButton({
  label,
  active,
  reduce,
  expanded,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  reduce: boolean;
  expanded: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      aria-controls="menu-movil"
      className={cn(TAB_CLASS, active && "text-cream")}
    >
      {active ? <TabIndicator reduce={reduce} /> : null}
      {children}
    </button>
  );
}
