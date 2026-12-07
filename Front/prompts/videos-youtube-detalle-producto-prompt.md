# Prompt — Videos de YouTube en el detalle de producto + límite de 5

Destinado a un agente o IA con herramientas de ejecución. Copia y pega este
archivo completo como instrucción.

---

## 1. Objetivo

Ampliar "Material de promoción" del producto para que:

1. Acepte **videos de YouTube** además de Google Drive.
2. Los videos de YouTube se **reproduzcan dentro de UPBUY** (iframe embebido),
   nunca redirigiendo a youtube.com.
3. El reproductor use el **modo de privacidad** y **la menor cantidad de
   opciones/ruido de YouTube** posible, con parámetros recomendados.
4. La carga de links en el **panel admin** (crear y editar producto) acepte y
   valide URLs de YouTube.
5. El máximo de videos por producto pase de **3 a 5**.

Fuera de alcance: cambiar el diseño general de la sección, el backend de
pedidos, el checkout o el catálogo de proveedores.

---

## 2. Contexto y hallazgos (ya verificados)

- **Detalle público:** `Front/src/app/(store)/producto/[slug]/page.tsx` (línea
  ~334) renderiza
  `<ProductVideosReels urls={product.promotionVideos ?? []} />`.
- **Componente de videos:** `Front/src/components/products/ProductVideosReels.tsx`
  - Hoy solo entiende Google Drive (`getDriveFileId`, `toPlayableUrl`,
    `toPosterUrl`).
  - Las URLs que no son Drive se meten **tal cual** en el `iframe` del modal
    (`toPlayableUrl` devuelve `url`).
  - `VideoReel` usa la miniatura de Drive para portada y para detectar la
    proporción real. `VideoViewer` es el modal con `<iframe>` y cierre con
    `Escape`/click fuera.
  - Default de proporción: `9/16` (`DEFAULT_RATIO`), con límites `9/16`–`16/9`.
- **Admin — editar producto:** `Front/src/components/admin/catalog/ProductDrawer.tsx`
  - Estado `promotionVideos`, lista con borrar, input y botón "Añadir".
  - Límite duro `>= 3` (varias veces) y texto "Máximo 3 videos".
  - Placeholder `https://drive.google.com/...`; solo valida `^https://`.
  - No muestra previsualización.
- **Admin — nuevo artículo:** `Front/src/components/admin/articulos/ArticuloNuevoForm.tsx`
  - `addVideo` limita a `3` y valida `https://`.
  - Tiene su **propio** `toPlayableUrl` (usa `uc?export=download&id=...`), que
    **no coincide** con el de `ProductVideosReels` (`file/d/<id>/preview`).
  - Muestra previsualización con `<iframe className="aspect-video">`.
- **Tipos:** `Front/src/types/catalog.ts` (`promotionVideos?: string[]`) y
  `Front/src/types/admin.ts` (`promotionVideos: string[]`). No hace falta
  cambiarlos.
- **Acción admin:** `Front/src/services/admin/catalog.actions.ts` ya envía
  `promotionVideos` en `create`/`update`. No cambia.
- **Backend:**
  - `Back/DataBase/models/Product.js`: `promotionVideos` es `JSONB` (array).
  - `Back/Services/catalog/catalogAdmin.service.js` (crear) normaliza y hace
    `.slice(0, 10)`.
  - `Back/Services/catalog/catalogQuery.service.js`: mapeo de lectura
    (`toArray`) y normalizador `EDITABLE.promotionVideos` (`.slice(0, 10)`).
  - **El backend ya tolera hasta 10**; el límite de 3 es solo de la UI.
- **Dependencias disponibles:** `motion`, `lucide-react`, `next` 16, React 19,
  Tailwind v4. **No hace falta instalar nada**: el parseo de URLs de YouTube es
  trivial y el reproductor es un `<iframe>`.

---

## 3. Decisiones fijadas

1. **Sin dependencias nuevas.** Un módulo compartido de parseo/embed resuelve
   todo. *(Opcional, solo si el equipo lo pide: `react-lite-youtube-embed` para
   fachada perezosa; no es necesario porque ya existe un modal que carga el
   iframe al hacer click.)*
2. **Modo privacidad:** usar `https://www.youtube-nocookie.com/embed/<id>`.
3. **Reproducción interna:** siempre dentro del `VideoViewer` (iframe). Prohibido
   abrir `youtube.com` en pestaña nueva o usar `<a href>`.
4. **Opciones mínimas recomendadas** (ver §4). Se mantienen los **controles
   nativos** (`controls=1`): ocultarlos impide pausar/rebobinar y empeora la
   usabilidad; "mínimo" aquí significa sin muro de relacionados, sin branding y
   sin anotaciones.
5. **Proporción:**
   - YouTube normal / `watch` / `live` → `16/9`.
   - YouTube `shorts` → `9/16`.
   - Drive → se detecta con la miniatura (comportamiento actual).
6. **Límite 5** en UI y en validación de escritura del backend. La lectura se
   mantiene tolerante para no romper datos viejos.
7. **Un solo parser compartido** y una sola forma de convertir Drive
   (`/preview`). Se elimina la duplicación de `ArticuloNuevoForm`.
8. **Solo proveedores conocidos** (Drive y YouTube). Una URL no reconocida no se
   embebe: se rechaza en admin y, en el detalle, se ignora o muestra un aviso
   (nunca se mete una URL arbitraria en un iframe).

---

## 4. Parámetros del embed de YouTube

Construir el `src` así (ID validado con `^[A-Za-z0-9_-]{11}$`):

```
https://www.youtube-nocookie.com/embed/<ID>?autoplay=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&color=white
```

- `autoplay=1`: el iframe se monta tras un click del usuario, así que es seguro
  y esperado.
- `rel=0`: limita los relacionados al mismo canal (YouTube no garantiza que
  desaparezcan del todo; es lo máximo controlable desde el embed).
- `modestbranding=1`: reduce el branding (parámetro heredado; se mantiene por
  compatibilidad).
- `playsinline=1`: reproduce inline en iOS en vez de pantalla completa forzada.
- `iv_load_policy=3`: sin anotaciones.
- `color=white`: barra de progreso neutra.
- **No** poner `controls=0` (se pierde pausa/seek).
- **No** usar `enablejsapi` ni la API de YouTube: no se necesita.

Thumbnail:
`https://i.ytimg.com/vi/<ID>/maxresdefault.jpg` con respaldo a
`https://i.ytimg.com/vi/<ID>/hqdefault.jpg` (algunos videos no tienen `maxres`).
En `shorts`, la miniatura vertical ya es 9/16.

Atributos del `<iframe>`:
`title` descriptivo en español, `loading="lazy"`, y
`allow="autoplay; encrypted-media; picture-in-picture; fullscreen"`.

---

## 5. Módulo compartido (nuevo)

Crear `Front/src/lib/video.ts` con una API tipada y testeable:

```ts
export type VideoProvider = "drive" | "youtube";

export type VideoDescriptor = {
  provider: VideoProvider;
  id: string;
  /** URL lista para el iframe (Drive /preview o YouTube-nocookie). */
  embedUrl: string;
  /** Portada; null si no aplica. */
  posterUrl: string | null;
  /** Proporción conocida (16/9, 9/16); null = detectar por la portada. */
  ratio: number | null;
};

export function parseVideoUrl(raw: string): VideoDescriptor | null;
export function isSupportedVideoUrl(raw: string): boolean;
```

Reglas de parseo (recortar, validar `https`, devolver `null` si no es válido):

- **YouTube** (ID de 11 caracteres `[A-Za-z0-9_-]`):
  - `youtube.com/watch?v=<id>`
  - `youtu.be/<id>`
  - `youtube.com/embed/<id>`
  - `youtube.com/live/<id>`
  - `youtube.com/shorts/<id>` → `ratio = 9/16`
  - Variantes `m.` y `www.`; ignorar parámetros extra (`t`, `si`, `list`).
- **Drive** (mantener comportamiento):
  - `drive.google.com/file/d/<id>/...`
  - `drive.google.com/open?id=<id>`
  - `drive.google.com/uc?...id=<id>`
  - `embedUrl = https://drive.google.com/file/d/<id>/preview`
  - `posterUrl = https://drive.google.com/thumbnail?id=<id>&sz=w1600`
  - `ratio = null` (se detecta con `onLoad` de la portada).
- Cualquier otro host → `null`.

Codificar el ID con `encodeURIComponent` al construir el `src`. No concatenar la
URL cruda del usuario.

---

## 6. Cambios por archivo

### 6.1 `Front/src/components/products/ProductVideosReels.tsx`

- Reemplazar los helpers locales por `parseVideoUrl`/`VideoDescriptor`.
- `VideoReel`:
  - Portada: usarla si `posterUrl` existe; para YouTube, implementar el
    respaldo `maxres → hq` (un pequeño componente con `onError` o un
    `SafeImage` con fuente alternativa).
  - Importante: en YouTube **no** derivar la proporción del tamaño natural de la
    miniatura (puede venir con barras); usar `descriptor.ratio` y, si es `null`,
    el fallback actual.
  - Tarjeta horizontal (`16/9`): ancho acotado (p. ej.
    `w-[min(85vw,28rem)]`), sin el `h-[22rem]` fijo que la haría enorme.
    Tarjeta vertical (`9/16`) y Drive: conservar el comportamiento actual.
  - Mantener overlay, botón de play, focus visible y `aria-label`.
- `VideoViewer`:
  - `src` = `descriptor.embedUrl`; `title` en español; `allow` según §4.
  - Mantener cierre con `Escape`, click fuera, bloqueo de scroll y botón 44×44.
  - **No** usar enlaces externos. Si `parseVideoUrl(url)` es `null`, no renderizar
    el video (o mostrar un aviso discreto tipo "Video no disponible").
- Filtrar `urls` con `parseVideoUrl` antes de pintar; conservar el índice
  visible coherente (contar solo las válidas).

### 6.2 `Front/src/components/admin/catalog/ProductDrawer.tsx`

- Cambiar el límite `>= 3` → `>= 5` en input, botón y guardas del `onClick`.
- Texto: "Máximo 5 videos" y placeholder
  `https://drive.google.com/... o https://youtube.com/...`.
- Validar con `isSupportedVideoUrl`; si no es válido, mostrar un error en
  español (añadir estado `videoError` o reutilizar el `error` del editor) en vez
  de fallar en silencio.
- Evitar duplicados (ya se hace con `includes`), manteniendo el orden.
- *(Opcional, recomendado)* Mostrar junto a cada URL una etiqueta del proveedor
  ("YouTube" / "Drive") y una miniatura pequeña usando `posterUrl`.

### 6.3 `Front/src/components/admin/articulos/ArticuloNuevoForm.tsx`

- Eliminar el `toPlayableUrl` local y usar `parseVideoUrl` / `isSupportedVideoUrl`.
- `addVideo`: límite `5`, mensaje "El máximo es 5 videos por producto." y error
  claro para URLs no soportadas.
- Placeholder con YouTube y Drive.
- Previsualización: usar `descriptor.embedUrl`; `aspect-video` para 16/9 y
  `aspect-[9/16]` (con ancho acotado) para shorts. Añadir `title` y `loading`
  razonables.
- Texto de ayuda: "Acepta enlaces de Google Drive y YouTube."

### 6.4 Backend (recomendado, para no depender solo de la UI)

- Crear un normalizador compartido (p. ej. en
  `Back/Utils/promotionVideos.js`) que:
  - recorte y filtre vacíos,
  - elimine duplicados,
  - valide host permitido (`drive.google.com`, `youtube.com`, `youtu.be`,
    `youtube-nocookie.com`),
  - limite a **5**.
- Aplicarlo en:
  - `catalogAdmin.service.js` (crear): sustituir el bloque actual y `.slice(0,10)`.
  - `catalogQuery.service.js` (`EDITABLE.promotionVideos`): `.slice(0, 5)` y
    validación.
- La lectura (`toArray`) se deja tolerante.
- Si se prefiere no endurecer el backend, como mínimo alinear el `slice` a 5 y
  documentarlo. **No** romper productos existentes con URLs viejas: si una URL no
  pasa la allowlist, descartarla solo en escritura nueva, no en lectura.
- Añadir test puro (sin DB) del normalizador en `Back/test/` (patrón
  `node --test`): URLs válidas de Drive/YouTube, shorts, inválidas, duplicados y
  corte a 5.

---

## 7. UX y accesibilidad

- Todo el texto de UI en **español**; nada de copy en inglés ni marcas ajenas.
- El botón de play abre el visor interno; nunca navega fuera.
- `aria-label` por reel ("Reproducir video de promoción N"), `title` en iframes.
- Focus visible, touch targets ≥ 44×44 px, cierre con `Escape` y click fuera.
- Respetar `prefers-reduced-motion` en las transiciones existentes.
- Estados vacíos: si todas las URLs son inválidas, no renderizar la sección.

---

## 8. Seguridad

- No interpolar la URL cruda en el `iframe`; solo `embedUrl` construida desde el
  ID validado.
- Allowlist de hosts; una URL desconocida no se embebe jamás.
- Mantener `https` obligatorio.
- No exponer secretos ni credenciales; solo URLs públicas.

---

## 9. Restricciones

- No agregar dependencias (el módulo de parseo es suficiente).
- No tocar el diseño/estructura general de la sección ni el contrato de
  `GET /api/products/:id` (ya devuelve `promotionVideos`).
- No romper el flujo de videos de Drive.
- No commits ni push: dejar los cambios en el árbol de trabajo.

---

## 10. Criterios de aceptación

- [ ] Un producto con URL de YouTube (normal o `shorts`) reproduce el video
      **dentro** de UPBUY, sin redirigir.
- [ ] Se usan `youtube-nocookie`, `rel=0`, `modestbranding=1`, `playsinline=1`,
      `iv_load_policy=3`; sin API ni enlaces externos.
- [ ] `shorts` se muestra vertical (9/16) y el video normal horizontal (16/9).
- [ ] Drive sigue funcionando igual (portada, proporción y reproducción).
- [ ] El panel admin (crear y editar) acepta URLs de YouTube y Drive, valida y
      muestra error claro para URLs no soportadas.
- [ ] El límite es **5** en la UI (nuevo y edición) y en la validación de
      escritura del backend.
- [ ] Una URL arbitraria no se embebe (se rechaza/ignora con aviso).
- [ ] `typecheck`, `build` y tests del backend pasan.

---

## 11. Verificación

```bash
cd Front && npm run typecheck && npm run build
cd Back && npm test
```

Casos manuales:

- Producto con 1 link de YouTube `watch`, 1 de `shorts` y 1 de Drive:
  - las tres tarjetas muestran portada y proporción correcta;
  - al reproducir, el video corre interno en el modal;
  - `Escape` y click fuera cierran.
- Admin: añadir YouTube y Drive; rechazar `https://example.com/video`; no pasar
  de 5; editar y guardar persistente.
- Producto sin videos: la sección no aparece.
- `prefers-reduced-motion: reduce`: sin animaciones problemáticas.

---

## 12. Entregables

1. `Front/src/lib/video.ts` (nuevo parser compartido).
2. `Front/src/components/products/ProductVideosReels.tsx` actualizado.
3. `Front/src/components/admin/catalog/ProductDrawer.tsx` actualizado.
4. `Front/src/components/admin/articulos/ArticuloNuevoForm.tsx` actualizado.
5. Backend: normalizador + uso en `catalogAdmin.service.js` y
   `catalogQuery.service.js` + test.
6. Resumen del cambio, decisiones tomadas y salida de `typecheck`, `build` y
   `npm test`.