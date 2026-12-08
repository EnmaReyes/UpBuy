"use client";

/**
 * @author: @dorianbaffier (Kokonut UI - Contact Sheet)
 * @description: ImageLoupe — lupa de producto derivada del loupe de Contact Sheet.
 * @license: MIT
 * @website: https://kokonutui.com
 *
 * Adaptado en el proyecto: en lugar de la hoja de contactos completa, expone
 * solo la lupa sobre una imagen. El componente es el marco: recibe la imagen
 * como `children`, dibuja el boton de encendido/apagado y la lente.
 */

import { ZoomIn } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Cuanto amplia la lupa y su tamano en px. */
const ZOOM = 3;
const LOUPE = 210;
const STORAGE_KEY = "upbuy.gallery.loupe";

export type ImageLoupeProps = {
  /** Imagen que se amplia (misma URL que `children`). */
  src: string;
  /** Proporcion natural (ancho / alto) de la imagen. */
  ratio: number;
  /** Encendida por defecto; se recuerda en `localStorage`. */
  defaultOn?: boolean;
  /** Clases y estilo del marco (tamano, orden en el grid, etc.). */
  frameClassName?: string;
  frameStyle?: CSSProperties;
  className?: string;
  /** La imagen ya montada dentro del marco. */
  children: ReactNode;
};

interface Lens {
  left: number;
  top: number;
  size: string;
  position: string;
}

/**
 * Lupa de producto: al pasar el mouse por el marco muestra un circulo que
 * amplia la zona bajo el cursor. Solo actua con puntero de mouse (nunca en
 * tactil) y solo dentro del marco de la imagen grande.
 */
export default function ImageLoupe({
  src,
  ratio,
  defaultOn = true,
  frameClassName,
  frameStyle,
  className,
  children,
}: ImageLoupeProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(defaultOn);
  const [lens, setLens] = useState<Lens | null>(null);
  const reduceMotion = Boolean(useReducedMotion());

  // La preferencia se lee en un efecto (no en el render) para no romper la
  // hidratacion: el servidor no conoce localStorage.
  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored !== null) setOn(stored === "1");
  }, []);

  const toggle = () => {
    setOn((current) => {
      const next = !current;
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      return next;
    });
    setLens(null);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    // En tactil no hay lupa: el detalle usa el visor a pantalla completa.
    if (!on || event.pointerType !== "mouse") {
      if (lens) setLens(null);
      return;
    }
    const frame = frameRef.current;
    if (!frame) return;

    const rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // Rect que ocupa la imagen dentro del marco con `object-contain`. La imagen
    // siempre se muestra completa, asi que puede quedar con franjas.
    const frameRatio = rect.width / rect.height;
    let imgW: number;
    let imgH: number;
    let offX: number;
    let offY: number;
    if (ratio > frameRatio) {
      imgW = rect.width;
      imgH = rect.width / ratio;
      offX = 0;
      offY = (rect.height - imgH) / 2;
    } else {
      imgH = rect.height;
      imgW = rect.height * ratio;
      offX = (rect.width - imgW) / 2;
      offY = 0;
    }

    const px = Math.min(Math.max(event.clientX - rect.left - offX, 0), imgW);
    const py = Math.min(Math.max(event.clientY - rect.top - offY, 0), imgH);

    // La lente se mantiene entera dentro del marco (no se recorta).
    const half = LOUPE / 2;
    const left = Math.min(Math.max(event.clientX - rect.left, half), rect.width - half);
    const top = Math.min(Math.max(event.clientY - rect.top, half), rect.height - half);

    setLens({
      left,
      top,
      size: `${imgW * ZOOM}px ${imgH * ZOOM}px`,
      position: `${half - px * ZOOM}px ${half - py * ZOOM}px`,
    });
  };

  return (
    <div
      className={cn("relative", frameClassName, className)}
      onPointerCancel={() => setLens(null)}
      onPointerLeave={() => setLens(null)}
      onPointerMove={onPointerMove}
      ref={frameRef}
      style={frameStyle}
    >
      <div className="relative h-full w-full overflow-hidden rounded-xl bg-muted">
        {children}
      </div>

      <button
        type="button"
        aria-label={on ? "Desactivar lupa" : "Activar lupa"}
        aria-pressed={on}
        className="absolute top-3 right-3 z-30 hidden h-11 w-11 items-center justify-center rounded-full bg-cream/90 text-carbon shadow-md backdrop-blur transition-colors hover:bg-cream focus-visible:ring-2 focus-visible:ring-terracotta-deep focus-visible:outline-none lg:flex"
        onClick={toggle}
      >
        <ZoomIn aria-hidden="true" className="h-5 w-5" />
      </button>

      <AnimatePresence>
        {lens ? (
          <motion.div
            animate={{ opacity: 1 }}
            aria-hidden="true"
            className="pointer-events-none absolute z-20 rounded-full border-2 border-terracotta-deep bg-muted bg-no-repeat shadow-[0_8px_24px_rgb(0_0_0/0.35)]"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            style={{
              width: LOUPE,
              height: LOUPE,
              left: lens.left - LOUPE / 2,
              top: lens.top - LOUPE / 2,
              backgroundImage: `url("${src}")`,
              backgroundSize: lens.size,
              backgroundPosition: lens.position,
            }}
            transition={{ duration: reduceMotion ? 0 : 0.12 }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}