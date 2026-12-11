"use client";

import { Smartphone } from "lucide-react";
import { useInstall } from "@/components/pwa/InstallProvider";

// Fila "Instalar app" del menu movil. Si el navegador expone el dialogo nativo
// lo abre; si no (iOS, escritorio), cierra el menu y muestra las instrucciones.
export function InstallAppRow({ onNavigate }: { onNavigate?: () => void }) {
  const { ready, isStandalone, canInstall, promptInstall, openInstallSheet } =
    useInstall();

  // Ya instalada o sin datos de cliente: no se muestra.
  if (!ready || isStandalone) return null;

  const handleClick = async () => {
    if (canInstall) {
      const accepted = await promptInstall();
      if (accepted) onNavigate?.();
      return;
    }
    // Se cierra el menu antes de abrir la hoja para no dejar dos modales
    // compitiendo por Escape y el foco.
    onNavigate?.();
    openInstallSheet();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left text-base font-medium text-cream/85 transition-colors hover:bg-cream/10 hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
    >
      <Smartphone className="h-5 w-5 shrink-0 text-cream/60" aria-hidden="true" />
      Instalar app
    </button>
  );
}
