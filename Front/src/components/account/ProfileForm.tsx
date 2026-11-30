"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react";
import { updateProfile } from "@/services/account";
import { ApiError } from "@/services/api/client";
import { safeInternalPath } from "@/lib/safe-url";
import {
  MISSING_FIELD_LABELS,
  type MissingProfileField,
  type Profile,
} from "@/types/auth";
import { Field, FormMessage, SubmitButton, inputClass } from "@/components/auth/fields";
import { UserAvatar } from "@/components/shared/UserAvatar";
import AvatarPicker from "@/components/kokonutui/avatar-picker";
import { cn } from "@/lib/utils";
import { generateAvatarDataUrl } from "@/lib/avatar-generator";

// Datos personales. El backend exige nombre, apellido, teléfono y una
// dirección principal para poder comprar; aquí se muestran los que falten y
// se recalculan con la respuesta real del servidor tras guardar.
export function ProfileForm({ profile }: { profile: Profile }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Vuelta al checkout tras completar el perfil cuando se llegó desde allí.
  const nextPath = safeInternalPath(searchParams?.get("next"));

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const [avatarSaving, setAvatarSaving] = useState(false);
  // El campo de imagen es controlado para que se sincronice con el avatar
  // recien guardado y con el perfil que llega del servidor tras un refresh.
  const [imageValue, setImageValue] = useState(profile.image ?? "");

  useEffect(() => {
    setImageValue(profile.image ?? "");
  }, [profile.image]);

  const [missing, setMissing] = useState<MissingProfileField[]>(
    profile.missing ?? [],
  );
  const [complete, setComplete] = useState(profile.profileComplete);

  // Construir el nombre para mostrar en el AvatarPicker
  const displayName = [profile.name, profile.lastName].filter(Boolean).join(" ") || profile.username || "Usuario";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    setFieldError({});

    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const lastName = String(form.get("lastName") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    const image = String(form.get("image") ?? "").trim();

    const nextErrors: Record<string, string> = {};
    if (phone && phone.replace(/\D/g, "").length < 7) {
      nextErrors.phone = "Escribe un teléfono válido.";
    }
    if (
      image &&
      !/^https?:\/\//i.test(image) &&
      !/^data:image\//i.test(image) &&
      !/^avatar:/i.test(image)
    ) {
      nextErrors.image = "La foto debe ser una URL http(s).";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldError(nextErrors);
      return;
    }

    setPending(true);
    try {
      const result = await updateProfile({ name, lastName, phone, image });
      setMissing(result.missing ?? []);
      setComplete(result.profileComplete);
      setSaved(true);
      setImageValue(result.image ?? "");

      // Si venía del checkout y ya tiene todo, vuelve a finalizar la compra.
      // Si aún falta la dirección, se queda aquí para guiarlo a completarla.
      if (result.profileComplete && nextPath) {
        router.push(nextPath);
        return;
      }

      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "No se pudo guardar el perfil.",
      );
    } finally {
      setPending(false);
    }
  };

  const handleAvatarComplete = async (value: { displayName: string; variant: number; seed: string }) => {
    setAvatarSaving(true);
    try {
      // Guardamos el seed del avatar con el prefijo "avatar:" para que el
      // frontend pueda regenerar el avatar animado con los ojos siguiendo el mouse.
      const avatarSeed = `avatar:${value.seed}`;
      const result = await updateProfile({ image: avatarSeed });
      setMissing(result.missing ?? []);
      setComplete(result.profileComplete);
      setSaved(true);
      // Reflejar el avatar en el campo de imagen sin esperar al refresh.
      setImageValue(avatarSeed);
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "No se pudo guardar el avatar.",
      );
    } finally {
      setAvatarSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <ProfileStatus complete={complete} missing={missing} nextPath={nextPath} />

      <form
        onSubmit={onSubmit}
        className="rounded-xl border border-border bg-card p-6"
        noValidate
      >
        <h2 className="font-heading text-lg font-semibold text-carbon">
          Datos personales
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Se usan para tus envíos y para contactarte sobre tus pedidos.
        </p>

        {/* Vista previa del avatar + Avatar Picker */}
        <div className="mt-6 flex flex-col sm:flex-row gap-6 items-start">
          <div className="flex flex-col items-center sm:items-start gap-3 shrink-0">
            <UserAvatar
              user={{
                ...profile,
                image: profile.image,
              }}
              size="xl"
              ariaLabel={`Avatar actual de ${displayName}`}
            />
            <p className="text-xs text-muted-foreground text-center">
              Tu avatar actual
            </p>
          </div>

          <div className="flex-1 min-w-0">
            <AvatarPicker
              defaultValue={{
                displayName,
                variant: 0,
              }}
              title="Elige tu avatar"
              description="Generado a partir de tu nombre. Gíralo, tócalo o baraja."
              submitLabel="Guardar avatar"
              onComplete={handleAvatarComplete}
              className={cn(
                "rounded-2xl border border-border bg-card p-5",
                "dark:border-border dark:bg-card"
              )}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              El avatar se genera a partir de tu nombre. Puedes girarlo,
              tocarlo o barajar para ver más opciones.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          <Field id="profile-name" label="Nombre" error={fieldError.name}>
            <input
              id="profile-name"
              name="name"
              type="text"
              autoComplete="given-name"
              defaultValue={profile.name ?? ""}
              className={inputClass}
            />
          </Field>

          <Field id="profile-lastName" label="Apellido" error={fieldError.lastName}>
            <input
              id="profile-lastName"
              name="lastName"
              type="text"
              autoComplete="family-name"
              defaultValue={profile.lastName ?? ""}
              className={inputClass}
            />
          </Field>

          <Field
            id="profile-phone"
            label="Teléfono"
            hint="Con indicativo si es de otro país."
            error={fieldError.phone}
          >
            <input
              id="profile-phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={profile.phone ?? ""}
              className={inputClass}
              placeholder="+57 300 000 0000"
            />
          </Field>

          <Field
            id="profile-image"
            label="Foto de perfil (URL personalizada)"
            hint="Opcional. Si eliges un avatar animado arriba, se usará ese."
            error={fieldError.image}
          >
            <input
              id="profile-image"
              name="image"
              type="text"
              value={imageValue}
              onChange={(event) => setImageValue(event.target.value)}
              className={inputClass}
              placeholder="https://…"
            />
          </Field>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          {error ? <FormMessage kind="error">{error}</FormMessage> : null}
          {saved && !error ? (
            <FormMessage kind="success">Perfil guardado.</FormMessage>
          ) : null}

          <div className="flex items-center gap-3">
            <SubmitButton pending={pending} className="w-full sm:w-auto">
              Guardar cambios
            </SubmitButton>
            {avatarSaving && (
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Guardando avatar…
              </span>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

function ProfileStatus({
  complete,
  missing,
  nextPath,
}: {
  complete: boolean;
  missing: MissingProfileField[];
  nextPath: string | null;
}) {
  if (complete) {
    return (
      <p className="flex items-start gap-2 rounded-lg border border-coffee/25 bg-coffee/5 p-4 text-sm text-coffee-deep">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Tu perfil está completo. Ya puedes finalizar compras.
      </p>
    );
  }

  const addressesHref = nextPath
    ? `/cuenta/direcciones?next=${encodeURIComponent(nextPath)}`
    : "/cuenta/direcciones";

  return (
    <div className="rounded-lg border border-terracotta/30 bg-terracotta/5 p-4">
      <p className="flex items-start gap-2 text-sm font-semibold text-terracotta-deep">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Completa tu perfil para poder comprar
      </p>
      <p className="mt-2 text-sm text-coffee-deep">
        Falta: {missing.map((field) => MISSING_FIELD_LABELS[field]).join(", ")}.
      </p>
      {missing.includes("address") ? (
        <p className="mt-1 text-xs text-muted-foreground">
          La dirección se añade en{" "}
          <Link
            href={addressesHref}
            className="font-semibold text-carbon underline underline-offset-4 hover:text-terracotta-deep"
          >
            Mis direcciones
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
