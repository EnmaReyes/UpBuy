"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, Smartphone } from "lucide-react";
import { SafeImage } from "@/components/shared/SafeImage";
import { useInstall } from "@/components/pwa/InstallProvider";
import { usePrefersReducedMotion } from "@/lib/use-prefers-reduced-motion";
import { formatPrice } from "@/lib/format";
import type { ProductCardData } from "@/types/catalog";

// Intervalo del carrusel pedido para el hero.
const ROTATE_MS = 3000;

type SlideKey = "featured" | "install";

// Tarjeta inferior del hero. Rota entre el producto destacado y la invitacion a
// instalar la app, con el mismo tamano que tenia la tarjeta del producto.
// - Cross-fade sutil (opacidad + un desplazamiento minimo), respetando
//   `prefers-reduced-motion` (solo opacidad).
// - Se pausa al pasar el cursor o al enfocar, y con la pestana en segundo plano.
export function HeroHighlights({ featured }: { featured: ProductCardData | null }) {
  const shouldReduceMotion = usePrefersReducedMotion();
  const { ready, isStandalone, canInstall, promptInstall, openInstallSheet } =
    useInstall();
  const [index, setIndex] = useState(0);
  const [pausedByUser, setPausedByUser] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);

  const featuredKey = featured ? (featured.slug ?? featured.sku) : null;
  const featuredHref = featuredKey ? `/producto/${featuredKey}` : "/productos";

  const showInstall = ready && !isStandalone;

  const slides: SlideKey[] = [];
  if (featured) slides.push("featured");
  if (showInstall) slides.push("install");

  // Pausa mientras la pestana esta oculta.
  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Avance automatico.
  useEffect(() => {
    if (slides.length < 2 || pausedByUser || pageHidden) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [slides.length, pausedByUser, pageHidden]);

  if (slides.length === 0) return null;

  const activeIndex = slides.length > 0 ? index % slides.length : 0;
  const activeSlide = slides[activeIndex];

  const handleInstall = async () => {
    if (canInstall) {
      await promptInstall();
      return;
    }
    openInstallSheet();
  };

  return (
    <div
      className="absolute inset-x-4 bottom-4 h-[5.5rem] sm:inset-x-6 sm:bottom-6"
      onMouseEnter={() => setPausedByUser(true)}
      onMouseLeave={() => setPausedByUser(false)}
      onFocus={() => setPausedByUser(true)}
      onBlur={() => setPausedByUser(false)}
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={activeSlide}
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -10 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="absolute inset-0"
        >
          {activeSlide === "featured" && featured ? (
            <Link
              href={featuredHref}
              className="flex h-full w-full items-center gap-4 rounded-xl bg-cream/95 p-3 pr-5 text-carbon transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
            >
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-white">
                <SafeImage
                  src={featured.image}
                  alt=""
                  eager
                  className="absolute inset-0 h-full w-full object-contain p-1"
                  fallback={
                    <span className="absolute inset-0 flex items-center justify-center text-[8px] font-semibold tracking-[0.14em] text-coffee-deep uppercase">
                      Foto
                    </span>
                  }
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold tracking-[0.2em] text-coffee-deep uppercase">
                  Producto destacado
                </p>
                <p className="mt-1 truncate font-heading text-base font-semibold">
                  {featured.name}
                </p>
                <p className="text-sm font-semibold [font-variant-numeric:tabular-nums]">
                  {formatPrice(featured.price)}
                </p>
              </div>
              <ArrowUpRight
                className="h-5 w-5 shrink-0 text-coffee-deep"
                aria-hidden="true"
              />
            </Link>
          ) : (
            <button
              type="button"
              onClick={handleInstall}
              className="flex h-full w-full cursor-pointer items-center gap-4 rounded-xl bg-cream/95 p-3 pr-5 text-left text-carbon transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
            >
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-terracotta/15 text-terracotta-deep">
                <Smartphone className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold tracking-[0.2em] text-coffee-deep uppercase">
                  App UPBUY
                </p>
                <p className="mt-1 truncate font-heading text-base font-semibold">
                  Instálala en tu móvil
                </p>
                <p className="text-sm font-semibold text-coffee-deep">
                  UPBUY, accede a tu manera
                </p>
              </div>
              <ArrowUpRight
                className="h-5 w-5 shrink-0 text-coffee-deep"
                aria-hidden="true"
              />
            </button>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
