"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Download, RotateCcw, Search } from "lucide-react";
import EmptyState from "@/components/kokonutui/empty-state";
import InlineAlert from "@/components/kokonutui/inline-alert";
import Loader from "@/components/kokonutui/loader";
import { ApiError } from "@/services/api/client";
import {
  downloadNewsletterCsv,
  listNewsletterSubscribers,
} from "@/services/admin/newsletter";
import {
  NEWSLETTER_STATUS_LABELS,
  type NewsletterSubscriberStatus,
  type NewsletterSubscribersResponse,
} from "@/types/admin";

// Suscriptores del boletín (fase 2 de difusión): consulta, filtros y CSV.
// No se edita el consentimiento desde aquí: la baja la controla la persona
// desde el enlace de su correo.

type StatusFilter = NewsletterSubscriberStatus | "todos";

const STATUS_OPTIONS: StatusFilter[] = [
  "todos",
  "active",
  "pending",
  "unsubscribed",
];

const PAGE_SIZE = 50;

const thClass = "px-3 py-2 font-semibold";

const inputClass =
  "h-11 rounded-lg border border-border bg-card px-3 text-sm text-carbon placeholder:text-coffee focus-visible:border-terracotta focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

const formatDate = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

const statusLabel = (status: NewsletterSubscriberStatus) =>
  NEWSLETTER_STATUS_LABELS[status] ?? status;

export function NewsletterSubscribersView() {
  const [status, setStatus] = useState<StatusFilter>("todos");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<NewsletterSubscribersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);

    listNewsletterSubscribers({
      status,
      q: appliedSearch,
      limit: PAGE_SIZE,
      offset,
    })
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((err) => {
        if (alive) {
          setError(
            err instanceof ApiError
              ? err.message
              : "No se pudieron cargar los suscriptores.",
          );
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [appliedSearch, offset, reloadKey, status]);

  const applySearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOffset(0);
    setAppliedSearch(search.trim());
  };

  const changeStatus = (value: StatusFilter) => {
    setStatus(value);
    setOffset(0);
  };

  const retry = useCallback(() => setReloadKey((key) => key + 1), []);

  const exportCsv = useCallback(async () => {
    setExporting(true);
    setError(null);
    try {
      const blob = await downloadNewsletterCsv({
        status,
        q: appliedSearch,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "suscriptores-boletin.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "No se pudo exportar la lista de suscriptores.",
      );
    } finally {
      setExporting(false);
    }
  }, [appliedSearch, status]);

  const counts = data?.counts;
  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + PAGE_SIZE, total);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        {STATUS_OPTIONS.map((option) => {
          const label =
            option === "todos"
              ? `Todos${counts ? ` (${counts.total})` : ""}`
              : `${statusLabel(option)}${counts ? ` (${counts[option]})` : ""}`;

          return (
            <button
              aria-pressed={status === option}
              className={
                status === option
                  ? "inline-flex min-h-11 items-center rounded-full bg-carbon px-4 text-sm font-semibold text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  : "inline-flex min-h-11 items-center rounded-full bg-muted px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              }
              key={option}
              onClick={() => changeStatus(option)}
              type="button"
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <form className="flex flex-col gap-1.5" onSubmit={applySearch}>
          <label className="text-[11px] font-semibold tracking-[0.12em] text-coffee-deep uppercase" htmlFor="boletin-buscar">
            Buscar por correo
          </label>
          <div className="flex gap-2">
            <input
              className={`${inputClass} w-full sm:w-72`}
              id="boletin-buscar"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="persona@correo.com"
              type="search"
              value={search}
            />
            <button
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              type="submit"
            >
              <Search aria-hidden="true" className="size-4" />
              Buscar
            </button>
          </div>
        </form>

        <button
          className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
          disabled={exporting || total === 0}
          onClick={exportCsv}
          type="button"
        >
          <Download aria-hidden="true" className="size-4" />
          {exporting ? "Exportando…" : "Exportar CSV"}
        </button>
      </div>

      {error ? (
        <InlineAlert
          action={{ label: "Reintentar", onClick: retry }}
          message={error}
          title="No pudimos cargar los suscriptores"
          tone="danger"
        />
      ) : null}

      {loading && !data ? (
        <Loader
          className="py-16 text-carbon"
          subtitle="Suscriptores del boletín"
          title="Cargando suscriptores"
        />
      ) : null}

      {!loading && data && data.subscribers.length === 0 ? (
        <EmptyState
          description="Cuando alguien confirme su suscripción desde la portada aparecerá aquí."
          title="Sin suscriptores para este filtro"
        />
      ) : null}

      {data && data.subscribers.length > 0 ? (
        <>
          <p aria-live="polite" className="text-sm text-coffee-deep tabular-nums">
            Mostrando {from}–{to} de {total} suscriptor
            {total === 1 ? "" : "es"}.
          </p>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm text-carbon">
              <caption className="sr-only">
                Suscriptores del boletín con su estado y fechas de consentimiento
              </caption>
              <thead className="border-b border-border bg-muted text-[11px] tracking-[0.12em] text-coffee-deep uppercase">
                <tr>
                  <th className={thClass} scope="col">Correo</th>
                  <th className={thClass} scope="col">Estado</th>
                  <th className={thClass} scope="col">Origen</th>
                  <th className={thClass} scope="col">Consentimiento</th>
                  <th className={thClass} scope="col">Confirmado</th>
                  <th className={thClass} scope="col">Baja</th>
                </tr>
              </thead>
              <tbody>
                {data.subscribers.map((subscriber) => (
                  <tr
                    className="border-b border-border/60 last:border-0"
                    key={subscriber.id}
                  >
                    <td className="px-3 py-3 font-medium">{subscriber.email}</td>
                    <td className="px-3 py-3">
                      <span className="rounded-full bg-muted px-2.5 py-1 text-[12px] font-semibold text-coffee-deep">
                        {statusLabel(subscriber.status)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-coffee-deep">
                      {subscriber.source}
                    </td>
                    <td className="px-3 py-3 text-[13px] text-coffee-deep">
                      {formatDate(subscriber.consentAt)}
                    </td>
                    <td className="px-3 py-3 text-[13px] text-coffee-deep">
                      {formatDate(subscriber.confirmedAt)}
                    </td>
                    <td className="px-3 py-3 text-[13px] text-coffee-deep">
                      {formatDate(subscriber.unsubscribedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              className="inline-flex h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
              disabled={offset === 0}
              onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
              type="button"
            >
              Anterior
            </button>
            <button
              className="inline-flex h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((current) => current + PAGE_SIZE)}
              type="button"
            >
              Siguiente
            </button>
            <button
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold text-coffee-deep transition-colors hover:text-carbon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={retry}
              type="button"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Actualizar
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}