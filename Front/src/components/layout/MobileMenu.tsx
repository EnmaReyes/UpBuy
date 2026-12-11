"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { Info, LayoutGrid, Mail, Search, X } from "lucide-react";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";
import { NotificationButton } from "@/components/layout/NotificationButton";
import { InstallAppRow } from "@/components/pwa/InstallAppRow";
import { useMobileMenu } from "@/components/layout/MobileMenuProvider";
import {
  CATEGORIES_HREF,
  useCategoriesSection,
} from "@/hooks/use-categories-section";

// Drawer del menu movil. Se renderiza fuera del header para que el
// backdrop-blur de la barra superior no lo encierre. Solo aparece en movil.
export function MobileMenu() {
  const { isOpen, close } = useMobileMenu();
  const shouldReduceMotion = usePrefersReducedMotion();
  const { goToStyleSection } = useCategoriesSection();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Al abrir: foco inicial, trampa de tabulacion, cierre con Escape, bloqueo
  // del scroll y devolucion del foco al disparador al cerrar.
  useEffect(() => {
    if (!isOpen) return;

    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;

      const panel = panelRef.current;
      if (!panel) return;

      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      // Devuelve el foco al disparador del menu (la barra inferior) aunque el
      // drawer se haya abierto por teclado, toque o programa.
      const trigger = document.querySelector<HTMLElement>(
        '[aria-controls="menu-movil"]',
      );
      (trigger ?? previous)?.focus?.();
    };
  }, [isOpen, close]);

  return (
    <AnimatePresence>
      {isOpen ? (
        <>
          <motion.button
            type="button"
            aria-label="Cerrar menú"
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.2 }}
            className="fixed inset-0 z-[59] bg-carbon/60 backdrop-blur-sm md:hidden"
          />

          <motion.div
            ref={panelRef}
            id="menu-movil"
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-movil-titulo"
            initial={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: "100%" }
            }
            animate={{ opacity: 1, x: 0 }}
            exit={
              shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: "100%" }
            }
            transition={{
              duration: shouldReduceMotion ? 0 : 0.25,
              ease: "easeOut",
            }}
            className="fixed inset-y-0 right-0 z-[60] flex w-[min(20rem,calc(100vw-2rem))] flex-col overflow-y-auto bg-carbon p-6 shadow-xl md:hidden"
          >
            <h2 id="menu-movil-titulo" className="sr-only">
              Menú
            </h2>

            <div className="mb-8 flex items-center justify-between">
              <Image
                src="/LogoTipo.png"
                alt="UPBUY"
                width={64}
                height={64}
                className="h-14 w-14 object-contain"
              />
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                aria-label="Cerrar menú"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-cream transition-colors hover:bg-cream/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex flex-col gap-1" aria-label="Navegación móvil">
              <MenuRow
                href={CATEGORIES_HREF}
                label="Categorías"
                icon={LayoutGrid}
                onClick={(event) => {
                  close();
                  goToStyleSection(event);
                }}
              />
              <MenuRow
                href="/productos"
                label="Buscar"
                icon={Search}
                onClick={close}
              />
              <NotificationButton variant="row" onNavigate={close} />
              <InstallAppRow onNavigate={close} />
              <MenuRow
                href="/nosotros"
                label="Nosotros"
                icon={Info}
                onClick={close}
              />
              <MenuRow
                href="/contacto"
                label="Contacto"
                icon={Mail}
                onClick={close}
              />
            </nav>
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  );
}

function MenuRow({
  href,
  label,
  icon: Icon,
  onClick,
}: {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium text-cream/85 transition-colors hover:bg-cream/10 hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
    >
      <Icon className="h-5 w-5 shrink-0 text-cream/60" aria-hidden="true" />
      {label}
    </Link>
  );
}
