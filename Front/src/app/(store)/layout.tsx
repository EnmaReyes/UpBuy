import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { MobileMenu } from "@/components/layout/MobileMenu";
import { MobileMenuProvider } from "@/components/layout/MobileMenuProvider";
import { MobileTabBar } from "@/components/layout/MobileTabBar";
import { CookieConsentBanner } from "@/components/legal/CookieConsentBanner";
import { CatalogLiveSync } from "@/components/store/CatalogLiveSync";
import { InstallProvider } from "@/components/pwa/InstallProvider";
import { CartProvider } from "@/context/cart-context";

// Layout del grupo (store): navbar superior en escritorio + barra inferior y
// menu en movil + contenido + footer. El carrito es estado de cliente, por eso
// el provider envuelve todo el arbol.
export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <CartProvider>
      <MobileMenuProvider>
        <InstallProvider>
          <div className="flex min-h-dvh flex-col bg-background">
            <CatalogLiveSync />
            <Navbar />
            <main className="flex-1">{children}</main>
            <Footer />
            {/* Espacio para que la barra flotante no tape el final del footer. */}
            <div
              aria-hidden="true"
              className="h-[var(--mobile-tabbar-offset)] md:hidden"
            />
            <MobileTabBar />
            <MobileMenu />
            <CookieConsentBanner />
          </div>
        </InstallProvider>
      </MobileMenuProvider>
    </CartProvider>
  );
}
