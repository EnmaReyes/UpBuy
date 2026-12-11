"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertCircle, Check } from "lucide-react";
import { subscribeNewsletter } from "@/services/newsletter";

type FormStatus = "idle" | "pending" | "success" | "error";

// Newsletter de la portada: alta con doble opt-in.
//
// El formulario no activa la suscripción: el backend guarda la solicitud en
// estado pendiente y envía un enlace de confirmación. Hasta que la persona lo
// abre, no recibe ningún correo promocional. La baja está en cada correo.
export function Newsletter() {
  const [status, setStatus] = useState<FormStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const form = event.currentTarget;
    const formData = new FormData(form);

    setStatus("pending");
    setMessage(null);

    try {
      const response = await subscribeNewsletter({
        email: String(formData.get("email") || ""),
        marketingConsent: formData.get("marketingConsent") === "on",
        source: "home",
      });

      setStatus("success");
      setMessage(response.message);
      form.reset();
    } catch (error) {
      setStatus("error");
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : "No se pudo procesar la suscripción. Inténtalo de nuevo más tarde.",
      );
    }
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
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    placeholder="tu@correo.com"
                    className="h-12 w-full rounded-lg border border-carbon/20 bg-card px-4 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={status === "pending"}
                  className="h-12 rounded-full bg-terracotta-deep px-7 text-sm font-semibold text-cream transition-colors hover:bg-[#8F3900] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {status === "pending" ? "Enviando…" : "Suscribirme"}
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

            {status === "success" && message ? (
              <p
                role="status"
                className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-coffee-deep"
              >
                <Check
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta-deep"
                  aria-hidden="true"
                />
                {message}
              </p>
            ) : null}

            {status === "error" && message ? (
              <p
                role="alert"
                className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-red-deep"
              >
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-deep"
                  aria-hidden="true"
                />
                {message}
              </p>
            ) : null}

            {status === "idle" || status === "pending" ? (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Doble confirmación: no recibirás novedades hasta que confirmes el enlace que te
                enviamos. Puedes darte de baja cuando quieras.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}