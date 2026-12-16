"use client";

import { useMemo, useState } from "react";
import { imageCandidates } from "@/lib/image-url";

// Imagen con respaldo.
//
// Las fotos vienen del CDN del proveedor y algunas pueden fallar (404, dominio
// caido). En vez de dejar el icono de imagen rota, se cambia al marcador que
// pase el consumidor (`fallback`) o se oculta.
//
// Ademas normaliza los enlaces de Google Drive (los de sesion devuelven HTML
// en vez de imagen) y, si la URL canonica falla, reintenta con la miniatura
// oficial de Drive antes de rendirse.
export function SafeImage({
  src,
  alt,
  className,
  fallback = null,
  eager = false,
  onLoad,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
  eager?: boolean;
  onLoad?: React.ReactEventHandler<HTMLImageElement>;
}) {
  const candidates = useMemo(() => imageCandidates(src), [src]);
  const key = src ?? "";
  const [state, setState] = useState({
    key,
    attempt: 0,
    failed: false,
  });
  // Si el mismo componente se reutiliza con otro `src`, el fallo anterior no
  // debe arrastrarse: cada direccion se intenta por separado.
  const current =
    state.key === key ? state : { key, attempt: 0, failed: false };

  const candidate = current.failed
    ? null
    : (candidates[current.attempt] ?? candidates[0] ?? null);
  if (!candidate) return <>{fallback}</>;

  const handleError = () => {
    const nextAttempt = current.attempt + 1;
    if (nextAttempt < candidates.length) {
      setState({ key, attempt: nextAttempt, failed: false });
    } else {
      setState({ key, attempt: current.attempt, failed: true });
    }
  };

  return (
    // El dominio del proveedor no está fijado, por eso no se usa next/image.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={candidate}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={onLoad}
      onError={handleError}
      className={className}
    />
  );
}
