import type { MetadataRoute } from "next";
import { versionedIcon as icon } from "@/lib/pwa-icons";

// Manifiesto de la PWA de UPBUY.
//
// Next sirve este archivo en `/manifest.webmanifest` y enlaza el `<link
// rel="manifest">` solo, sin tocar `metadata.manifest`.
//
// Cubre los requisitos de instalacion de Chrome/Edge/Android: `name` o
// `short_name`, iconos de 192 y 512 px, `start_url`, `display` standalone y
// `prefer_related_applications` ausente. iOS/Safari ignora parte del manifiesto
// y usa `apple-touch-icon` + `apple-mobile-web-app-*` (ver app/layout.tsx).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "UPBUY — Moda y accesorios",
    short_name: "UPBUY",
    description:
      "Compra calzado y accesorios de moda en UPBUY: envio a todo el pais y pago seguro.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0B0B0B",
    theme_color: "#0B0B0B",
    lang: "es",
    dir: "ltr",
    categories: ["shopping", "lifestyle"],
    icons: [
      {
        src: icon("/icons/icon-192.png"),
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: icon("/icons/icon-512.png"),
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: icon("/icons/icon-maskable-192.png"),
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: icon("/icons/icon-maskable-512.png"),
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    // Accesos rapidos al mantener pulsado el icono (Android/Chrome).
    shortcuts: [
      {
        name: "Tienda",
        short_name: "Tienda",
        url: "/productos",
        icons: [{ src: icon("/icons/icon-192.png"), sizes: "192x192" }],
      },
      {
        name: "Carrito",
        short_name: "Carrito",
        url: "/carrito",
        icons: [{ src: icon("/icons/icon-192.png"), sizes: "192x192" }],
      },
      {
        name: "Mis pedidos",
        short_name: "Pedidos",
        url: "/cuenta/pedidos",
        icons: [{ src: icon("/icons/icon-192.png"), sizes: "192x192" }],
      },
    ],
  };
}
