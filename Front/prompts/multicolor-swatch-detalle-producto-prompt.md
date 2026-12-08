# Prompt — Multicolor en el swatch del detalle de producto

Destinado a un agente o IA con herramientas de ejecución. Copia y pega este
archivo completo como instrucción. Trabaja **desde `Front/`**.

---

## 1. Objetivo

En el detalle de producto, los colores compuestos (`Blanco/Negro`,
`Blanco/Amarillo`, `Negro/Rojo`, `Beige/Blanco`, `Blanco con Azul y Negro`…)
hoy caen al **círculo neutro** porque el nombre completo no existe en el mapa de
swatches. El resultado es un círculo sin color.

Meta: que esos colores compuestos muestren un **círculo con un gradiente** de
los dos (o más) colores que los componen. Los colores simples siguen igual.

Fuera de alcance: cambiar el formulario de admin, el backend, el carrito o el
contrato de variantes. Solo cambia cómo se **dibuja** el swatch en el detalle.

---

## 2. Contexto y hallazgos (ya verificados)

- **Único lugar que dibuja el swatch:**
  `Front/src/components/products/ProductPurchasePanel.tsx`.
  - `COLOR_SWATCHES` es un `Record<string,string>` con 20 nombres en mayúsculas
    (`NEGRO`, `BLANCO`, `AMARILLO`, `VERDE`, `AZUL MARINO`…).
  - `normalize()` quita tildes, colapsa espacios y pone en mayúsculas.
  - `swatchColor(value)` devuelve el hex exacto o `null`.
  - En el JSX (líneas ~246–255) el círculo usa `backgroundColor: hex` cuando hay
    hex y, si no, un **gradiente neutro** de la marca. Ese es justo el caso que
    se ve "sin color" en los colores compuestos.
- **Los colores ya llegan como strings libres** desde el catálogo
  (`product.colors: string[]`) y el admin ya permite escribirlos con barra
  (`Front/src/components/admin/catalog/ProductDrawer.tsx` y
  `ArticuloNuevoForm.tsx`).
- **Backend:** `normalizeColors` (`Back/Services/catalog/productIdentity.service.js`)
  recorta a 40 caracteres y deduplica; **no restringe separadores**, así que
  `Blanco/Amarillo` es válido. **No hay cambios de backend.**
- **No hay librería de color** ni helper compartido de swatches: la paleta vive
  dentro del componente.
- El texto "Colores disponibles: …" que aparece en la captura viene del
  **description** del producto (texto libre), no de código.

---

## 3. Decisiones fijadas

1. **Extraer** la paleta y el cálculo del swatch a un módulo puro
   `Front/src/lib/color-swatches.ts`, para poder probar el parseo y dejar el
   panel delgado. El panel lo consume.
2. **Separadores aceptados** para partir un color compuesto:
   `/`, `+`, `,`, `|`, y las palabras ` y ` / ` con ` / ` e ` (con límites de
   palabra, sin distinguir mayúsculas). El principal y el de la captura es `/`.
   - `Verde oliva` **no** se parte (no contiene separador).
3. **Render:**
   - 1 color reconocido → círculo **sólido** (comportamiento actual).
   - ≥ 2 colores reconocidos → **gradiente diagonal con corte duro al 50%**
     (no un degradado suave, para que se distingan los dos colores; un
     blanco→negro suave se ve gris). Para 3+ colores, cortes repartidos.
   - 0 reconocidos → **neutro de marca** (comportamiento actual). Nunca se
     inventa un hex para un color desconocido.
4. Si un color compuesto mezcla un nombre conocido y uno desconocido
   (p. ej. `Blanco/Blanco roto inexistente`), se usan los conocidos; si queda
   uno solo, se pinta sólido.
5. Sin cambios en el `aria-label` ni en el texto del botón: el nombre visible ya
   describe el color; el círculo sigue siendo `aria-hidden`.

---

## 4. Módulo nuevo: `Front/src/lib/color-swatches.ts`

API tipada:

```ts
export type ColorSwatch =
  | { type: "solid"; color: string }
  | { type: "gradient"; color: string } // CSS listo para `backgroundImage`
  | null;

/** Paleta de referencia (mover tal cual desde ProductPurchasePanel). */
export const COLOR_SWATCHES: Record<string, string> = {
  NEGRO: "#0B0B0B",
  BLANCO: "#FFFFFF",
  // …el resto de la paleta actual…
};

export function getColorSwatch(value: string): ColorSwatch;
```

Reglas de `getColorSwatch`:

1. Normalizar a mayúsculas sin tildes (misma `normalize` que existe hoy).
2. Partir con:
   `/\s*[/+|,]\s*|\s+(?:y|con|e)\s+/i`.
3. Mapear cada parte con `COLOR_SWATCHES`; descartar las desconocidas.
4. `0` conocidos → `null`; `1` → `{ type: "solid", color: hex }`.
5. `≥ 2` → `{ type: "gradient", color: buildGradient(hexes) }` con:

```ts
// Corte duro: cada color ocupa una franja. Con 2: 50/50.
function buildGradient(hexes: string[]): string {
  const step = 100 / hexes.length;
  const stops = hexes
    .map((hex, index) => {
      const from = (step * index).toFixed(2);
      const to = (step * (index + 1)).toFixed(2);
      return `${hex} ${from}% ${to}%`;
    })
    .join(", ");
  return `linear-gradient(135deg, ${stops})`;
}
```

Comentarios en español, breves, explicando el porqué del corte duro.

---

## 5. Cambios en `ProductPurchasePanel.tsx`

- Eliminar `COLOR_SWATCHES`, `normalize` (si solo se usaba para el color; **ojo:
  `normalize` también alimenta `sameValue`**, así que si se queda, mantenerla) y
  `swatchColor`.
- Importar `getColorSwatch` desde `@/lib/color-swatches`.
- En el `map` de colores:

```tsx
const swatch = getColorSwatch(option);
const neutral = "linear-gradient(135deg, #EDE0CE 0%, #D9C9B3 100%)";

<span
  aria-hidden="true"
  className="h-5 w-5 shrink-0 rounded-full border border-black/15"
  style={{
    backgroundColor: swatch?.type === "solid" ? swatch.color : undefined,
    backgroundImage:
      swatch?.type === "gradient"
        ? swatch.color
        : swatch
          ? undefined
          : neutral,
  }}
/>
```

No tocar la lógica de selección, variantes, carrito ni el layout del botón.

---

## 6. Accesibilidad

- El círculo permanece `aria-hidden="true"`; el nombre del botón
  (`Color: Blanco/Amarillo`) ya transmite la información.
- No depender solo del color para el estado seleccionado: el botón ya cambia
  borde/fondo y usa `aria-pressed`.
- Contraste: el texto del botón no depende del swatch.
- Respetar `prefers-reduced-motion`: este cambio no añade animación.

---

## 7. Casos de prueba manuales

Con un producto que tenga estos colores, verificar el círculo:

- `Blanco` → sólido blanco (con borde visible sobre crema).
- `Blanco/Amarillo` → mitad blanco / mitad amarillo (diagonal).
- `Negro/Rojo` → mitad negro / mitad rojo.
- `Beige/blanco` → mitad beige / mitad blanco (sin distinguir mayúsculas).
- `Blanco con Negro` → gradiente blanco/negro.
- `Blanco con Azul y Negro` → gradiente de 3 franjas.
- `Verde oliva` (no está en la paleta) → neutro de marca, sin romperse.

---

## 8. Restricciones

- No agregar dependencias.
- No cambiar el backend ni el contrato de datos.
- No inventar hex para colores desconocidos.
- No commits ni push: dejar los cambios en el árbol de trabajo.

---

## 9. Criterios de aceptación

- [ ] Un color compuesto con separador (`/`, `+`, `,`, `|`, ` y `, ` con `, ` e `)
      se dibuja como gradiente con sus colores.
- [ ] Los colores simples siguen pintándose sólidos, igual que antes.
- [ ] Un color fuera de la paleta sigue usando el neutro de marca.
- [ ] Un compuesto con un solo color conocido se pinta sólido con ese color.
- [ ] `Blanco`, `Blanco/Amarillo` y `Negro/Rojo` se distinguen a simple vista.
- [ ] El texto y el `aria-label` del botón no cambian.
- [ ] `npm run typecheck` y `npm run build` pasan.

---

## 10. Verificación

```bash
cd Front && npm run typecheck && npm run build
```

Revisar en el navegador (DevTools móvil y escritorio) con los casos de §7, y
comprobar que la selección del color sigue habilitando tallas y "Comprar ahora"
cuando corresponde.

---

## 11. Entregables

1. `Front/src/lib/color-swatches.ts` (nuevo: paleta + `getColorSwatch`).
2. `Front/src/components/products/ProductPurchasePanel.tsx` (usa el helper).
3. Resumen del cambio, decisiones tomadas y salida de `typecheck` y `build`.
