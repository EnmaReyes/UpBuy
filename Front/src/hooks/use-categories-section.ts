"use client";

import { useCallback, type MouseEvent } from "react";
import { usePathname, useRouter } from "next/navigation";

// Seccion de estilos de la Home. El enlace "Categorias" del navbar superior y
// del menu movil hace scroll a esta seccion en la Home; desde otra ruta navega
// al ancla para que la Home complete el desplazamiento.
export const STYLE_SECTION_ID = "encuentra-tu-estilo";
export const STYLE_SECTION_HASH = `#${STYLE_SECTION_ID}`;
export const CATEGORIES_HREF = `/${STYLE_SECTION_HASH}`;

/** Desplaza la pagina a la seccion de estilos respetando menos movimiento. */
export function scrollToStyleSection() {
  const target = document.getElementById(STYLE_SECTION_ID);
  if (!target) return;

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({
    behavior: reduce ? "auto" : "smooth",
    block: "start",
  });
}

/**
 * Devuelve el manejador de clic de "Categorias". En la Home hace scroll y
 * actualiza el hash sin crear historial; en el resto de rutas navega al ancla.
 */
export function useCategoriesSection() {
  const pathname = usePathname();
  const router = useRouter();

  const goToStyleSection = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      // Con modificador (nueva pestana, descarga...) manda el navegador.
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      ) {
        return;
      }

      event.preventDefault();

      if (pathname === "/") {
        scrollToStyleSection();
        // replaceState: el scroll no debe crear una entrada de historial.
        window.history.replaceState(null, "", STYLE_SECTION_HASH);
        return;
      }

      // Navegacion cliente del App Router: el efecto del navbar completa el
      // scroll cuando la Home ya esta montada.
      router.push(CATEGORIES_HREF);
    },
    [pathname, router],
  );

  return { pathname, goToStyleSection };
}
