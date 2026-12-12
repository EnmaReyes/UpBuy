// Version de los iconos de la PWA.
//
// Al regenerar `public/icons/*`, sube este numero: el manifiesto y el
// `apple-touch-icon` emiten las URLs con `?v=<version>` y el navegador vuelve a
// descargarlos en vez de reutilizar el cache anterior. La app ya instalada
// necesita ademas desinstalar/reinstalar para que el launcher actualice el icono.
export const ICON_VERSION = "3";

export const versionedIcon = (path: string) => `${path}?v=${ICON_VERSION}`;
