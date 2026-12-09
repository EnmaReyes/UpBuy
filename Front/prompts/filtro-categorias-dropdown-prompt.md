# Prompt — Filtro de categorías compacto (dropdown) en `/productos`

Destinado a un agente o IA con herramientas de ejecución. Copia y pega este archivo
como instrucción al agente.

> **Antes de escribir código:** lee `../AGENTS.md`, `AGENTS.md`,
> `docs/DESIGN_SYSTEM.md`, `src/app/globals.css` (tokens) y el bloque
> `<!-- BEGIN:nextjs-agent-rules -->` de `AGENTS.md` (Next.js 16 tiene cambios
> que rompen convenciones de versiones anteriores; consulta
> `node_modules/next/dist/docs/` cuando dudes).

---

## 1. Objetivo

Reemplazar la fila de *pills* de categorías de la página de catálogo por un
**filtro compacto en dropdown**: un único disparador que ocupa una línea, abre
una lista ordenada de categorías con transición sutil, marca la categoría activa
y **no rompe** el contrato de URL (`?categoria=<slug>`).

De paso: **diagnosticar y corregir** las incongruencias y el retraso de carga
percibido al filtrar.

### Resultado esperado

- Un botón tipo `Todas las categorías ▾` (o el nombre de la categoría activa)
  que, al pulsarlo, despliega las categorías en una lista vertical.
- En **móvil** el panel ocupa el ancho disponible y las filas cumplen ≥ 44 px de
  alto; en **desktop** es un panel anclado al disparador.
- La categoría activa se resalta y el disparador la refleja **al instante**
  (sin esperar al servidor).
- Al elegir una categoría cambia `?categoria=` y se resetea `?pagina=` a 1.
- Selección orientada a rendimiento: feedback de carga inmediato y sin
  re-descargas evitables.

### No es el objetivo

- No tocar el backend ni el contrato `GET /api/categories` / `GET /api/products`.
- No cambiar el diseño general de la página, ni el hero, ni la rejilla, ni la
  paginación, ni el toolbar de búsqueda/curaría (solo su relación con categorías).

---

## 2. Contexto actual (código real)

| Pieza | Archivo | Notas |
| --- | --- | --- |
| Página del catálogo | `src/app/(store)/productos/page.tsx` | Server Component, `export const dynamic = "force-dynamic"` |
| Filtro actual | `page.tsx`, líneas **133–151** (`<nav aria-label="Filtrar por categoría">`) + componente local `CategoryPill` (líneas **218–240**) | Fila `flex flex-wrap gap-2` de `<Link>` |
| Barra de búsqueda y curaduría | `src/components/products/CatalogToolbar.tsx` | Formulario GET nativo; conserva `categoria` en un `<input hidden>` |
| Servicio de catálogo | `src/services/catalog/index.ts` | `listCategories()` y `listProducts()`; `listProducts` usa `revalidate: 0` |
| Invalidación de caché | `src/services/catalog/revalidate.ts` + `tags.ts` | `updateTag(CATALOG_TAG)` y `updateTag(categoriesTag())` |
| Estados vacío/error | `src/components/products/CatalogStates.tsx` | Reutilizar; no duplicar |
| Sync en vivo | `src/components/store/CatalogLiveSync.tsx` | Polling + `router.refresh()` en páginas de catálogo |
| Tipos | `src/types/catalog.ts` | `Category` incluye `productCount`, `description`, `slug`, `name` |
| Primitivos UI | `components.json` (`style: "base-nova"`), `@base-ui/react`, `motion` | **No hay** `ui/dropdown-menu` instalado todavía |

### Contrato de URL que hay que preservar (no romper)

`buildCategoryHref()` en `page.tsx` arma la URL de cada categoría:

- `q` → búsqueda
- `categoria` → slug de categoría (solo si existe y es válida)
- `destacados=1`, `nuevos=1`, `mas_vendidos=1` → curaduría
- `pagina` → **NO** se propaga al cambiar de categoría (debe resetear a 1)

La página valida el slug contra la lista real; un slug inexistente se trata como
`Todo` y **no** se filtra por una categoría inexistente (líneas 54–63). Mantén
ese comportamiento.

---

## 3. Trabajo específico

### Paso A — Elegir el primitivo (no inventar uno desde cero)

1. Revisar primero Kokonut UI: https://kokonutui.com/llms.txt. En este repo ya
   existen `src/components/kokonutui/smooth-tab.tsx` y `morphic-navbar.tsx`: sirven
   como **referencia de transiciones**, pero no son el patrón pedido. Si no hay
   un componente de dropdown/lista listo, se construye con los primitivos
   instalables.
2. Instalar el primitivo de menú con la CLI de shadcn (nunca pegando código a
   mano), desde `Front/`:

   ```bash
   npx shadcn@latest add dropdown-menu
   ```

   El estilo del repo es `base-nova`, así que debe resolver a los primitivos de
   `@base-ui/react`. Verifica qué archivo escribió en `src/components/ui/` y **edítalo
   en su sitio** si hace falta (los componentes instalados son código del proyecto).

   Si `dropdown-menu` no resuelve con la CLI, la alternativa aceptada es un menú
   con `@base-ui/react` (ya es dependencia) en un componente propio de
   `src/components/products/`. No instales dos librerías de menús a la vez.

### Paso B — Crear el componente cliente del filtro

Archivo nuevo: `src/components/products/CategoryFilterMenu.tsx` (`"use client"`).

Responsabilidad:

- Recibe `categories: Category[]` (ya vienen ordenadas por `sortOrder`, `name`
  desde el backend), `activeSlug: string | null` y `hrefFor(slug?: string): string`.
- Renderiza un disparador (trigger) que muestra:
  - `Todas las categorías` cuando `activeSlug` es `null`.
  - El **nombre** de la categoría activa cuando hay una.
  - Un icono `ChevronDown` de `lucide-react` (nada de emoji).
- Al abrir, muestra la lista vertical de categorías: la opción **Todo** primero y
  luego cada categoría. La activa lleva una marca (`Check` de `lucide-react`) y
  `aria-current="page"`.
- Cada opción es un `<Link>` real, **no** un `onClick` con `router.push`, para
  conservar: prefetch de Next, abrir en nueva pestaña, compartir URL y SEO.
- `productCount`: muéstralo **solo si es fiable** (ver Paso D, punto 4). Si no
  puedes garantizar que coincide con el total real filtrado, no lo muestres.

Detalles de implementación:

- Usa `htmlFor`/`id` si el trigger es un `<button>`; si el primitivo expone
  semántica de menú (`role="menu"`/`menuitem`), respétala.
- Transición **sutil**: anima `opacity` + un desplazamiento corto en `y`
  (p. ej. `y: 4 → 0`, `duration: 0.15–0.2`, `ease: "easeOut"`) con `motion`
  (`import { motion, AnimatePresence } from "motion/react"`; confirma el import
  contra los componentes Kokonut ya instalados).
- Respeta `prefers-reduced-motion`: si el usuario lo pidió, abre/cierra sin
  animación. Revisa el patrón existente en `src/app/globals.css` (línea ~156) y
  en `src/components/shared/Reveal.tsx`.
- Cierra el panel con `Escape`, clic fuera y al navegar (el cambio de
  `searchParams` desmonta/refresca; si usas estado local, escucha `usePathname`).
- Touch targets ≥ 44×44 px; focus visible en el trigger y en cada opción (usa el
  anillo `ring-ring`/`terracotta` del design system).

### Paso C — Integrar en `page.tsx`

1. Elimina el `<nav>` de pills (líneas 133–151) y el componente local
   `CategoryPill` (líneas 218–240).
2. Coloca `<CategoryFilterMenu>` en su lugar, pasándole `categories`,
   `activeSlug={appliedCategorySlug}` y `hrefFor={buildCategoryHref}`.
3. Mantén el encabezado `h2 sr-only` ("Resultados del catálogo") y **no** cambies
   el `<h1>` dinámico que muestra el nombre de la categoría (líneas 106–114).
4. Sobre `buildCategoryHref`: conserva `q`, `destacados`, `nuevos`,
   `mas_vendidos` y **no** propagues `pagina`. Añade un comentario breve en
   español recordando que cambiar de categoría resetea la paginación.
5. Si `categories.length === 0`, no renderices el filtro (igual que hoy).

### Paso D — Diagnóstico y corrección de incongruencias / retraso

Documenta en la sección "Verificación" qué encontraste y qué corregiste. Puntos a
revisar (confirma cada uno leyendo el código antes de afirmarlo):

1. **Sin feedback de carga.** `page.tsx` es `force-dynamic`; al pulsar una
   categoría hay una navegación RSC completa sin `loading.tsx` ni `<Suspense>`,
   lo que se percibe como "congelado". Soluciones aceptadas:
   - Crear `src/app/(store)/productos/loading.tsx` con un esqueleto que respete
     el layout (rejilla 2/3/4 columnas), o
   - envolver la zona de resultados en `<Suspense fallback={...}>` con un
     esqueleto.
   El filtro (cliente) debe permanecer interactivo durante la carga.
2. **`listCategories()` se re-pide en cada navegación.** El fetch de categorías en
   `src/services/catalog/index.ts` no fija `revalidate`, así que no aprovecha el
   tag `categoriesTag()`. Las categorías cambian poco: dales una ventana de caché
   (p. ej. `revalidate: 300`) manteniendo `tags: [CATALOG_TAG, categoriesTag()]`,
   para que `revalidateCatalog()` siga invalidando al guardar en el panel.
   Verifica el flujo `notifyCatalogChanged` / `revalidateCatalog` antes y después.
3. **Fetch secuencial antes de productos.** Hoy se esperan las categorías (para
   validar el slug) y **luego** los productos. Con categorías cacheadas el costo
   baja; si aún notas latencia, evalúa pedir ambas en paralelo y, si el slug es
   inválido, descartar el filtro. No cambies el comportamiento "slug inválido =
   Todo".
4. **`productCount` puede no coincidir.** `Back/Services/catalog/categories.service.js`
   cuenta la relación `products` **completa**, sin filtrar por productos
   publicados. Si el número mostrado no equivale al total real del listado
   filtrado, hay incongruencia visible para el usuario: en ese caso, **no
   muestres el contador** (o confírmalo contra `GET /api/products?category=<slug>`).
5. **Estado visual del trigger.** Al navegar, el nombre en el trigger debe
   actualizarse de inmediato (el slug viene de la URL). No dependas del `h1`
   del servidor para comunicar la selección.
6. **Doble filtro de categoría.** Hoy coexisten el `<nav>` de pills y el
   `<input hidden name="categoria">` del toolbar. Tras el cambio debe quedar **una
   sola** fuente de selección de categoría (el dropdown); el hidden del toolbar
   se mantiene para que "Filtrar" no pierda la categoría, pero el usuario no debe
   ver dos controles de categoría.
7. **Interacción con `CatalogLiveSync`.** Ese componente hace `router.refresh()`
   cada 25 s en páginas de catálogo. Confirma que el refresco no cierra el
   dropdown abierto de forma abrupta ni provoca parpadeo; si ocurre, protege el
   estado abierto del menú.

Si el tiempo lo permite, mide el tiempo entre clic y contenido con las DevTools
(pestaña Network/Performance) y anótalo en la verificación (antes/después).

---

## 4. Accesibilidad (obligatorio)

- Textos de UI **en español**; sin copy comercial en inglés.
- El trigger es un control operable por teclado: `Enter`/`Space` abre, flechas
  navegan las opciones, `Enter` selecciona, `Escape` cierra y devuelve el foco al
  trigger (si el primitivo no lo hace, impleméntalo).
- `aria-expanded` en el trigger; el nombre accesible debe indicar el estado
  ("Categoría: Todas las categorías" o equivalente). Añade `aria-label` si el
  texto visible no basta.
- `aria-current="page"` en la opción activa.
- Botones de solo icono con `aria-label`; contraste ≥ 4.5:1; focus visible.
- Respeta `prefers-reduced-motion`.

## 5. Estilo y tokens

- Usa tokens del design system: `text-carbon`, `bg-card`, `border-border`,
  `hover:border-terracotta`, `text-terracotta-deep`, radios `rounded-lg`/`xl`.
- Tipografía: Space Grotesk en el disparador si va como heading del filtro;
  Manrope en la lista.
- Precios/números con `tabular-nums` (aquí aplica a `productCount` si se
  muestra).
- Nada de emoji como icono; solo `lucide-react`.

## 6. Verificación (compuerta de salida)

### Comandos

```bash
cd Front && npm run typecheck && npm run build
```

No hay lint en `Front/`: esos dos comandos son la verificación.

### Matriz de pruebas manuales (DevTools Responsive, con backend en vivo)

- [ ] **Apertura/cierre**: abre con clic y con teclado (`Enter`/`Space`); cierra
      con `Escape`, clic fuera y al elegir una opción.
- [ ] **Selección**: `Todo` y cada categoría navegan a la URL correcta
      (`?categoria=<slug>`) y **resetean** `pagina` a 1.
- [ ] **Persistencia de filtros**: con `q`, `destacados`, `nuevos` o
      `mas_vendidos` activos, al cambiar de categoría se conservan.
- [ ] **Slug inválido**: `/productos?categoria=no-existe` se trata como "Todo"
      (sin filtrar) y el trigger dice "Todas las categorías".
- [ ] **Estado activo**: la categoría activa queda marcada y el trigger muestra
      su nombre de inmediato.
- [ ] **Carga**: al cambiar de categoría se ve el esqueleto/feedback (no pantalla
      congelada); el dropdown sigue interactivo.
- [ ] **Layout**: en móvil y desktop el filtro **ocupa mucho menos alto** que la
      fila de pills anterior y no empuja la rejilla en exceso.
- [ ] **Premium/CLS**: no hay salto de layout al abrir (CLS < 0.1).
- [ ] **`CatalogLiveSync`**: el refresco automático no cierra el menú abierto de
      forma brusca.
- [ ] **Sin regresiones**: búsqueda, curaduría, paginación y estados
      vacío/error siguen funcionando.

### Entrega

En el resumen final indica:

1. Archivos creados/modificados.
2. Qué primitivo usaste y por qué (Kokonut vs shadcn/Base UI).
3. Incongruencias encontradas y cómo las corregiste (los 7 puntos del Paso D,
   marcando los que aplicaban).
4. Resultado de `npm run typecheck && npm run build`.

## 7. Restricciones (no hacer)

- No introducir nombres de terceros ni marcas ajenas a UPBUY.
- No romper el contrato de URL ni el comportamiento "slug inválido = Todo".
- No pasar el filtrado a cliente con datos ya cargados si eso cambia la fuente de
  verdad; el backend sigue siendo la fuente.
- No mostrar un `productCount` que no coincida con el total real.
- No usar emoji como icono ni copy en inglés.
- No añadir dependencias de UI sin pasar por la CLI de shadcn/Kokonut.
