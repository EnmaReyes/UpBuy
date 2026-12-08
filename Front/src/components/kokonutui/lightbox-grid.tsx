"use client";

/**
 * @author: @dorianbaffier (Kokonut UI - Lightbox Grid)
 * @description: ImageLightbox — visor a pantalla completa derivado de Lightbox Grid.
 * @license: MIT
 * @website: https://kokonutui.com
 *
 * Adaptado en el proyecto: en lugar de una grilla de demos, expone un visor de
 * una imagen con transicion de expansion desde el rect de origen, zoom
 * (botones / doble toque / pinch), prev-next, cierre y swipe. Las imagenes son
 * de CDN arbitrarias, por eso usa `SafeImage` en vez de `next/image`.
 */

import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { SafeImage } from "@/components/shared/SafeImage";
import { cn } from "@/lib/utils";

export type LightboxImage = {
  src: string;
  alt: string;
  /** Proporcion natural (ancho / alto). */
  ratio: number;
};

export type ImageLightboxProps = {
  images: LightboxImage[];
  /** Imagen inicial. */
  index: number;
  /** Rect de la tarjeta que abrio el visor (para la expansion). */
  origin: DOMRect | null;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
};

const EASE: [number, number, number, number] = [0.23, 1, 0.32, 1];
const OPEN = { type: "spring", duration: 0.5, bounce: 0.12 } as const;
const CLOSE = { type: "spring", duration: 0.42, bounce: 0.08 } as const;
const SETTLE = { type: "spring", duration: 0.35, bounce: 0.2 } as const;
const MARGIN = 48;
const MARGIN_SMALL = 12;
const CAPTION_ROOM = 68;
const OPEN_RADIUS = 12;
const ORIGIN_RADIUS = 14;
const DISMISS_DISTANCE = 110;
const DISMISS_SPEED = 0.55;
const SWIPE_SPEED = 0.45;
const AXIS_LOCK = 6;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.5;
const DOUBLE_TAP_ZOOM = 2.5;
const TAP_WINDOW = 300;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Frame {
  x: number;
  y: number;
  scale: number;
  clip: string;
}

/** Donde cae una imagen de esta proporcion, encajada en la ventana. */
function fitRect(ratio: number): Rect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = vw < 640 ? MARGIN_SMALL : MARGIN;
  const maxW = vw - margin * 2;
  const maxH = vh - margin * 2 - CAPTION_ROOM;
  const width = Math.min(maxW, maxH * ratio);
  const height = width / ratio;
  return {
    left: (vw - width) / 2,
    top: (vh - CAPTION_ROOM - height) / 2,
    width,
    height,
  };
}

const openClip = () => `inset(0px 0px 0px 0px round ${OPEN_RADIUS}px)`;

/**
 * Transform y recorte para que la imagen abierta arranque pegada al rect de
 * origen (la tarjeta tocada). Animar de aqui a la identidad es la expansion.
 */
function fromFrame(open: Rect, origin: DOMRect, radius: number): Frame {
  const originRatio = origin.width / origin.height;
  const openRatio = open.width / open.height;
  const coverWidth =
    openRatio > originRatio ? origin.height * openRatio : origin.width;
  const scale = coverWidth / open.width;
  const insetX = (open.width - origin.width / scale) / 2;
  const insetY = (open.height - origin.height / scale) / 2;
  return {
    x: origin.left + origin.width / 2 - (open.left + open.width / 2),
    y: origin.top + origin.height / 2 - (open.top + open.height / 2),
    scale,
    clip: `inset(${insetY}px ${insetX}px ${insetY}px ${insetX}px round ${radius / scale}px)`,
  };
}

function IconButton({
  label,
  onClick,
  className,
  children,
  buttonRef,
  unavailable,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
  buttonRef?: Ref<HTMLButtonElement>;
  unavailable?: boolean;
}) {
  return (
    <button
      aria-disabled={unavailable || undefined}
      aria-label={label}
      className={cn(
        "flex size-11 items-center justify-center rounded-full bg-cream/10 text-cream backdrop-blur transition-[background-color,opacity] duration-150 hover:bg-cream/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta-deep aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-cream/10",
        className,
      )}
      onClick={onClick}
      ref={buttonRef}
      type="button"
    >
      {children}
    </button>
  );
}

function LightboxFallback() {
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(150deg,#EDE0CE_0%,#F5E9D7_45%,#D9C9B3_100%)] p-6 text-center text-[10px] font-semibold tracking-[0.22em] text-coffee-deep/80 uppercase">
      Imagen no disponible
    </span>
  );
}

export default function ImageLightbox({
  images,
  index,
  origin,
  onClose,
  onIndexChange,
}: ImageLightboxProps) {
  const [current, setCurrent] = useState(index);
  const [rect, setRect] = useState<Rect | null>(null);
  const [settled, setSettled] = useState(false);
  const [closing, setClosing] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const reduceMotion = Boolean(useReducedMotion());

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef(0);
  const lastTap = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const drag = useRef<{
    id: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    mode: "pan" | "swipe";
    axis: "x" | "y" | null;
    samples: { x: number; y: number; t: number }[];
    moved: boolean;
  } | null>(null);

  const openX = useMotionValue(0);
  const openY = useMotionValue(0);
  const openScale = useMotionValue(1);
  const clip = useMotionValue(openClip());
  const alpha = useMotionValue(0);
  const fade = useMotionValue(0);
  const zoom = useMotionValue(1);
  const panX = useMotionValue(0);
  const panY = useMotionValue(0);
  const backdrop = useTransform(fade, (value) => value * 0.92);

  // Apertura: de la posicion de origen al rect encajado.
  useEffect(() => {
    const target = fitRect(images[current].ratio);
    setRect(target);
    const from = origin ? fromFrame(target, origin, ORIGIN_RADIUS) : null;
    if (!from || reduceMotion) {
      openX.set(0);
      openY.set(0);
      openScale.set(1);
      clip.set(openClip());
      alpha.set(0);
      fade.set(0);
      animate(alpha, 1, { duration: 0.18 });
      animate(fade, 1, { duration: 0.18 }).then(() => setSettled(true));
      return;
    }
    openX.set(from.x);
    openY.set(from.y);
    openScale.set(from.scale);
    clip.set(from.clip);
    alpha.set(0);
    fade.set(0);
    animate(openX, 0, OPEN);
    animate(openY, 0, OPEN);
    animate(openScale, 1, OPEN);
    animate(clip, openClip(), OPEN);
    animate(alpha, 1, { duration: 0.2 });
    animate(fade, 1, { duration: 0.3, ease: EASE }).then(() => setSettled(true));
    // Solo al montar: la apertura es una sola vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bloquear scroll del fondo y enfocar el cierre.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEffect(() => {
    const onResize = () => setRect(fitRect(images[current].ratio));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [current, images]);

  const clampPanFor = useCallback(
    (value: number) => {
      const maxX = rect ? (rect.width * (value - 1)) / 2 : 0;
      const maxY = rect ? (rect.height * (value - 1)) / 2 : 0;
      panX.set(Math.min(maxX, Math.max(-maxX, panX.get())));
      panY.set(Math.min(maxY, Math.max(-maxY, panY.get())));
    },
    [rect, panX, panY],
  );

  const applyZoom = useCallback(
    (next: number) => {
      const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      setZoomLevel(value);
      animate(zoom, value, SETTLE);
      if (value <= 1.001) {
        animate(panX, 0, SETTLE);
        animate(panY, 0, SETTLE);
      } else {
        clampPanFor(value);
      }
    },
    [clampPanFor, zoom, panX, panY],
  );

  const close = useCallback(
    (velocity?: { x: number; y: number }) => {
      if (closing) return;
      setClosing(true);
      const target = rect;
      const to = origin && target ? fromFrame(target, origin, ORIGIN_RADIUS) : null;
      const finish = () => onClose();
      if (!to || reduceMotion) {
        animate(alpha, 0, { duration: 0.16 });
        animate(fade, 0, { duration: 0.16 }).then(finish);
        return;
      }
      const vx = (velocity?.x ?? 0) * 1000;
      const vy = (velocity?.y ?? 0) * 1000;
      animate(openX, to.x, { ...CLOSE, velocity: vx });
      animate(openY, to.y, { ...CLOSE, velocity: vy });
      animate(openScale, to.scale, CLOSE);
      animate(clip, to.clip, CLOSE);
      animate(alpha, 0, { duration: 0.2 });
      animate(fade, 0, { duration: 0.28, ease: EASE });
      closeTimer.current = window.setTimeout(finish, 420);
    },
    [closing, rect, origin, reduceMotion, openX, openY, openScale, clip, alpha, fade, onClose],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      if (closing) return;
      const next = current + direction;
      if (next < 0 || next >= images.length) return;
      setCurrent(next);
      onIndexChange?.(next);
      zoom.set(1);
      panX.set(0);
      panY.set(0);
      setZoomLevel(1);
      setRect(fitRect(images[next].ratio));
      clip.set(openClip());
      openY.set(0);
      openScale.set(1);
      fade.set(1);
      if (reduceMotion) {
        openX.set(0);
        alpha.set(1);
        return;
      }
      openX.set(direction * 72);
      alpha.set(0);
      animate(openX, 0, { duration: 0.32, ease: EASE });
      animate(alpha, 1, { duration: 0.22, ease: EASE });
    },
    [
      closing,
      current,
      images,
      onIndexChange,
      reduceMotion,
      zoom,
      panX,
      panY,
      clip,
      openY,
      openScale,
      fade,
      openX,
      alpha,
    ],
  );

  const handleTap = () => {
    const now = performance.now();
    if (now - lastTap.current < TAP_WINDOW) {
      applyZoom(zoom.get() > 1.01 ? 1 : DOUBLE_TAP_ZOOM);
      lastTap.current = 0;
    } else {
      lastTap.current = now;
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        zoom: zoom.get(),
      };
      drag.current = null;
      return;
    }
    if (!settled || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: panX.get(),
      startPanY: panY.get(),
      mode: zoom.get() > 1.01 ? "pan" : "swipe",
      axis: null,
      samples: [{ x: event.clientX, y: event.clientY, t: event.timeStamp }],
      moved: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(event.pointerId)) {
      pointers.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
    }

    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const value = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, pinch.current.zoom * (dist / pinch.current.dist)),
      );
      zoom.set(value);
      setZoomLevel(value);
      clampPanFor(value);
      return;
    }

    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    d.moved = d.moved || Math.hypot(dx, dy) > 4;
    d.samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
    if (d.samples.length > 5) d.samples.shift();

    if (d.mode === "pan") {
      panX.set(d.startPanX + dx);
      panY.set(d.startPanY + dy);
      return;
    }

    if (!d.axis) {
      if (Math.hypot(dx, dy) < AXIS_LOCK) return;
      d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }

    if (d.axis === "y") {
      const pull = Math.min(Math.abs(dy) / window.innerHeight, 1);
      openX.set(dx);
      openY.set(dy);
      openScale.set(1 - pull * 0.45);
      fade.set(1 - Math.min(Math.abs(dy) / 360, 1) * 0.85);
    } else {
      const blocked =
        (dx > 0 && current === 0) ||
        (dx < 0 && current === images.length - 1);
      openX.set(blocked ? dx * 0.25 : dx);
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;

    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;

    if (d.mode === "pan") {
      clampPanFor(zoom.get());
      return;
    }

    const first = d.samples[0];
    const last = d.samples.at(-1) ?? first;
    const dt = Math.max(1, last.t - first.t);
    const velocity = { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };

    // Un tap sin movimiento: solo puede ser doble toque para zoom.
    if (!d.moved) {
      handleTap();
      return;
    }

    if (d.axis === "y") {
      const dy = event.clientY - d.startY;
      if (
        Math.abs(dy) > DISMISS_DISTANCE ||
        Math.abs(velocity.y) > DISMISS_SPEED
      ) {
        close(velocity);
        return;
      }
      animate(openX, 0, SETTLE);
      animate(openY, 0, SETTLE);
      animate(openScale, 1, SETTLE);
      animate(fade, 1, { duration: 0.2, ease: EASE });
      return;
    }

    if (d.axis === "x") {
      const dx = event.clientX - d.startX;
      const width = rect?.width ?? 320;
      const far =
        Math.abs(dx) > width * 0.22 || Math.abs(velocity.x) > SWIPE_SPEED;
      if (far && dx < 0 && current < images.length - 1) {
        step(1);
      } else if (far && dx > 0 && current > 0) {
        step(-1);
      } else {
        animate(openX, 0, SETTLE);
      }
    }
  };

  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const naturalRatio = img.naturalWidth / img.naturalHeight;
    const provided = images[current].ratio;
    // Si la proporcion recibida era correcta, no se toca el marco.
    if (Math.abs(naturalRatio - provided) / provided < 0.02) return;
    setRect(fitRect(naturalRatio));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      applyZoom(zoom.get() * ZOOM_STEP);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      applyZoom(zoom.get() / ZOOM_STEP);
    } else if (event.key === "0") {
      event.preventDefault();
      applyZoom(1);
    } else if (event.key === "Tab") {
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLButtonElement>(
          "button:not([disabled])",
        ) ?? [],
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  if (typeof document === "undefined") return null;

  const image = images[current];

  return createPortal(
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: atajos de teclado del visor
    <div
      aria-label={image.alt}
      aria-modal="true"
      className="fixed inset-0 z-[100]"
      onKeyDown={handleKeyDown}
      ref={dialogRef}
      role="dialog"
    >
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-carbon"
        onClick={() => close()}
        style={{ opacity: backdrop }}
      />

      {rect ? (
        <motion.div
          className="absolute touch-none overflow-hidden select-none"
          onLostPointerCapture={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            x: openX,
            y: openY,
            scale: openScale,
            clipPath: clip,
            opacity: alpha,
            willChange: "transform, clip-path",
          }}
        >
          <motion.div className="absolute inset-0" style={{ scale: zoom, x: panX, y: panY }}>
            <SafeImage
              alt={image.alt}
              className="h-full w-full object-contain"
              eager
              fallback={<LightboxFallback />}
              onLoad={handleImageLoad}
              src={image.src}
            />
          </motion.div>
        </motion.div>
      ) : null}

      <motion.div
        className="pointer-events-none absolute inset-0 text-cream"
        style={{ opacity: fade }}
      >
        <div className="pointer-events-auto absolute top-3 right-3 flex items-center gap-3 sm:top-4 sm:right-4">
          <span className="text-sm text-cream/70 tabular-nums">
            {current + 1} / {images.length}
          </span>
          <IconButton buttonRef={closeRef} label="Cerrar" onClick={() => close()}>
            <X aria-hidden="true" className="h-5 w-5" />
          </IconButton>
        </div>

        <IconButton
          className="pointer-events-auto absolute top-1/2 left-3 -translate-y-1/2"
          label="Imagen anterior"
          onClick={() => {
            if (current > 0) step(-1);
          }}
          unavailable={current === 0}
        >
          <ChevronLeft aria-hidden="true" className="h-5 w-5" />
        </IconButton>
        <IconButton
          className="pointer-events-auto absolute top-1/2 right-3 -translate-y-1/2"
          label="Imagen siguiente"
          onClick={() => {
            if (current < images.length - 1) step(1);
          }}
          unavailable={current === images.length - 1}
        >
          <ChevronRight aria-hidden="true" className="h-5 w-5" />
        </IconButton>

        <div className="pointer-events-auto absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2">
          <IconButton
            label="Alejar"
            onClick={() => applyZoom(zoom.get() / ZOOM_STEP)}
            unavailable={zoomLevel <= 1.01}
          >
            <ZoomOut aria-hidden="true" className="h-5 w-5" />
          </IconButton>
          <IconButton
            label="Acercar"
            onClick={() => applyZoom(zoom.get() * ZOOM_STEP)}
            unavailable={zoomLevel >= MAX_ZOOM - 0.01}
          >
            <ZoomIn aria-hidden="true" className="h-5 w-5" />
          </IconButton>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}