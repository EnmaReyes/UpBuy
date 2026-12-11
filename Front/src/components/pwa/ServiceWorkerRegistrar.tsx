"use client";

import { useEffect } from "react";

// Registra el service worker de la PWA (`public/sw.js`).
//
// Solo en produccion: en `next dev` los chunks de `/_next/static` cambian en
// cada recarga y una cache agresiva complica la depuracion. La instalabilidad
// (manifiesto + iconos) funciona tambien en local, asi que no se pierde nada
// durante el desarrollo.
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Si el registro falla, la app sigue operando como web normal.
      });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }

    window.addEventListener("load", register);
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
