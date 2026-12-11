"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Check } from "lucide-react";

// Newsletter: el formulario queda preparado, pero NO simula una suscripción.
// Mientras el backend no exponga un endpoint de suscripción, el envío muestra
// un aviso explícito de integración pendiente (ver docs/BACKEND_INTEGRATION.md).
export function Newsletter() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "pending">("idle");

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus("pending");
  };

  return (
    <section className="section-y bg-background text-carbon">
      <div className="container-page">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <h2 className="font-heading text-[clamp(1.5rem,3vw,2.5rem)] leading-tight font-bold tracking-tight text-carbon">
              Un paso adelante
            </h2>
            <p className="mt-3 max-w-lg text-base text-muted-foreground">
              Drops, nuevas colecciones y beneficios. Un correo al mes, sin ruido.
            </p>
          </div>

          <div className="lg:col-span-6">
            <form onSubmit={onSubmit} className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="flex-1">
                  <label htmlFor="newsletter-email" className="sr-only">
                    Correo electrónico
                  </label>
                  <input
                    id="newsletter-email"
                    type="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="tu@correo.com"
                    className="h-12 w-full rounded-lg border border-carbon/20 bg-card px-4 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={status === "pending"}
                  className="h-12 rounded-full bg-terracotta-deep px-7 text-sm font-semibold text-cream transition-colors hover:bg-[#8F3900] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  Suscribirme
                </button>
              </div>

              <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                <input
                  type="checkbox"
                  name="marketingConsent"
                  required
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#D35400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
                />
                <span>
                  Acepto recibir novedades de UPBUY y he leído la{" "}
                  <Link
                    href="/politica-de-privacidad"
                    className="font-semibold text-carbon underline decoration-terracotta-deep/60 underline-offset-4 transition-colors hover:text-terracotta-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
                  >
                    Política de Privacidad
                  </Link>
                  .
                </span>
              </label>
            </form>

            {status === "pending" ? (
              <p
                role="status"
                className="mt-3 flex items-start gap-2 text-xs text-coffee-deep"
              >
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta-deep" aria-hidden="true" />
                La suscripción todavía no está disponible: falta el endpoint de newsletter en el
                backend. Tu correo no fue almacenado.
              </p>
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                Integración pendiente: el backend aún no expone un endpoint de suscripción.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
