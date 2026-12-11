import { apiDownload, apiGet, type Query } from "@/services/api/client";
import type {
  NewsletterSubscriberStatus,
  NewsletterSubscribersResponse,
} from "@/types/admin";

// Lecturas del panel de suscriptores del boletín. El backend revalida sesión
// y permiso `campaigns.read` en cada petición.

export type NewsletterFilters = {
  status?: NewsletterSubscriberStatus | "todos";
  q?: string;
  limit?: number;
  offset?: number;
};

const toQuery = (filters: NewsletterFilters): Query => ({
  status:
    filters.status && filters.status !== "todos" ? filters.status : undefined,
  q: filters.q?.trim() || undefined,
  limit: filters.limit,
  offset: filters.offset,
});

export async function listNewsletterSubscribers(
  filters: NewsletterFilters = {},
): Promise<NewsletterSubscribersResponse> {
  return apiGet<NewsletterSubscribersResponse>(
    "/api/admin/newsletter/subscribers",
    { query: toQuery(filters) },
  );
}

export async function downloadNewsletterCsv(
  filters: NewsletterFilters = {},
): Promise<Blob> {
  return apiDownload("/api/admin/newsletter/subscribers/export.csv", {
    query: toQuery(filters),
  });
}