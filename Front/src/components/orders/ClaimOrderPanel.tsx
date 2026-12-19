"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Mail,
  MessageCircle,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useSessionProbe } from "@/hooks/use-session-probe";
import {
  attachClaimedOrders,
  getClaimableOrders,
  getClaimChannels,
  startClaim,
  verifyClaim,
  type ClaimChannel,
  type ClaimChannels,
} from "@/services/orders/claims";
import { ApiError } from "@/services/api/client";
import { formatDate, formatPrice } from "@/lib/format";
import type { ClaimableOrder } from "@/types/order";

// Panel de afiliacion de un pedido invitado.
//
// Sin sesion: invita a crear cuenta o iniciar sesion (Google, Facebook o
// registro tradicional) y vuelve al pedido con ?next=.
// Con sesion: ofrece afiliar por correo verificado de Google/Facebook o
// verificando correo/WhatsApp con OTP. En todos los casos el cliente elige y
// confirma explicitamente los pedidos a afiliar.

type Stage = "idle" | "code" | "verified" | "done";

function errorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    if (caught.code === "WHATSAPP_NOT_CONFIGURED") {
      return "La verificación por WhatsApp no está disponible. Usa tu correo.";
    }
    return caught.message || fallback;
  }
  return fallback;
}

function OrderChecklist({
  orders,
  selected,
  onToggle,
  disabled,
}: {
  orders: ClaimableOrder[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <legend className="sr-only">Pedidos por afiliar</legend>
      {orders.map((order) => {
        const checked = selected.has(order.id);
        return (
          <label
            key={order.id}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
              checked
                ? "border-carbon bg-muted/40"
                : "border-border hover:border-coffee/40"
            } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => onToggle(order.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#0B0B0B]"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-heading text-sm font-semibold text-carbon">
                {order.orderNumber}
              </span>
              <span className="block text-xs text-muted-foreground">
                {formatDate(order.createdAt)} ·{" "}
                {order.items.reduce((sum, item) => sum + item.quantity, 0)}{" "}
                artículo(s) · {formatPrice(order.total)}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

export function ClaimOrderPanel({
  orderId,
  orderNumber,
}: {
  orderId: string;
  orderNumber: string;
}) {
  const router = useRouter();
  const { user, loading: sessionLoading } = useSessionProbe();

  const [channels, setChannels] = useState<ClaimChannels | null>(null);
  const [provider, setProvider] = useState<"google" | "facebook" | null>(null);
  const [providerOrders, setProviderOrders] = useState<ClaimableOrder[]>([]);
  const [stage, setStage] = useState<Stage>("idle");
  const [channel, setChannel] = useState<ClaimChannel>("email");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [orders, setOrders] = useState<ClaimableOrder[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const nextPath = `/pedido/${orderId}`;

  useEffect(() => {
    let active = true;
    getClaimChannels()
      .then((value) => {
        if (active) setChannels(value);
      })
      .catch(() => {
        if (active) setChannels({ email: true, phone: false });
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    getClaimableOrders()
      .then((result) => {
        if (!active) return;
        setProvider(result.provider);
        setProviderOrders(result.orders || []);
      })
      .catch(() => {
        if (!active) return;
        setProvider(null);
        setProviderOrders([]);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const resetMessages = () => {
    setError(null);
    setMessage(null);
  };

  const toggleOrder = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = (list: ClaimableOrder[]) => {
    setSelected(new Set(list.map((order) => order.id)));
  };

  const handleProviderAttach = async () => {
    resetMessages();
    if (selected.size === 0) {
      setError("Selecciona al menos un pedido para afiliar.");
      return;
    }
    setPending(true);
    try {
      const result = await attachClaimedOrders({
        orderIds: [...selected],
      });
      setMessage(
        `Afiliamos ${result.attached.length} pedido(s) a tu cuenta.`,
      );
      setStage("done");
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught, "No se pudo afiliar el pedido."));
    } finally {
      setPending(false);
    }
  };

  const beginVerification = async (nextChannel: ClaimChannel) => {
    resetMessages();
    if (channels && !channels[nextChannel]) {
      setError(
        nextChannel === "phone"
          ? "La verificación por WhatsApp no está disponible. Usa tu correo."
          : "La verificación por correo no está disponible en este momento.",
      );
      return;
    }
    setPending(true);
    try {
      const result = await startClaim({ orderId, channel: nextChannel });
      setChannel(nextChannel);
      setChallengeId(result.challengeId);
      setMaskedTarget(result.maskedTarget);
      setCode("");
      setOrders([]);
      setSelected(new Set());
      setStage("code");
      setMessage(result.message);
    } catch (caught) {
      setError(errorMessage(caught, "No se pudo enviar el código."));
    } finally {
      setPending(false);
    }
  };

  const handleVerify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    resetMessages();
    if (!challengeId) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setError("Escribe el código de 6 dígitos.");
      return;
    }
    setPending(true);
    try {
      const result = await verifyClaim({
        challengeId,
        code: code.trim(),
      });
      setOrders(result.orders);
      selectAll(result.orders);
      setStage("verified");
      setMessage(
        `Contacto verificado (${result.verifiedContact}). Elige los pedidos que quieres afiliar.`,
      );
    } catch (caught) {
      setError(errorMessage(caught, "El código no es válido o expiró."));
    } finally {
      setPending(false);
    }
  };

  const handleOtpAttach = async () => {
    resetMessages();
    if (!challengeId) return;
    if (selected.size === 0) {
      setError("Selecciona al menos un pedido para afiliar.");
      return;
    }
    setPending(true);
    try {
      const result = await attachClaimedOrders({
        orderIds: [...selected],
        challengeId,
      });
      setMessage(
        `Afiliamos ${result.attached.length} pedido(s) a tu cuenta.`,
      );
      setStage("done");
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught, "No se pudo afiliar el pedido."));
    } finally {
      setPending(false);
    }
  };

  if (sessionLoading) {
    return (
      <section
        aria-label="Afiliar pedido"
        className="mt-5 rounded-lg border border-border bg-muted/20 p-4"
      >
        <div className="h-16 animate-pulse rounded bg-muted" aria-hidden="true" />
      </section>
    );
  }

  if (!user) {
    return (
      <section
        aria-labelledby="claim-invite-title"
        className="mt-5 rounded-lg border border-coffee/25 bg-coffee/5 p-4"
      >
        <h3
          id="claim-invite-title"
          className="flex items-center gap-2 font-heading text-sm font-semibold text-carbon"
        >
          <UserPlus className="h-4 w-4 text-terracotta-deep" aria-hidden="true" />
          Guarda este pedido en tu cuenta
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Crea una cuenta con Google, Facebook o registro tradicional y afilia
          el pedido <span className="font-semibold text-carbon">{orderNumber}</span>{" "}
          a tu historial. Después verificas tu correo o teléfono.
        </p>
        <div className="mt-3 grid gap-2">
          <Link
            href={`/registro?next=${encodeURIComponent(nextPath)}`}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-carbon px-4 text-sm font-semibold text-cream transition-colors hover:bg-terracotta-deep"
          >
            Crear cuenta
          </Link>
          <Link
            href={`/login?next=${encodeURIComponent(nextPath)}`}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-carbon transition-colors hover:border-carbon"
          >
            Ya tengo cuenta: iniciar sesión
          </Link>
        </div>
      </section>
    );
  }

  const providerLabel =
    provider === "google" ? "Google" : provider === "facebook" ? "Facebook" : "";

  return (
    <section
      aria-labelledby="claim-panel-title"
      className="mt-5 rounded-lg border border-coffee/25 bg-coffee/5 p-4"
    >
      <h3
        id="claim-panel-title"
        className="flex items-center gap-2 font-heading text-sm font-semibold text-carbon"
      >
        <ShieldCheck className="h-4 w-4 text-terracotta-deep" aria-hidden="true" />
        Afiliar este pedido a tu cuenta
      </h3>

      {stage === "done" ? (
        <p
          role="status"
          className="mt-3 flex items-start gap-2 rounded-lg border border-coffee/25 bg-card p-3 text-xs leading-relaxed text-coffee-deep"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message ?? "Pedido afiliado a tu cuenta."}</span>
        </p>
      ) : (
        <>
          {stage === "idle" && provider && providerOrders.length > 0 ? (
            <div className="mt-3 rounded-lg border border-border bg-card p-3">
              <p className="text-xs leading-relaxed text-coffee-deep">
                Tu correo verificado con {providerLabel} coincide con{" "}
                {providerOrders.length === 1
                  ? "este pedido"
                  : "estos pedidos"}
                . Confirma cuáles quieres afiliar.
              </p>
              <div className="mt-3">
                <OrderChecklist
                  orders={providerOrders}
                  selected={selected}
                  onToggle={toggleOrder}
                  disabled={pending}
                />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => selectAll(providerOrders)}
                  disabled={pending}
                  className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold text-carbon hover:border-carbon disabled:opacity-60"
                >
                  Seleccionar todos
                </button>
                <button
                  type="button"
                  onClick={handleProviderAttach}
                  disabled={pending || selected.size === 0}
                  className="inline-flex h-9 items-center rounded-lg bg-carbon px-4 text-xs font-semibold text-cream hover:bg-terracotta-deep disabled:opacity-60"
                >
                  {pending ? "Afiliando…" : "Afiliar seleccionados"}
                </button>
              </div>
            </div>
          ) : null}

          <div className="mt-3 border-t border-coffee/20 pt-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              O verifica el correo o el teléfono que usaste en la compra. Te
              enviaremos un código de 6 dígitos.
            </p>

            {stage === "idle" ? (
              <div className="mt-3 grid gap-2">
                <button
                  type="button"
                  onClick={() => beginVerification("email")}
                  disabled={pending || !channels?.email}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold text-carbon transition-colors hover:border-carbon disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Verificar por correo
                </button>
                <button
                  type="button"
                  onClick={() => beginVerification("phone")}
                  disabled={pending || !channels?.phone}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold text-carbon transition-colors hover:border-carbon disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  Verificar por WhatsApp
                </button>
                {channels && !channels.phone ? (
                  <p className="text-[11px] text-muted-foreground">
                    El canal de WhatsApp no está disponible; puedes verificar
                    con tu correo.
                  </p>
                ) : null}
              </div>
            ) : null}

            {stage === "code" ? (
              <form onSubmit={handleVerify} className="mt-3 grid gap-3">
                <p className="text-xs text-coffee-deep">
                  Enviamos el código a{" "}
                  <span className="font-semibold text-carbon">
                    {maskedTarget ?? "tu contacto"}
                  </span>
                  .
                </p>
                <label
                  htmlFor="claim-otp-code"
                  className="text-xs font-semibold text-carbon"
                >
                  Código de 6 dígitos
                </label>
                <input
                  id="claim-otp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  disabled={pending}
                  className="h-11 w-full max-w-[220px] rounded-lg border border-border bg-card px-4 text-center font-mono text-lg tracking-[0.4em] text-carbon focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  placeholder="000000"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={pending || code.length !== 6}
                    className="inline-flex h-10 items-center rounded-lg bg-carbon px-4 text-sm font-semibold text-cream hover:bg-terracotta-deep disabled:opacity-60"
                  >
                    {pending ? "Verificando…" : "Confirmar código"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStage("idle");
                      setChallengeId(null);
                      setCode("");
                      resetMessages();
                    }}
                    disabled={pending}
                    className="inline-flex h-10 items-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-carbon hover:border-carbon disabled:opacity-60"
                  >
                    Cambiar canal
                  </button>
                </div>
              </form>
            ) : null}

            {stage === "verified" ? (
              <div className="mt-3 grid gap-3">
                {orders.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No hay pedidos invitados sin afiliar que coincidan con este
                    contacto.
                  </p>
                ) : (
                  <>
                    <OrderChecklist
                      orders={orders}
                      selected={selected}
                      onToggle={toggleOrder}
                      disabled={pending}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => selectAll(orders)}
                        disabled={pending}
                        className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-xs font-semibold text-carbon hover:border-carbon disabled:opacity-60"
                      >
                        Seleccionar todos
                      </button>
                      <button
                        type="button"
                        onClick={handleOtpAttach}
                        disabled={pending || selected.size === 0}
                        className="inline-flex h-9 items-center rounded-lg bg-carbon px-4 text-xs font-semibold text-cream hover:bg-terracotta-deep disabled:opacity-60"
                      >
                        {pending ? "Afiliando…" : "Afiliar seleccionados"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </>
      )}

      {message && stage !== "done" ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-border bg-card p-3 text-xs leading-relaxed text-coffee-deep"
        >
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-terracotta/30 bg-terracotta/5 p-3 text-xs leading-relaxed text-terracotta-deep"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
