"use client";

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { X } from "lucide-react";
import type { InstallPlatform } from "@/hooks/use-install-prompt";

// Pasos para instalar cuando el navegador no ofrece el dialogo nativo
// (`beforeinstallprompt`). Se muestran en una hoja inferior, en espanol.
const STEPS: Record<InstallPlatform, string[]> = {
  ios: [
    "Abre UPBUY en Safari.",
    "Toca el botón Compartir de la barra inferior.",
    "Elige «Añadir a pantalla de inicio» y confirma.",
  ],
  android: [
    "Abre el menú de Chrome (los tres puntos).",
    "Elige «Instalar app» o «Añadir a pantalla de inicio».",
    "Confirma para crear el acceso directo.",
  ],
  desktop: [
    "Busca el icono de instalar en la barra de direcciones.",
    "O abre el menú del navegador y elige «Instalar app».",
  ],
  other: [
    "Abre el menú de tu navegador.",
    "Elige «Instalar app» o «Añadir a pantalla de inicio».",
  ],
};

export function InstallInstructionsSheet({
  open,
  onOpenChange,
  platform,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform: InstallPlatform;
}) {
  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      showSwipeHandle
      swipeDirection="down"
    >
      <DrawerContent className="mx-auto max-w-md bg-card text-carbon">
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <DrawerTitle className="font-heading text-lg font-semibold text-carbon">
                Instala UPBUY en tu dispositivo
              </DrawerTitle>
              <DrawerDescription className="mt-1 text-sm text-coffee-deep">
                Añade UPBUY a tu pantalla de inicio y ábrela como una app, sin
                pasar por la tienda de aplicaciones.
              </DrawerDescription>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Cerrar"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-coffee-deep transition-colors hover:bg-muted hover:text-carbon focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>

          <ol className="mt-5 flex flex-col gap-3">
            {STEPS[platform].map((step, index) => (
              <li key={step} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-terracotta/15 text-xs font-bold text-terracotta-deep [font-variant-numeric:tabular-nums]"
                >
                  {index + 1}
                </span>
                <span className="text-sm leading-relaxed text-carbon/85">
                  {step}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
