// Meta Pixel (Facebook) de UPBUY.
//
// Es una tecnologia de marketing, no una funcion necesaria de la tienda: solo
// se carga cuando el usuario autoriza la categoria `marketing` en el aviso de
// consentimiento (`upbuy.consent.v1`). El ID vive en la variable
// NEXT_PUBLIC_META_PIXEL_ID (se incrusta en el build); si falta, ninguna
// funcion de este modulo hace nada.
//
// El snippet de Meta se reescribe aqui en TypeScript para poder decidir
// cuando cargarlo (consentimiento) sin depender de HTML incrustado. La cola
// de llamadas (`fbq.queue`) funciona igual que en el snippet oficial: las
// ordenes se guardan hasta que `fbevents.js` termina de cargar.

import { readConsent } from "@/lib/consent";

export const META_PIXEL_ID = (
  process.env.NEXT_PUBLIC_META_PIXEL_ID ?? ""
).trim();

export const META_PIXEL_SCRIPT_ID = "upbuy-meta-pixel";
export const META_PIXEL_SCRIPT_SRC =
  "https://connect.facebook.net/en_US/fbevents.js";

/** Moneda del mercado de UPBUY (Colombia). */
export const META_PIXEL_CURRENCY = "COP";

type FbqFunction = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: FbqFunction;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: FbqFunction;
  }
}

/** Item en el formato que espera Meta en `contents`. */
export type MetaContentItem = {
  id: string;
  quantity: number;
  item_price?: number;
  title?: string;
};

/** `true` cuando hay un ID configurado (variable de entorno presente). */
export function isMetaPixelConfigured(): boolean {
  return META_PIXEL_ID.length > 0;
}

/** `true` cuando el usuario autorizo la categoria de marketing. */
export function hasMarketingConsent(): boolean {
  return Boolean(readConsent()?.categories.marketing);
}

/** `true` cuando el pixel puede cargarse y registrar eventos. */
export function isMetaPixelEnabled(): boolean {
  return isMetaPixelConfigured() && hasMarketingConsent();
}

// Stub del `fbq` del snippet oficial: guarda las llamadas en cola hasta que
// `fbevents.js` cargue y se haga cargo.
function ensureFbq(): FbqFunction {
  if (typeof window === "undefined") {
    throw new Error("ensureFbq solo puede ejecutarse en el navegador");
  }
  if (window.fbq) return window.fbq;

  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) {
      fbq.callMethod.apply(fbq, args);
    } else {
      fbq.queue.push(args);
    }
  }) as FbqFunction;

  fbq.queue = [];
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";

  window.fbq = fbq;
  window._fbq = fbq;
  return fbq;
}

function injectFbeventsScript(): void {
  if (document.getElementById(META_PIXEL_SCRIPT_ID)) return;

  const script = document.createElement("script");
  script.id = META_PIXEL_SCRIPT_ID;
  script.async = true;
  script.src = META_PIXEL_SCRIPT_SRC;

  const target = document.head ?? document.body;
  target.appendChild(script);
}

let initialized = false;

/**
 * Carga el pixel y emite la primera `PageView`. Idempotente: llamarlo varias
 * veces solo inicializa una vez. No hace nada si falta el ID.
 */
export function loadMetaPixel(): void {
  if (typeof window === "undefined") return;
  if (!isMetaPixelConfigured()) return;

  const fbq = ensureFbq();
  injectFbeventsScript();
  fbq("consent", "grant");

  if (initialized) return;
  initialized = true;

  fbq("init", META_PIXEL_ID);
  fbq("track", "PageView");
}

/**
 * Corta el rastreo si el usuario retira el consentimiento de marketing. No
 * descarga `fbevents.js` (ya esta cargado), pero Meta deja de usar los datos
 * para personalizacion (Limited Data Use).
 */
export function blockMetaPixel(): void {
  if (typeof window === "undefined") return;
  window.fbq?.("consent", "revoke");
}

/** Emite un evento estandar de Meta. No hace nada sin consentimiento. */
export function trackMetaEvent(
  event: string,
  params?: Record<string, unknown>,
  eventId?: string,
): void {
  if (typeof window === "undefined") return;
  if (!isMetaPixelEnabled()) return;

  if (eventId) {
    window.fbq?.("track", event, params, { eventID: eventId });
  } else {
    window.fbq?.("track", event, params);
  }
}

function contentItems(items: MetaContentItem[]): MetaContentItem[] {
  return items.map((item) => ({
    id: item.id,
    quantity: item.quantity,
    item_price: item.item_price,
  }));
}

function contentIds(items: MetaContentItem[]): string[] {
  return Array.from(new Set(items.map((item) => item.id)));
}

function sumValue(items: MetaContentItem[]): number {
  return items.reduce(
    (total, item) => total + (item.item_price ?? 0) * item.quantity,
    0,
  );
}

function sumItems(items: MetaContentItem[]): number {
  return items.reduce((total, item) => total + item.quantity, 0);
}

/** `PageView` para las navegaciones del App Router (SPA). */
export function trackPageView(): void {
  trackMetaEvent("PageView");
}

export function trackViewContent(
  items: MetaContentItem[],
  value?: number,
): void {
  if (items.length === 0) return;

  trackMetaEvent("ViewContent", {
    content_type: "product",
    content_ids: contentIds(items),
    content_name: items[0]?.title,
    contents: contentItems(items),
    num_items: sumItems(items),
    value: value ?? sumValue(items),
    currency: META_PIXEL_CURRENCY,
  });
}

export function trackAddToCart(item: MetaContentItem): void {
  trackMetaEvent("AddToCart", {
    content_type: "product",
    content_ids: [item.id],
    content_name: item.title,
    contents: contentItems([item]),
    num_items: item.quantity,
    value: (item.item_price ?? 0) * item.quantity,
    currency: META_PIXEL_CURRENCY,
  });
}

export function trackInitiateCheckout(items: MetaContentItem[]): void {
  if (items.length === 0) return;

  trackMetaEvent("InitiateCheckout", {
    content_type: "product",
    content_ids: contentIds(items),
    contents: contentItems(items),
    num_items: sumItems(items),
    value: sumValue(items),
    currency: META_PIXEL_CURRENCY,
  });
}

export function trackPurchase(
  eventId: string,
  items: MetaContentItem[],
  value?: number,
  currency: string = META_PIXEL_CURRENCY,
): void {
  if (items.length === 0) return;

  trackMetaEvent(
    "Purchase",
    {
      content_type: "product",
      content_ids: contentIds(items),
      contents: contentItems(items),
      num_items: sumItems(items),
      value: value ?? sumValue(items),
      currency,
    },
    eventId,
  );
}
