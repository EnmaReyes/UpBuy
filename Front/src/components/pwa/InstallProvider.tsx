"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { InstallInstructionsSheet } from "@/components/pwa/InstallInstructionsSheet";
import {
  useInstallPrompt,
  type InstallPromptState,
} from "@/hooks/use-install-prompt";

type InstallContextValue = InstallPromptState & {
  /** Abre la hoja con los pasos manuales de instalacion. */
  openInstallSheet: () => void;
};

const InstallContext = createContext<InstallContextValue | null>(null);

export function useInstall(): InstallContextValue {
  const context = useContext(InstallContext);
  if (!context) {
    throw new Error("useInstall debe usarse dentro de InstallProvider");
  }
  return context;
}

// Provider unico de instalacion: detecta disponibilidad, expone el prompt nativo
// y aloja la hoja de instrucciones. Lo consumen el menu movil y el carrusel del
// hero, para no montar listeners ni hojas duplicadas.
export function InstallProvider({ children }: { children: React.ReactNode }) {
  const promptState = useInstallPrompt();
  const [sheetOpen, setSheetOpen] = useState(false);

  const openInstallSheet = useCallback(() => setSheetOpen(true), []);

  const value = useMemo<InstallContextValue>(
    () => ({ ...promptState, openInstallSheet }),
    [promptState, openInstallSheet],
  );

  return (
    <InstallContext.Provider value={value}>
      {children}
      <InstallInstructionsSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        platform={promptState.platform}
      />
    </InstallContext.Provider>
  );
}
