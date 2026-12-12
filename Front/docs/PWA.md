# PWA (aplicación instalable) — Front

UPBUY se instala como aplicación desde el navegador (Chrome/Edge/Android y
"Safari → Añadir a pantalla de inicio" en iOS). No hay app nativa ni tienda de
aplicaciones: es la misma web con manifiesto, iconos y service worker.

## Piezas

| Archivo                                        | Para qué                                                        |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `src/app/manifest.ts`                          | Manifiesto (`/manifest.webmanifest`): nombre, iconos, standalone, atajos. |
| `public/icons/*`                               | Iconos 192/512 (`any` y `maskable`) y `apple-touch-icon` (180). |
| `src/app/layout.tsx`                           | `appleWebApp`, `applicationName` e `icons.apple`; `themeColor` y `viewportFit` en `viewport`. |
| `public/sw.js`                                 | Service worker: offline + cache de estáticos.                  |
| `public/offline.html`                          | Página de respaldo sin conexión (autocontenida, sin chunks).    |
| `src/components/pwa/ServiceWorkerRegistrar.tsx`| Registra `sw.js` (solo en producción).                          |
| `src/components/pwa/InstallProvider.tsx`       | Estado de instalación (prompt nativo + hoja de instrucciones) compartido. |
| `src/components/pwa/InstallAppRow.tsx`         | Fila «Instalar app» del menú móvil.                            |
| `src/components/home/HeroHighlights.tsx`       | Carrusel del hero (producto destacado ↔ instalar app).          |
| `next.config.ts` (`headers`)                   | `sw.js` sin caché.                                             |

## Criterios de instalación (Chrome)

Chrome ofrece instalar (y dispara `beforeinstallprompt`) cuando se cumple:

- Servido por HTTPS.
- Manifiesto con `name`/`short_name`, iconos de 192 y 512 px, `start_url` y
  `display` (`standalone`, `fullscreen`, `minimal-ui` o
  `window-controls-overlay`).
- `prefer_related_applications` ausente o `false`.
- Heurística de interacción: el usuario tocó la página y pasó ≥ 30 s.
- La app no está ya instalada.

El service worker **ya no es obligatorio** para instalar en Chrome; aquí existe
para dar soporte offline y cachear estáticos.

## Reglas

- Los textos de la UI y de la página offline van en **español**.
- El service worker **nunca** cachea `/api/*` ni HTML autenticado: las
  navegaciones son red-primero. Si hace falta, sube `VERSION` en `sw.js` para
  invalidar la caché anterior.
- El registro del service worker solo corre en `NODE_ENV=production`; en
  `next dev` la instalabilidad del manifiesto sigue funcionando.
- Si se cambia el logo, regenerar `public/icons/*` con estos porcentajes:
  - `icon-192/512` (`any`): logo al **92 %** sobre fondo transparente.
  - `icon-maskable-192/512`: logo al **60 %** sobre carbon. El margen es
    deliberado: Android recorta los iconos maskable con la forma del launcher
    (círculo/squircle) y un logo más grande se ve incompleto.
  - `apple-touch-icon` (180): logo al **82 %** sobre carbon (iOS redondea las
    esquinas).

## Instalación dentro de la app

- `InstallProvider` (en el layout de `(store)`) centraliza el estado: captura
  `beforeinstallprompt`, detecta iOS y standalone, y aloja la hoja de
  instrucciones. El menú móvil (`InstallAppRow`) y el hero
  (`HeroHighlights`) lo consumen; no montes lógica de instalación suelta.
- El carrusel del hero alterna cada `ROTATE_MS` (3 s) entre el producto
  destacado y el botón de instalar, con cross-fade y la misma altura que la
  tarjeta original. Se pausa con el cursor encima, al enfocar y con la pestaña
  en segundo plano; con `prefers-reduced-motion` la transición es solo opacidad.
- Si ya está instalada (standalone) el botón y el slide de instalación no se
  muestran.

## Probar

- Local: `npm run dev` en `Front` (o `npm run build && npm start`). En Chrome,
  DevTools → **Application** → *Manifest* muestra el manifiesto y el botón
  *Installability*. Con `next dev` el service worker no se registra.
- Producción: abrir la URL en el móvil y usar *Instalar app* / *Añadir a
  pantalla de inicio*. Debe abrir a pantalla completa, sin barra del navegador.
- Tras cambiar un icono, Android conserva el anterior mientras la app siga
  instalada: **desinstala y vuelve a instalar**, o borra los datos del sitio en
  Chrome, para ver el icono nuevo.
- Offline: instalar, abrir una vez y activar modo avión; debe verse
  `offline.html`.
