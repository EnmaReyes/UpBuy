# Prompt — Lupa (desktop) y lightbox a pantalla completa (móvil) en el detalle de producto

Destinado a un agente o IA con herramientas de ejecución. Copia y pega este
archivo completo como instrucción. Trabaja **desde `Front/`**.

---

## 1. Objetivo

Mejorar la galería del detalle de producto con dos capacidades nuevas:

1. **Desktop — lupa.** Sobre la **imagen grande** (y solo sobre ella), una lupa
   circular que sigue al cursor y amplía la foto. Debe poder **encenderse y
   apagarse** con un botón. Se inspira en el *Loupe* de **Contact Sheet** de
   Kokonut UI.
2. **Móvil — lightbox a pantalla completa.** Al tocar la imagen se expande a
   pantalla completa con una **transición de expansión** desde la tarjeta
   tocada, como **Lightbox Grid** de Kokonut UI. Incluye **zoom in / zoom out**,
   **prev / next**, y **botón de minimizar/cerrar**.

Fuera de alcance: backend, panel admin, carrito, precios, videos.

---

## 2. Contexto y hallazgos (ya verificados)

- **Galería:** `Front/src/components/products/ProductGallery.tsx`.
  - `"use client"`. Estado: `active`, `ratios: Record<url, number>` (proporción
    natural por imagen), `realImages`.
  - **Móvil/tablet (< `lg`)**: cuando hay ≥ 2 imágenes usa `CardStack`
    (`@/components/kokonutui/card-stack`, alias "Throw Deck") dentro de
    `lg:hidden`. Con 1 imagen o 0 imágenes usa el layout clásico.
  - **Desktop (≥ `lg`)**: thumbnails en columna + **imagen grande** en un
    contenedor `relative ... overflow-hidden rounded-xl` cuyo `aspectRatio`
    es `activeRatio` (ratio natural acotado a `3/5`–`2`) y `maxWidth: 78vh*ratio`.
  - La imagen usa `SafeImage` (`Front/src/components/shared/SafeImage.tsx`),
    un `<img>` simple con `fallback`, porque **los dominios del proveedor no
    están fijados** (no usar `next/image` aquí).
  - `CardStack` hoy tiene `showDetails={false}`: al tocar una tarjeta **no pasa
    nada** (solo se arrastra/flickea para cambiar de imagen).
- **Dependencias ya presentes:** `motion@14` y `lucide-react`. **No hace falta
  instalar librerías de terceros.**
- **Reglas del repo** (`Front/AGENTS.md`): antes de construir una animación
  interactiva, **revisar Kokonut UI**; instalar con la CLI
  (`npx shadcn@latest add @kokonutui/<name>`) y **editar el componente en su
  sitio**, no pegarlo a mano ni envolverlo.

### APIs reales de los componentes base (de su JSON de registro)

**`@kokonutui/contact-sheet`** (Contact Sheet). Piezas reutilizables del loupe:
- Constantes `ZOOM = 3`, `LOUPE = 136`.
- `frameStyle(frame)` pinta la imagen como `background-image` con
  `background-size`/`background-position`.
- `lensFor(frame, rect, px, py)` calcula `size` y `position` del fondo de la
  lente para un puntero en `(px, py)`.
- Toggle "Loupe" con `aria-pressed`, y la lente solo se muestra con
  `event.pointerType === "mouse"` y cuando el toggle está encendido.

**`@kokonutui/lightbox-grid`** (Lightbox Grid). Piezas del visor:
- `fitRect(image)` ubica la foto encajada con márgenes (`MARGIN` 48 / 12 en
  móvil, `CAPTION_ROOM` 56).
- `openClip()` = `inset(0 ... round 10px)`.
- `thumbFrame(open, thumb, image, radius)` calcula `x/y/scale/clip` para que la
  imagen abierta **coincida exactamente con la miniatura**; animar de ahí a la
  identidad es toda la transición.
- `Viewer` con: portal a `document.body`, `role="dialog"`, `aria-modal`,
  foco inicial en cerrar, **focus trap** con `Tab`, `Escape` cierra, flechas
  cambian, drag vertical = descartar (con umbrales `DISMISS_DISTANCE/SPEED`),
  drag horizontal = swipe a prev/next (`SWIPE_SPEED`, `AXIS_LOCK`), bloqueo de
  scroll, y `IconButton` con `unavailable` (atenuado pero enfocable).
- `open`/`close`/`step` mueven `MotionValue`s (`x`, `y`, `scale`, `clip`,
  `fade`, `alpha`) con springs (`OPEN`, `CLOSE`, `SETTLE`) y respetan
  `useReducedMotion`.
- Las imágenes del demo usan `next/image` con `unoptimized`; **debemos
  cambiarlas por `SafeImage`**.

---

## 3. Decisiones fijadas

1. **Instalar los dos componentes** para partir de su código y técnica:
   ```bash
   npx shadcn@latest add @kokonutui/contact-sheet
   npx shadcn@latest add @kokonutui/lightbox-grid
   ```
   Agregan solo `lucide-react` y `motion` (ya instalados). **Sin dependencias
   nuevas.**
2. **Editarlos en su sitio** para exponer una pieza reutilizable, quitando el
   demo (film-strip / grilla de Unsplash y sus datos):
   - `Front/src/components/kokonutui/contact-sheet.tsx` → exportar
     `ImageLoupe` (lente + toggle) conservando `ZOOM`, `LOUPE`, `lensFor`.
   - `Front/src/components/kokonutui/lightbox-grid.tsx` → exportar
     `ImageLightbox` (visor de a una imagen) conservando `fitRect`, `openClip`,
     `thumbFrame`, el `Viewer`, los springs y la a11y. Añadir zoom.
3. **Sin librería externa.** (Alternativa solo si el equipo lo pide:
   `yet-another-react-lightbox` con su plugin de Zoom; se descarta porque no
   reproduce la expansión desde la tarjeta tocada tan bien como Lightbox Grid.)
4. **Activación por dispositivo:**
   - Lupa: `≥ lg` **y** `(hover: hover) and (pointer: fine)`. Nunca en táctil.
   - Lightbox: en `< lg` (móvil/tablet). Puede abrirse también en desktop
     (opcional), pero el disparador obligatorio es móvil.
5. **Lupa encendida por defecto** (como Contact Sheet) con botón para apagarla;
   recordar la preferencia en `localStorage` (`upbuy.gallery.loupe`).
6. **Lupa solo dentro de la imagen grande.** La lente se recorta con el
   `overflow-hidden` del marco; no invade thumbnails ni el panel de compra.
7. **Apertura del lightbox desde la tarjeta tocada.** En móvil, un toque (sin
   arrastre) sobre la tarjeta superior del Throw Deck abre el visor en esa
   imagen. Con 1 sola imagen, un toque sobre la imagen grande también lo abre.
8. **Zoom del visor**: rango `1×–4×` con botones, doble toque y pinch
   (recomendado); al cambiar de imagen o cerrar, vuelve a `1×`.

---

## 4. Desktop — `ImageLoupe`

Componente que envuelve la imagen grande y añade la lente.

- **Botón de lupa**: esquina superior derecha del marco, `h-11 w-11`, icono
  `ZoomIn`, `aria-pressed={loupe}`, `aria-label` dinámico
  ("Desactivar lupa" / "Activar lupa"). Estilo de marca (fondo `cream/90`,
  texto `carbon`, `focus-visible` ring `terracotta-deep`).
- **Lente**: `pointer-events-none absolute`, circular (`rounded-full`), tamaño
  `LOUPE` (136 px), anillo `terracotta-deep` + sombra. Fondo = la **misma
  imagen** ampliada:
  - Adaptar `frameStyle`/`lensFor` para una imagen con `object-contain` dentro
    de un marco de proporción `frameRatio`:
    - `imageRatio = ratios[url]` (proporción natural conocida).
    - Rect mostrado dentro del marco:
      - si `imageRatio > frameRatio`: `w = frameW`, `h = frameW/imageRatio`,
        `offY = (frameH-h)/2`, `offX = 0`;
      - si no: `h = frameH`, `w = frameH*imageRatio`, `offX = (frameW-w)/2`,
        `offY = 0`.
    - `px = clamp(pointerX - offX, 0, w)`, `py = clamp(pointerY - offY, 0, h)`.
    - `backgroundSize = `${w*ZOOM}px ${h*ZOOM}px``,
      `backgroundPosition = `${LOUPE/2 - px*ZOOM}px ${LOUPE/2 - py*ZOOM}px``.
  - `ZOOM` 2.5–3 (empezar en 3, ajustar si se ve muy ampliado).
  - Posición de la lente: centrada en el cursor, relativa al marco; el
    `overflow-hidden` del marco la recorta en los bordes.
- **Comportamiento**: la lente se muestra solo si `loupe` está activo y el
  puntero es de tipo `mouse`; se oculta en `pointerleave`/`pointercancel`.
- **Accesibilidad/motion**: lente `aria-hidden`; el botón es el control real.
  Fade de la lente `0.12 s` y `0` con `prefers-reduced-motion`.

---

## 5. Móvil — `ImageLightbox`

Visor de una imagen a pantalla completa, montado en un **portal** a
`document.body`.

### Apertura/cierre (transición de expansión)
- Recibir `rect` de origen (el de la tarjeta tocada o el de la imagen grande).
- `fitRect(ratio)` desde la **proporción** (no píxeles naturales; no conocemos
  el tamaño real de CDN): `margin` 12 (móvil), `captionRoom` ~64 para controles;
  calcular `width/height` desde el viewport y el ratio.
- Origen: reutilizar la técnica de `thumbFrame` (transform + `clipPath`) para
  que la imagen arranque **pegada a la tarjeta** y termine en `identity`.
  - `clipPath` inicial: recorte al rect de la tarjeta (con radio del marco).
  - `scale` inicial: `cardWidth / openWidth`.
  - `x/y` inicial: centro de la tarjeta menos centro del `fitRect`.
- Cierre: animar de vuelta al rect de la tarjeta (y hacer `scrollIntoView`
  instantáneo de la tarjeta por si la página se movió). Con
  `prefers-reduced-motion`: solo fade.
- Imagen con `SafeImage`, `object-contain`, `eager`, con `fallback` de marca.

### Controles
- **Minimizar/cerrar**: arriba a la derecha (icono `X` o `Minimize2`),
  `aria-label="Cerrar"`, `h-11 w-11`, ≥ 44 px.
- **Contador** `N / M` junto al cerrar.
- **Prev / Next**: `ChevronLeft` / `ChevronRight` a los lados, centrados
  verticalmente; `aria-disabled` y atenuados en los extremos (patrón
  `unavailable` de Lightbox Grid).
- **Zoom in / Zoom out**: botones `ZoomIn` / `ZoomOut` (abajo a la derecha o
  centro-abajo), atenuados en los límites (`scale` 1 y 4).
- Todo con `aria-label` en **español** y resto de estilo de marca
  (fondo `bg-carbon/95`, botones `bg-cream/10 text-cream`, ring
  `terracotta-deep`).

### Zoom y gestos
- Estado de zoom con `MotionValue<number>` (`scale`), rango `1–4`.
- **Botones**: multiplicar/dividir por `1.5` (clamp). `1×` = imagen ajustada.
- **Doble toque/tap**: alterna `1×` ↔ `2.5×`.
- **Pinch** (recomendado): con 2 punteros, `scale = distanciaActual/distanciaInicial * scaleInicial`, clamp, y recentrar alrededor del punto medio.
- **Pan** cuando `scale > 1`: el drag traslada `x/y` (clamp para no dejar
  bordes vacíos). En `scale === 1`, mantener el comportamiento de Lightbox
  Grid: drag horizontal = prev/next, drag vertical hacia abajo = cerrar.
- Al hacer `step` (cambiar de imagen) o cerrar: resetear `scale = 1`, `x = y = 0`.

### Accesibilidad y comportamiento
- `role="dialog"`, `aria-modal`, `aria-label` = nombre del producto + vista.
- Foco inicial en "Cerrar"; **focus trap** con `Tab`/`Shift+Tab`.
- Teclado: `Escape` cierra, `←`/`→` navegan, `+`/`-` zoom.
- Bloquear el scroll del documento mientras está abierto; restaurar al cerrar.
- `prefers-reduced-motion`: sin springs ni expansión, solo fade corto.
- Devolver el foco a la tarjeta/card que abrió al cerrar.

---

## 6. Cambios por archivo

### 6.1 `Front/src/components/kokonutui/contact-sheet.tsx`
- Quitar el demo (frames de Unsplash, marcas, film-strip, `onExport`).
- Exportar `ImageLoupe` con props:
  ```ts
  type ImageLoupeProps = {
    children: React.ReactNode;      // la imagen/frame sobre la que actúa
    src: string;
    alt: string;
    ratio: number;                  // proporción natural
    defaultOn?: boolean;            // por defecto true
  };
  ```
  Renderiza `children` + el botón de toggle + la lente. Conservar y adaptar
  `ZOOM`, `LOUPE`, `lensFor` (con la corrección `object-contain` de §4).

### 6.2 `Front/src/components/kokonutui/lightbox-grid.tsx`
- Quitar el demo (grilla, datos, `next/image`).
- Exportar `ImageLightbox` con props:
  ```ts
  type ImageLightboxProps = {
    images: { src: string; alt: string; ratio: number }[];
    index: number;                  // imagen inicial
    origin: DOMRect | null;         // rect de la tarjeta que abrió
    onClose: () => void;
    onIndexChange?: (index: number) => void;
  };
  ```
  Conservar `fitRect` (versión por ratio), `openClip`, la técnica de
  `thumbFrame`, los springs y toda la capa de gestos/a11y; **añadir** zoom
  (`scale`), los botones de zoom, el reset por `step` y el `SafeImage`.

### 6.3 `Front/src/components/products/ProductGallery.tsx`
- Estado nuevo: `loupe` (con persistencia), `lightboxIndex: number | null`,
  `lightboxOrigin: DOMRect | null`.
- **Desktop**: envolver la imagen grande con `ImageLoupe` (solo visible
  `lg:` + puntero fino). Mantener thumbnails y el resto igual.
- **Móvil**:
  - En el bloque de `CardStack`, pasar un nuevo prop `onCardTap` para abrir el
    lightbox en el `index` de la tarjeta tocada, guardando su `DOMRect`.
  - Con 1 sola imagen, un overlay `lg:hidden` sobre la imagen grande que abre
    el lightbox (rect = el del marco).
- Montar `ImageLightbox` cuando `lightboxIndex !== null`, con `images` derivado
  de `realImages` (src, alt, `ratio: ratios[url] ?? 4/5`) y sincronizar con
  `active` si se quiere.
- Respetar `prefers-reduced-motion` y no romper el layout existente.

### 6.4 `Front/src/components/kokonutui/card-stack.tsx`
- Añadir prop opcional `onCardTap?: (index: number, rect: DOMRect) => void`.
- En el `onClick` de la tarjeta **superior**, cuando **no** hay `showDetails`
  y el click no fue suprimido por un arrastre, invocar
  `onCardTap(index, event.currentTarget.getBoundingClientRect())`.
- No cambiar la física de arrastre/flick ni el teclado.

---

## 7. Librerías

- **Recomendado: ninguna nueva.** `motion` y `lucide-react` ya están y los dos
  componentes Kokonut cubren lente, expansión, gestos y a11y.
- Si se optara por no adaptar Kokonut: `yet-another-react-lightbox` (+ Zoom)
  para el visor y `react-image-magnify` para la lupa. Requiere justificar la
  dependencia; por defecto **no** usarlas.

---

## 8. Restricciones

- Instalar con la CLI y editar en su sitio (`Front/AGENTS.md`).
- No usar `next/image` con dominios desconocidos: usar `SafeImage`.
- Lupa **solo** en la imagen grande y **solo** con mouse.
- No romper: Throw Deck móvil, thumbnails, selección de variantes, ni el
  `aspectRatio` dinámico del marco.
- Todo el texto de UI en español; sin emoji como icono.
- No commits ni push: dejar los cambios en el árbol de trabajo.

---

## 9. Criterios de aceptación

- [ ] En desktop, al pasar el mouse por la imagen grande aparece una lupa que
      amplía la zona bajo el cursor; **no** aparece sobre thumbnails.
- [ ] El botón de lupa la enciende/apaga (`aria-pressed`) y recuerda la
      preferencia; el estado por defecto es encendida.
- [ ] La lupa no aparece en dispositivos táctiles.
- [ ] En móvil, tocar una tarjeta abre un visor a pantalla completa con
      animación de expansión **desde la tarjeta tocada**.
- [ ] El visor tiene zoom in / zoom out funcionales (1×–4×), prev / next, y un
      botón de minimizar/cerrar.
- [ ] Gestos: swipe horizontal cambia de imagen, swipe hacia abajo cierra
      (cuando no hay zoom), pinch hace zoom (recomendado), doble toque alterna
      zoom.
- [ ] `Escape` cierra, flechas navegan, el foco queda atrapado y vuelve a la
      tarjeta al cerrar; el scroll del fondo no se mueve.
- [ ] `prefers-reduced-motion` desactiva springs/expansión sin romper el uso.
- [ ] `npm run typecheck` y `npm run build` pasan.

---

## 10. Verificación

```bash
cd Front && npm run typecheck && npm run build
```

Manual (DevTools):

- **Desktop (≥ 1280 px)**: lupa on/off, se recorta dentro del marco, no invade
  el panel; probar imágenes horizontales y verticales (clamp de proporción).
- **Móvil (< `lg`, p. ej. 390×844)**: 3+ imágenes → deck; tocar abre el lightbox
  con la expansión; zoom, prev/next y cerrar; swipe y tap.
- Producto con **1** imagen y con **0** imágenes: sin regresiones.
- `prefers-reduced-motion: reduce` y navegación por teclado.

---

## 11. Entregables

1. `Front/src/components/kokonutui/contact-sheet.tsx` adaptado (`ImageLoupe`).
2. `Front/src/components/kokonutui/lightbox-grid.tsx` adaptado
   (`ImageLightbox` con zoom).
3. `Front/src/components/kokonutui/card-stack.tsx` con `onCardTap`.
4. `Front/src/components/products/ProductGallery.tsx` integrado.
5. Resumen del cambio, decisiones tomadas y salida de `typecheck` y `build`.
