"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  blockMetaPixel,
  hasMarketingConsent,
  isMetaPixelConfigured,
  loadMetaPixel,
  trackPageView,
} from "@/lib/meta-pixel";
import { CONSENT_UPDATED_EVENT } from "@/lib/consent";

// Meta Pixel de UPBUY.
//
// Solo se carga cuando el usuario autoriza la categoria `marketing` en el
// aviso de consentimiento (`upbuy.consent.v1`) y se salta el panel /admin: no
// tiene sentido medir campanas sobre la administracion. El ID vive en
// NEXT_PUBLIC_META_PIXEL_ID; sin valor, este componente no hace nada.
//
// El snippet oficial trae un <noscript> con una imagen de respaldo. Aqui se
// omite a proposito: sin JavaScript no hay forma de leer el consentimiento,
// asi que no se rastrea. La PageView inicial la emite `loadMetaPixel`.
export function MetaPixel() {
  const pathname = usePathname();
  const lastPathRef = useRef<string | null>(null);
  const [granted, setGranted] = useState(false);

  const excluded = pathname?.startsWith("/admin") ?? false;
  const enabled = isMetaPixelConfigured() && granted && !excluded;

  // Sigue la decision de consentimiento, tambien si cambia desde el panel.
  useEffect(() => {
    if (!isMetaPixelConfigured()) return;

    const sync = () => {
      const marketing = hasMarketingConsent();
      setGranted(marketing);
      if (!marketing) blockMetaPixel();
    };

    sync();
    window.addEventListener(CONSENT_UPDATED_EVENT, sync);
    return () => window.removeEventListener(CONSENT_UPDATED_EVENT, sync);
  }, []);

  // Carga el pixel y emite la primera PageView al autorizarse.
  useEffect(() => {
    if (!enabled) return;
    loadMetaPixel();
  }, [enabled]);

  // PageView en cada navegacion del App Router (la inicial ya salio arriba).
  useEffect(() => {
    if (!enabled) return;

    if (lastPathRef.current === null) {
      lastPathRef.current = pathname;
      return;
    }
    if (lastPathRef.current === pathname) return;

    lastPathRef.current = pathname;
    trackPageView();
  }, [enabled, pathname]);

  return null;
}
