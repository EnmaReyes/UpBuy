# Prompt — Cambio de imágenes intuitivo en móvil (Throw Deck de Kokonut UI)

Destinado a un agente o IA con herramientas de ejecución. Copia y pega este
archivo completo como instrucción. Trabaja **desde `Front/`**.

---

## 1. Objetivo

En la sección de detalle de producto, sustituir **solo en móvil** la
visualización de imágenes (imagen grande + fila de thumbnails) por el
componente **Throw Deck** de Kokonut UI (`@kokonutui/card-stack`), para que el
cambio de imagen sea **más intuitivo** (se desliza/arroja la tarjeta con gesto
natural).

Requisito duro: **cada tarjeta muestra únicamente la foto**. Sin título,
subtítulo, precio, descripción, especificaciones ni modal de detalles. Nada de
texto encima de la imagen.

**Fuera de alcance:** escritorio (≥ `lg`). En desktop la galería actual con
thumbnails verticales debe quedar **exactamente igual**. Backend, catálogo,
precios y variantes no se tocan.

---

## 2. Contexto y hallazgos (no rehacer este trabajo)

Estos son hechos ya verificados; úsalos como base en vez de redescubrirlos.

- **Componente a modificar:** `Front/src/components/products/ProductGallery.tsx`
  - Hoy renderiza imagen grande + fila/columna de thumbnails.
  - Recibe `productName`, `images?: string[]` (URLs ya normalizadas) y
    `orientation?: "vertical" | "horizontal"` (default `"vertical"`).
  - Con `orientation="vertical"`: móvil = imagen + fila de thumbs debajo;
    `lg+` = thumbs en columna a la izquierda.
  - Usa `SafeImage` (`Front/src/components/shared/SafeImage.tsx`) para tolerar
    fotos caídas del proveedor, y `cn` desde `@/lib/utils`.
  - Ya maneja el caso **sin imágenes** con un marcador editorial (mantener).
- **Único consumidor:** `Front/src/app/(store)/producto/[slug]/page.tsx`
  (línea ~159) pasa `getImageUrls(product.images)` y `orientation="vertical"`.
  La página **no** debería necesitar cambios si se resuelve dentro de
  `ProductGallery`.
- **Breakpoint de escritorio de la página:** el grid pasa a dos columnas en
  `lg` (`lg:grid-cols-12`, `lg:col-span-7`). El layout "editorial" del detalle
  nace en `lg`.
- **Dependencias ya presentes** (`Front/package.json`), no agregar nada:
  `motion@^14.10.1` y `lucide-react@^1.70.0`. El CLI de shadcn confirmará que
  no hace falta instalar más.
- **API real del componente instalado** (default export `CardStack`):
  - Props: `cards?: DeckCard[]`, `accent?: string`, `actionLabel?: string`,
    `onAction?`, `onChange?`, `className?`.
  - `DeckCard`: `{ id: string; title: string; subtitle: string; art: ReactNode;
    description: string; specs: { label: string; value: string }[]; price?: string }`.
  - Interacción incluida: arrastre con física de resorte, flick para lanzar la
    tarjeta de arriba (vuelve abajo), flechas ←/→ y ↑/↓ para ciclar, bloqueo de
    eje para que un swipe vertical haga scroll de página (`touch-pan-y`),
    `aria-label` por tarjeta, contador `01 / NN` con `aria-live`, y respeto a
    `prefers-reduced-motion` (`MotionConfig reducedMotion="user"`).
  - Por defecto **renderiza meta (título/subtítulo/precio) al pie de la tarjeta
    y abre un modal de detalles al tocar**. Ambos deben desactivarse para esta
    tarea (ver §5).

---

## 3. Decisiones fijadas en este prompt

1. **Breakpoint:** el Throw Deck se muestra **por debajo de `lg` (< 1024px)**,
   que es donde la página deja de ser de dos columnas y donde los thumbnails en
   fila se ven menos claros. A `lg+` se conserva la galería actual sin cambios.
   *(Si se quisiera estrictamente solo teléfono, cambiar el umbral a `< md`
   (768px) y dejar tablet con el layout actual; por defecto implementar `< lg`.)*
2. **Sin texto en la tarjeta:** se elimina el pie con título/subtítulo/precio y
   el modal de detalles. La tarjeta es solo la foto.
3. **Nombre accesible:** el texto visible desaparece, pero el **nombre
   accesible se conserva** vía `aria-label` (`"<producto>, vista N de M"`).
   Obligatorio por accesibilidad.
4. **Contador y flechas:** son *chrome* externo (no van dentro de la tarjeta),
   así que se conservan porque refuerzan la intuición de posición. Estilo con
   tokens de marca. *(Alternativa estricta sin texto visible: dejar el contador
   solo para lectores de pantalla y mostrar puntos; entonces sí, implementarlo.)*
5. **Ajuste de imagen:** la foto se muestra **completa** (`object-contain`)
   sobre fondo neutro de marca, coherente con el comportamiento actual de la
   galería (las fotos del proveedor varían mucho de proporción).

---

## 4. Instalación (no pegar código a mano)

Desde `Front/`:

```bash
npx shadcn@latest add @kokonutui/card-stack
```

Escribe `Front/src/components/kokonutui/card-stack.tsx` e instala dependencias
(no debería añadir ninguna). Regla de `Front/AGENTS.md`: el componente instalado
**es código del proyecto**, se edita en su sitio; no se envuelve ni se duplica.

Import esperado:

```ts
import CardStack, { type DeckCard } from "@/components/kokonutui/card-stack";
```

---

## 5. Ajustes al componente instalado (`card-stack.tsx`)

Editar in place, de forma mínima y retrocompatible (el demo por defecto debe
seguir funcionando):

1. **Ocultar meta cuando no hay texto.** En el pie de la tarjeta, no renderizar
   el bloque de título/subtítulo/precio si `!card.title && !card.subtitle &&
   !card.price`. No dejar espaciados vacíos.
2. **Poder desactivar el modal de detalles.** Añadir prop opcional
   `showDetails = true` (o equivalente). Cuando es `false`:
   - El `onClick` de la tarjeta **no** abre el modal.
   - No se monta `DeckDetails` ni el `AnimatePresence`.
   - El `aria-label` deja de sugerir "Open details": usar solo
     `"<producto>, vista N de M"`.
   - Se mantiene el foco en la tarjeta superior tras ciclar.
3. **`aria-label` configurable.** Permitir un `ariaLabel` por tarjeta (o
   construirlo desde `id`/índice) para que, sin `title`/`subtitle`, el botón
   siga teniendo nombre accesible. El contador puede mantener `title` oculto
   (`sr-only`) o tomar el nombre del producto.
4. **Tokens de marca.** Sustituir `zinc`/`white`/`#f97316` visibles por tokens
   del design system donde aplique (p. ej. borde `border-border`, fondo
   `bg-card`/`bg-muted`, `accent="#D35400"`). Mantener las variantes `dark:` sin
   romper.
5. **Encaje del marco.** El contenedor usa `aspect-[4/5]`, `min-h-[32rem]`,
   `py-8` y `mt-8`. En móvil ajustar para no dejar un bloque demasiado alto
   (p. ej. `min-h-[26rem]`, reducir `py`); la imagen va `object-contain`.

No cambiar la física ni el comportamiento de gesto/teclado: ya cumplen
(pan-y, flechas, `prefers-reduced-motion`).

---

## 6. Integración en `ProductGallery.tsx`

Objetivo: **una sola rama de render según viewport**, sin duplicar peticiones
de imagen ni provocar parpadeo en SSR.

1. Detectar viewport de forma segura para SSR (evitar *hydration mismatch*):
   usar `matchMedia("(min-width: 1024px)")` con `useSyncExternalStore` o un
   hook equivalente que **asuma escritorio en el primer render del servidor**.
2. Construir las `DeckCard` desde las URLs reales:
   ```tsx
   const deckCards: DeckCard[] = realImages.map((url, index) => ({
     id: `vista-${index + 1}`,
     title: "",
     subtitle: "",
     description: "",
     specs: [],
     art: (
       <SafeImage
         src={url}
         alt=""
         className="absolute inset-0 h-full w-full object-contain"
         fallback={
           <span className="absolute inset-0 bg-[linear-gradient(150deg,#EDE0CE_0%,#F5E9D7_48%,#D9C9B3_100%)]" />
         }
       />
     ),
     ariaLabel: `${productName}, vista ${index + 1} de ${realImages.length}`,
   }));
   ```
3. **Móvil (< `lg`):** renderizar
   `<CardStack cards={deckCards} accent="#D35400" showDetails={false} />`
   cuando `realImages.length > 1`. **Con 0 o 1 imagen**, no montar el deck:
   - 1 imagen → mostrar esa única imagen (marco actual).
   - 0 imágenes → mantener el marcador editorial existente.
4. **Escritorio (≥ `lg`):** dejar la rama actual intacta (imagen + thumbnails
   verticales). No alterar `orientation`.
5. Reutilizar `GRADIENTS`/`GalleryFallback` ya presentes donde aplique. No
   duplicar el marcador.

---

## 7. Accesibilidad (prioridad 1)

- La tarjeta es un `<button>` con **nombre accesible** (`aria-label` con
  producto y vista). El `alt` de la imagen puede ir vacío si el botón ya
  nombra (evita anuncios duplicados).
- Navegación por teclado: `Tab` enfoca la tarjeta superior; ←/→ y ↑/↓ ciclan
  (ya incluido). No romperlo al desactivar detalles.
- `focus-visible` visible; el anillo del componente usa `zinc`; alinear al
  token de la marca si se ajusta el estilo.
- `prefers-reduced-motion`: respetado por el componente; no añadir animaciones
  propias.
- Contraste ≥ 4.5:1, touch targets ≥ 44×44px (flechas ≥ 44px).
- Un swipe vertical **no** debe secuestrar el scroll de la página (`touch-pan-y`
  ya lo cubre; verificar en móvil real).

---

## 8. Design system y estilo

- Paleta: carbon `#0B0B0B`, cream `#F5E9D7`, terracotta `#D35400`, coffee
  `#8B6F56` (tokens en `Front/src/app/globals.css`).
- Tipografía Space Grotesk (headings) / Manrope (body); precios con
  `tabular-nums` (aquí no aplica porque no hay texto en la tarjeta).
- Todo el texto de UI en **español**. Sin emoji como icono. Nada de marcas o
  proyectos previos en clases, variables ni comentarios.
- Comentarios en español, breves y explicando el *porqué*.

---

## 9. Restricciones

- No agregar dependencias (motion y lucide-react ya están).
- No tocar backend ni el contrato de `getImageUrls`.
- No romper el demo por defecto del componente instalado.
- No duplicar la galería en el DOM para alternar por CSS si eso duplica
  peticiones de imagen; preferir la detección por `matchMedia`.
- No commits ni push: entregar cambios en el árbol de trabajo.

---

## 10. Criterios de aceptación

- [ ] En móvil (< `lg`), el detalle de producto muestra las imágenes como
      Throw Deck arrastrable/flickable, **solo la foto** en cada tarjeta.
- [ ] No aparece título/subtítulo/precio en la tarjeta ni modal de detalles.
- [ ] El deck aparece únicamente con ≥ 2 imágenes; 1 imagen y 0 imágenes
      conservan su comportamiento actual (sin deck).
- [ ] En escritorio (≥ `lg`) la galería es idéntica a antes (thumbnails
      verticales).
- [ ] Se puede cambiar de imagen con gesto táctil, con arrastre de ratón y con
      flechas ←/→ / ↑/↓; el foco se mantiene en la tarjeta superior.
- [ ] Cada tarjeta tiene nombre accesible correcto; sin `alt` duplicado.
- [ ] El swipe vertical hace scroll de la página (no queda atrapado).
- [ ] `prefers-reduced-motion` respetado.
- [ ] Sin errores de `typecheck` ni de `build`.

---

## 11. Verificación

```bash
cd Front && npm run typecheck && npm run build
```

Comprobación manual (DevTools responsive):

- **< `lg` (p. ej. 390×844 y 768×1024):** deck de solo imágenes, arrastrar,
  flick, flechas y teclado; contador de posición legible; scroll vertical
  intacto.
- **≥ `lg` (p. ej. 1280×800):** galería sin cambios (thumbnails a la izquierda).
- Producto con 1 imagen y producto sin imágenes: sin deck, sin errores.
- `prefers-reduced-motion: reduce` (emulación DevTools): sin animación de vuelo
  y sin fallos.

> Nota: `next dev` reescribe el bloque `<!-- BEGIN:nextjs-agent-rules -->` de
> `Front/AGENTS.md`. **No borrarlo**; si aparece como cambio sin confirmar,
> inclúyelo junto al trabajo.

---

## 12. Entregables

1. `Front/src/components/kokonutui/card-stack.tsx` (instalado + ajustes de §5).
2. `Front/src/components/products/ProductGallery.tsx` (rama móvil con el deck).
3. Resumen del cambio: qué se editó, decisiones tomadas (breakpoint), y salida
   de `typecheck` y `build`.
