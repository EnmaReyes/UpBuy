"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MapPin, ShoppingBag } from "lucide-react";
import { useCart } from "@/context/cart-context";
import { createOrder } from "@/services/orders";
import { ApiError } from "@/services/api/client";
import { trackInitiateCheckout } from "@/lib/meta-pixel";
import { formatPrice } from "@/lib/format";
import {
  SHIPPING_FREE_THRESHOLD,
  SHIPPING_STANDARD_COST,
  calculateShippingPreview,
} from "@/lib/shipping";
import type { Address, Profile } from "@/types/auth";
import { Field, FormMessage, inputClass } from "@/components/auth/fields";
import SlideToConfirm from "@/components/kokonutui/slide-to-confirm";
import { cn } from "@/lib/utils";

type ShippingFormState = {
  recipientName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  department: string;
  reference: string;
};

const initialShippingForm = (
  profile: Profile | null,
  address: Address | null,
): ShippingFormState => ({
  recipientName: profile
    ? [profile.name, profile.lastName].filter(Boolean).join(" ") ||
      profile.username ||
      ""
    : "",
  email: profile?.email ?? "",
  phone: profile?.phone ?? "",
  address: address?.address ?? profile?.address ?? "",
  city: address?.city ?? "",
  department: address?.department ?? "",
  reference: address?.reference ?? "",
});

const onlyDigits = (value: string) => value.replace(/\D/g, "");

// Checkout: arma el pedido y lo envía al backend, que valida precio, stock y
// el snapshot de entrega. El front nunca calcula el total final.
//
// Con sesión se precargan perfil y direcciones; sin sesión se compra como
// invitado con los datos del formulario. En ambos casos se envía el snapshot
// completo y el backend decide si el pedido queda vinculado a un usuario o a
// una credencial de invitado.
export function CheckoutClient({
  profile,
  addresses,
}: {
  profile: Profile | null;
  addresses: Address[];
}) {
  const router = useRouter();
  const { items, hydrated, subtotal, clear } = useCart();
  // Previsualización del envío; el backend recalcula y valida al crear el
  // pedido y es quien cobra el total real (subtotal + envío).
  const shipping = calculateShippingPreview(subtotal);
  const estimatedTotal = subtotal + shipping.shippingCost;

  const defaultAddress =
    addresses.find((address) => address.isDefault) ?? addresses[0] ?? null;
  const defaultId = defaultAddress?.id ?? null;

  const [addressId, setAddressId] = useState<string | null>(defaultId);
  const [useNewAddress, setUseNewAddress] = useState(
    !defaultAddress || !defaultAddress.city || !defaultAddress.department,
  );
  const [form, setForm] = useState<ShippingFormState>(() =>
    initialShippingForm(profile, defaultAddress),
  );
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"wompi" | "cod_vendelo">(
    "wompi",
  );
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Evita que un deslizamiento repetido cree dos pedidos.
  const inFlightRef = useRef(false);
  // Meta Pixel: `InitiateCheckout` una sola vez al abrir el checkout.
  const checkoutTrackedRef = useRef(false);

  const isGuest = !profile;
  const usingNewAddress = useNewAddress || addresses.length === 0;

  useEffect(() => {
    if (!hydrated || checkoutTrackedRef.current || items.length === 0) return;

    checkoutTrackedRef.current = true;
    trackInitiateCheckout(
      items.map((item) => ({
        id: item.productId,
        quantity: item.quantity,
        item_price: item.price,
        title: item.name,
      })),
    );
  }, [hydrated, items]);

  const setField =
    (field: keyof ShippingFormState) =>
    (event: ChangeEvent<HTMLInputElement>) =>
      setForm((previous) => ({
        ...previous,
        [field]: event.target.value,
      }));

  const copyAddressToForm = (address: Address) => {
    setForm((previous) => ({
      ...previous,
      address: address.address,
      city: address.city ?? "",
      department: address.department ?? "",
      reference: address.reference ?? "",
    }));
  };

  const startNewAddress = () => {
    if (!useNewAddress) {
      const current = addresses.find((item) => item.id === addressId);
      if (current) copyAddressToForm(current);
    }
    setUseNewAddress(true);
  };

  // Una dirección guardada sin ciudad o departamento no se puede usar tal cual
  // (el courier los exige): se abre el formulario editable con esos datos.
  const selectSavedAddress = (address: Address) => {
    if (!address.city || !address.department) {
      copyAddressToForm(address);
      setUseNewAddress(true);
      return;
    }
    setAddressId(address.id);
    setUseNewAddress(false);
  };

  const validateOrder = (): string | null => {
    if (!form.recipientName.trim()) {
      return "Escribe el nombre de quien recibe el pedido.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return "Escribe un correo electrónico válido.";
    }
    if (onlyDigits(form.phone).length < 7) {
      return "Escribe un teléfono válido.";
    }

    const selectedAddress = usingNewAddress
      ? null
      : addresses.find((item) => item.id === addressId) ?? null;

    if (!usingNewAddress && !selectedAddress) {
      return "Selecciona una dirección de envío.";
    }

    const addressLine = selectedAddress
      ? selectedAddress.address
      : form.address;
    const city = selectedAddress ? (selectedAddress.city ?? "") : form.city;
    const department = selectedAddress
      ? (selectedAddress.department ?? "")
      : form.department;

    if (!addressLine.trim()) return "Escribe la dirección de entrega.";
    if (!department.trim()) return "Escribe el departamento.";
    if (!city.trim()) return "Escribe la ciudad.";

    return null;
  };

  // Misma función que ejecutaba el botón "Confirmar pedido".
  // Devuelve una promesa rechazada ante cualquier fallo para que el control
  // de Kokonut UI vuelva al inicio y permita reintentar.
  const confirmOrder = async (): Promise<void> => {
    if (inFlightRef.current || completed) {
      return;
    }
    setError(null);
    if (!acceptedLegal) {
      setError(
        "Debes aceptar los Términos y Condiciones y la Política de Privacidad.",
      );
      throw new Error("Aceptación legal pendiente");
    }

    if (items.length === 0) {
      setError("Tu carrito está vacío.");
      throw new Error("Carrito vacío");
    }

    const validationError = validateOrder();
    if (validationError) {
      setError(validationError);
      throw new Error(validationError);
    }

    const selectedAddress = usingNewAddress
      ? null
      : addresses.find((item) => item.id === addressId) ?? null;

    const shippingSnapshot = {
      recipientName: form.recipientName.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim(),
      address: (selectedAddress ? selectedAddress.address : form.address).trim(),
      city: (selectedAddress ? (selectedAddress.city ?? "") : form.city).trim(),
      department: (
        selectedAddress ? (selectedAddress.department ?? "") : form.department
      ).trim(),
      reference: selectedAddress
        ? selectedAddress.reference
        : form.reference.trim() || null,
    };

    inFlightRef.current = true;
    setPending(true);
    try {
      const order = await createOrder({
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          size: item.size,
          color: item.color,
        })),
        shipping: shippingSnapshot,
        notes: notes.trim() || undefined,
        paymentMethodCode: paymentMethod,
      });

      clear();
      setCompleted(true);
      router.replace(
        `/pedido/${order.id}?metodo=${encodeURIComponent(paymentMethod)}`,
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "No se pudo crear el pedido. Inténtalo de nuevo.",
      );
      throw caught;
    } finally {
      inFlightRef.current = false;
      setPending(false);
    }
  };

  if (!hydrated) {
    return (
      <div
        aria-hidden="true"
        className="mt-10 h-40 animate-pulse rounded-xl border border-border bg-card"
      />
    );
  }

  if (items.length === 0) {
    return (
      <div className="mt-12 flex flex-col items-center gap-4 rounded-xl border border-border bg-card px-6 py-16 text-center">
        <ShoppingBag className="h-10 w-10 text-coffee-deep" aria-hidden="true" />
        <h2 className="font-heading text-xl font-semibold text-carbon">
          No hay nada que comprar
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Tu carrito está vacío. Añade una pieza antes de finalizar la compra.
        </p>
        <Link
          href="/productos"
          className="mt-2 inline-flex h-11 items-center justify-center rounded-full bg-carbon px-6 text-sm font-semibold text-cream transition-colors hover:bg-terracotta-deep"
        >
          Ver la colección
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => event.preventDefault()}
      className="mt-8 grid gap-8 lg:grid-cols-12 lg:gap-12"
    >
      <div className="flex flex-col gap-6 lg:col-span-7">
        {isGuest ? (
          <section
            aria-label="Compra como invitado"
            className="rounded-xl border border-coffee/25 bg-coffee/5 p-5"
          >
            <p className="font-heading text-base font-semibold text-carbon">
              Estás comprando como invitado
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              No necesitas crear una cuenta. Solo completa tus datos de entrega
              para finalizar la compra.
            </p>
            <p className="mt-3 text-sm text-muted-foreground">
              ¿Ya tienes cuenta?{" "}
              <Link
                href="/login?next=/checkout"
                className="font-semibold text-carbon underline underline-offset-4 transition-colors hover:text-terracotta-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
              >
                Inicia sesión
              </Link>{" "}
              para usar tus datos guardados.
            </p>
          </section>
        ) : null}

        <section
          aria-labelledby="checkout-contact"
          className="rounded-xl border border-border bg-card p-6"
        >
          <h2
            id="checkout-contact"
            className="font-heading text-lg font-semibold text-carbon"
          >
            Datos de contacto
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Los usaremos para confirmar el pedido y coordinar la entrega.
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field
              id="checkout-recipient"
              label="Nombre completo"
              className="sm:col-span-2"
            >
              <input
                id="checkout-recipient"
                name="recipientName"
                type="text"
                required
                autoComplete="name"
                value={form.recipientName}
                onChange={setField("recipientName")}
                disabled={pending || completed}
                className={inputClass}
                placeholder="Nombre de quien recibe"
              />
            </Field>

            <Field id="checkout-email" label="Correo electrónico">
              <input
                id="checkout-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={form.email}
                onChange={setField("email")}
                disabled={pending || completed}
                className={inputClass}
                placeholder="tu@correo.com"
              />
            </Field>

            <Field id="checkout-phone" label="Teléfono">
              <input
                id="checkout-phone"
                name="phone"
                type="tel"
                required
                autoComplete="tel"
                inputMode="tel"
                value={form.phone}
                onChange={setField("phone")}
                disabled={pending || completed}
                className={inputClass}
                placeholder="300 000 0000"
              />
            </Field>
          </div>
        </section>

        <section
          aria-labelledby="checkout-address"
          className="rounded-xl border border-border bg-card p-6"
        >
          <h2
            id="checkout-address"
            className="font-heading text-lg font-semibold text-carbon"
          >
            Dirección de envío
          </h2>

          {addresses.length > 0 ? (
            <div className="mt-4 grid gap-2">
              {addresses.map((address) => (
                <label
                  key={address.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
                    !usingNewAddress && addressId === address.id
                      ? "border-carbon bg-muted/40"
                      : "border-border hover:border-coffee/40",
                  )}
                >
                  <input
                    type="radio"
                    name="addressId"
                    value={address.id}
                    checked={!usingNewAddress && addressId === address.id}
                    onChange={() => selectSavedAddress(address)}
                    disabled={pending || completed}
                    className="mt-1 h-4 w-4 accent-[#0B0B0B]"
                  />
                  <span className="flex gap-2">
                    <MapPin
                      className="mt-0.5 h-4 w-4 shrink-0 text-terracotta-deep"
                      aria-hidden="true"
                    />
                    <span>
                      <span className="block text-sm font-medium text-carbon">
                        {address.address}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {[address.city, address.department]
                          .filter(Boolean)
                          .join(", ") || "Sin ciudad"}
                        {address.reference ? ` · ${address.reference}` : ""}
                      </span>
                    </span>
                  </span>
                </label>
              ))}

              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
                  usingNewAddress
                    ? "border-carbon bg-muted/40"
                    : "border-border hover:border-coffee/40",
                )}
              >
                <input
                  type="radio"
                  name="addressId"
                  value="nueva"
                  checked={usingNewAddress}
                  onChange={startNewAddress}
                  disabled={pending || completed}
                  className="mt-1 h-4 w-4 accent-[#0B0B0B]"
                />
                <span>
                  <span className="block text-sm font-medium text-carbon">
                    Usar otra dirección
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Ingresa una dirección diferente solo para este pedido.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          {usingNewAddress ? (
            <div
              className={cn(
                "grid gap-4 sm:grid-cols-2",
                addresses.length > 0 && "mt-4 border-t border-border pt-4",
              )}
            >
              <Field
                id="checkout-address-line"
                label="Dirección"
                className="sm:col-span-2"
              >
                <input
                  id="checkout-address-line"
                  name="address"
                  type="text"
                  required
                  autoComplete="address-line1"
                  value={form.address}
                  onChange={setField("address")}
                  disabled={pending || completed}
                  className={inputClass}
                  placeholder="Calle, carrera, número y complemento"
                />
              </Field>

              <Field id="checkout-department" label="Departamento">
                <input
                  id="checkout-department"
                  name="department"
                  type="text"
                  required
                  autoComplete="address-level1"
                  value={form.department}
                  onChange={setField("department")}
                  disabled={pending || completed}
                  className={inputClass}
                  placeholder="Cundinamarca"
                />
              </Field>

              <Field id="checkout-city" label="Ciudad">
                <input
                  id="checkout-city"
                  name="city"
                  type="text"
                  required
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={setField("city")}
                  disabled={pending || completed}
                  className={inputClass}
                  placeholder="Bogotá"
                />
              </Field>

              <Field
                id="checkout-reference"
                label="Referencia (opcional)"
                className="sm:col-span-2"
              >
                <input
                  id="checkout-reference"
                  name="reference"
                  type="text"
                  value={form.reference}
                  onChange={setField("reference")}
                  disabled={pending || completed}
                  className={inputClass}
                  placeholder="Torre, apartamento, punto de referencia"
                />
              </Field>
            </div>
          ) : null}

          {!isGuest ? (
            <Link
              href="/cuenta/direcciones"
              className="mt-4 inline-flex text-xs font-semibold text-carbon underline underline-offset-4 hover:text-terracotta-deep"
            >
              Gestionar direcciones
            </Link>
          ) : null}
        </section>

        <section
          aria-labelledby="checkout-notes"
          className="rounded-xl border border-border bg-card p-6"
        >
          <h2
            id="checkout-notes"
            className="font-heading text-lg font-semibold text-carbon"
          >
            Notas del pedido
          </h2>
          <Field
            id="checkout-notes-input"
            label="Instrucciones (opcional)"
            className="mt-4"
          >
            <textarea
              id="checkout-notes-input"
              name="notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="w-full rounded-lg border border-border bg-card px-4 py-3 text-sm text-carbon placeholder:text-muted-foreground focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              placeholder="Indicaciones para la entrega"
            />
          </Field>
        </section>

        <section
          aria-labelledby="checkout-payment"
          className="rounded-xl border border-border bg-card p-6"
        >
          <h2
            id="checkout-payment"
            className="font-heading text-lg font-semibold text-carbon"
          >
            Método de pago
          </h2>

          <div className="mt-4 grid gap-2">
            <PaymentOption
              value="wompi"
              checked={paymentMethod === "wompi"}
              onChange={() => setPaymentMethod("wompi")}
              disabled={pending || completed}
              title="Pago en línea"
              description="Tarjeta, PSE o Nequi con Wompi. Se confirma al instante."
            />
            <PaymentOption
              value="cod_vendelo"
              checked={paymentMethod === "cod_vendelo"}
              onChange={() => setPaymentMethod("cod_vendelo")}
              disabled={pending || completed}
              title="Contra entrega"
              description="Pagas en efectivo cuando recibes el pedido."
            />
          </div>

          <div className="mt-5 grid gap-3">
            {error ? <FormMessage kind="error">{error}</FormMessage> : null}

            <div className="flex items-start gap-3">
              <input
                id="checkout-legal"
                type="checkbox"
                checked={acceptedLegal}
                onChange={(event) => setAcceptedLegal(event.target.checked)}
                disabled={pending || completed}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#0B0B0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
              />
              <label
                htmlFor="checkout-legal"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                He leído y acepto los{" "}
                <Link
                  href="/terminos-y-condiciones"
                  className="font-semibold text-carbon underline underline-offset-4 transition-colors hover:text-terracotta-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
                >
                  Términos y Condiciones
                </Link>{" "}
                y la{" "}
                <Link
                  href="/politica-de-privacidad"
                  className="font-semibold text-carbon underline underline-offset-4 transition-colors hover:text-terracotta-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-terracotta"
                >
                  Política de Privacidad
                </Link>
                .
              </label>
            </div>

            <SlideToConfirm
              key={`${paymentMethod}-${usingNewAddress ? "nueva" : addressId ?? "sin-direccion"}`}
              label="Desliza para continuar"
              confirmingLabel="Creando pedido"
              doneLabel="Pedido creado"
              onConfirm={confirmOrder}
              disabled={
                pending ||
                completed ||
                !acceptedLegal ||
                items.length === 0
              }
              resetAfter={null}
              className="max-w-none"
            />

            <p className="text-xs leading-relaxed text-muted-foreground">
              Al confirmar se crea el pedido. El pago se completa en el
              siguiente paso.
            </p>
          </div>
        </section>
      </div>

      <aside className="lg:col-span-5">
        <div className="rounded-xl border border-border bg-card p-6 lg:sticky lg:top-24">
          <h2 className="font-heading text-lg font-semibold text-carbon">
            Tu pedido
          </h2>

          <ul className="mt-4 grid gap-3">
            {items.map((item) => (
              <li
                key={`${item.productId}-${item.size ?? ""}-${item.color ?? ""}`}
                className="flex min-w-0 items-start justify-between gap-3 text-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-carbon">
                    {item.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {[
                      item.size ? `Talla ${item.size}` : null,
                      item.color ? `Color ${item.color}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {item.size || item.color ? " · " : ""}
                    {item.quantity} × {formatPrice(item.price)}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-carbon [font-variant-numeric:tabular-nums]">
                  {formatPrice(item.price * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <dl className="mt-5 grid gap-2 border-t border-border pt-4 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="font-semibold text-carbon [font-variant-numeric:tabular-nums]">
                {formatPrice(subtotal)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Envío</dt>
              <dd
                className={
                  shipping.shippingFree
                    ? "font-semibold text-terracotta-deep"
                    : "font-semibold text-carbon [font-variant-numeric:tabular-nums]"
                }
              >
                {shipping.shippingFree
                  ? "Gratis"
                  : formatPrice(shipping.shippingCost)}
              </dd>
            </div>
          </dl>

          <p
            className={`mt-3 text-xs leading-relaxed ${
              shipping.shippingFree
                ? "text-terracotta-deep"
                : "text-muted-foreground"
            }`}
          >
            {shipping.shippingFree
              ? "¡Tienes envío gratis!"
              : `Te faltan ${formatPrice(shipping.remaining)} para envío gratis.`}
          </p>

          <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
            <span className="font-heading text-base font-semibold text-carbon">
              Total estimado
            </span>
            <span className="font-heading text-lg font-bold text-carbon [font-variant-numeric:tabular-nums]">
              {formatPrice(estimatedTotal)}
            </span>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Envío nacional plano: {formatPrice(SHIPPING_STANDARD_COST)}; gratis
            desde {formatPrice(SHIPPING_FREE_THRESHOLD)}. El total definitivo
            lo confirma el servidor al crear el pedido.
          </p>
        </div>
      </aside>
    </form>
  );
}

function PaymentOption({
  value,
  checked,
  onChange,
  disabled,
  title,
  description,
}: {
  value: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  title: string;
  description: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
        checked
          ? "border-carbon bg-muted/40"
          : "border-border hover:border-coffee/40",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <input
        type="radio"
        name="paymentMethod"
        value={value}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className="mt-1 h-4 w-4 accent-[#0B0B0B]"
      />
      <span>
        <span className="block text-sm font-medium text-carbon">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </label>
  );
}
