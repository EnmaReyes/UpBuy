import type { Metadata } from "next";
import { CheckoutClient } from "@/components/checkout/CheckoutClient";
import {
  getProfile,
  getSession,
  listAddresses,
} from "@/services/account/queries";
import { ApiError } from "@/services/api/client";
import type { Address, Profile } from "@/types/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout — UPBUY",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  // El checkout es abierto: la sesión es opcional. Si existe y sigue vigente
  // se precargan perfil y direcciones; si no, se compra como invitado.
  const session = await getSession();

  let profile: Profile | null = null;
  let addresses: Address[] = [];

  if (session) {
    try {
      profile = await getProfile();
    } catch (error) {
      // Sesión caducada justo entre la sonda y el perfil: se sigue como
      // invitado, nunca se bloquea la compra ni se manda al login.
      if (!(error instanceof ApiError && error.isUnauthorized)) {
        throw error;
      }
    }

    if (profile) {
      try {
        addresses = await listAddresses();
      } catch (error) {
        if (!(error instanceof ApiError && error.isUnauthorized)) {
          throw error;
        }
      }
    }
  }

  return (
    <div className="bg-background">
      <section className="bg-carbon pt-[calc(1.5rem+env(safe-area-inset-top))] pb-12 text-cream md:pt-32">
        <div className="container-page">
          <p className="text-xs font-semibold tracking-[0.25em] text-terracotta uppercase">
            Último paso
          </p>
          <h1 className="mt-4 font-heading text-[clamp(2rem,4.5vw,3.5rem)] leading-tight font-bold tracking-tight">
            Finalizar compra
          </h1>
          {!profile ? (
            <p className="mt-3 max-w-xl text-sm text-cream/70">
              Compra como invitado en menos de un minuto. Si ya tienes cuenta,
              puedes iniciar sesión para usar tus datos guardados.
            </p>
          ) : null}
        </div>
      </section>

      <section className="section-y">
        <div className="container-page">
          <CheckoutClient profile={profile} addresses={addresses} />
        </div>
      </section>
    </div>
  );
}
