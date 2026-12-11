import type { Metadata } from "next";
import Link from "next/link";
import { NewsletterSubscribersView } from "@/components/admin/campaigns/NewsletterSubscribersView";

// Suscriptores del boletín (fase 2 de difusión). La lista y el CSV se leen
// con sesión + permiso `campaigns.read`.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Suscriptores del boletín — Panel UPBUY",
  robots: { index: false, follow: false },
};

export default function AdminNewsletterSubscribersPage() {
  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-heading text-2xl font-bold tracking-tight text-carbon">
          Suscriptores del boletín
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Correos que confirmaron su suscripción desde la portada. La baja la
          controla la persona desde el enlace de su correo.{" "}
          <Link
            className="rounded font-semibold text-terracotta underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            href="/admin/difusion"
          >
            Volver a difusión
          </Link>{" "}
          ·{" "}
          <Link
            className="rounded font-semibold text-terracotta underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            href="/admin/difusion/email"
          >
            Crear campaña
          </Link>
        </p>
      </header>

      <NewsletterSubscribersView />
    </div>
  );
}