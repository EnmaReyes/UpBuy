"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Evento no estandar que Chrome/Edge disparan cuando la web es instalable.
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPlatform = "ios" | "android" | "desktop" | "other";

export type InstallPromptState = {
  /** El navegador disparo `beforeinstallprompt`: se puede instalar con un toque. */
  canInstall: boolean;
  /** Ya se esta ejecutando como app instalada (standalone). */
  isStandalone: boolean;
  /** false en SSR/primer render; evita desajustes de hidratacion. */
  ready: boolean;
  platform: InstallPlatform;
  /** Lanza el dialogo nativo. Devuelve true si el usuario acepto instalar. */
  promptInstall: () => Promise<boolean>;
};

function detectPlatform(): InstallPlatform {
  const ua = navigator.userAgent;
  // iPadOS 13+ se identifica como Mac; se desambigua por los puntos tactiles.
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (isIOS) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows|Macintosh|Linux|CrOS/i.test(ua)) return "desktop";
  return "other";
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

// Estado y acciones de instalacion de la PWA. Se usa desde un unico provider
// (`InstallProvider`) para compartirlo entre el menu movil y el carrusel del
// hero sin duplicar listeners.
export function useInstallPrompt(): InstallPromptState {
  const deferredRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>("other");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPlatform(detectPlatform());
    setIsStandalone(detectStandalone());
    setReady(true);

    const onBeforeInstall = (event: Event) => {
      // Sin `preventDefault` Chrome mostraria su propio mini-banner.
      event.preventDefault();
      deferredRef.current = event as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    const onInstalled = () => {
      deferredRef.current = null;
      setCanInstall(false);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const deferred = deferredRef.current;
    if (!deferred) return false;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      deferredRef.current = null;
      setCanInstall(false);
      if (choice.outcome === "accepted") {
        setIsStandalone(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  return { canInstall, isStandalone, ready, platform, promptInstall };
}
