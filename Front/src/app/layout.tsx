import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Manrope } from "next/font/google";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { versionedIcon } from "@/lib/pwa-icons";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: "UpBuy",
  description: "E-commerce tienda online de calzados y accesorios de moda.",
  // El manifiesto lo aporta `src/app/manifest.ts` (Next añade su `<link>`).
  // iOS no lo usa del todo: necesita `apple-touch-icon` y `appleWebApp`.
  applicationName: "UPBUY",
  appleWebApp: {
    capable: true,
    title: "UPBUY",
    // Contenido a sangre bajo la barra de estado; el diseno ya reserva el
    // area segura con `env(safe-area-inset-top)` en las cabeceras.
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icon/LogoTerracota.ico",
    apple: versionedIcon("/icons/apple-touch-icon.png"),
  },
  // iOS convierte teléfonos/correos en enlaces automáticamente; eso cambia el
  // DOM antes de hidratar y provoca mismatches en la página de contacto.
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
    date: false,
  },
};

// `viewportFit: "cover"` habilita `env(safe-area-inset-*)`: la barra inferior
// movil y el contenido la usan para no quedar bajo el notch o el home indicator.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B0B0B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // `suppressHydrationWarning` es una defensa deliberada: extensiones del
    // navegador (Grammarly, traductores, gestores de contraseñas, etc.) añaden
    // atributos como `location="localhost"` a <body> antes de que React
    // hidrate. Sin esto, Next muestra el overlay de React hydration error.
    // Solo se suprime el warning del atributo en ESTOS DOS elementos; no
    // oculta errores de hidratación del resto del árbol.
    <html
      lang="es"
      className={`${spaceGrotesk.variable} ${manrope.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Si JavaScript no se ejecuta, el contenido animado no debe quedar
            invisible: se anulan los estados iniciales de opacidad/transform. */}
        <noscript>
          <style>{`[data-reveal],[data-animate]{opacity:1!important;transform:none!important}`}</style>
        </noscript>
      </head>
      <body className="antialiased font-sans" suppressHydrationWarning>
        <ServiceWorkerRegistrar />
        {/* Pixel de Meta: solo mide si el usuario autoriza la categoria de
            marketing; el panel /admin queda excluido. */}
        <MetaPixel />
        {children}
      </body>
    </html>
  );
}
