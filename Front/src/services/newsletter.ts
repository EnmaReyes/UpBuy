import { apiSend } from "@/services/api/client";

export type NewsletterPayload = {
  email: string;
  marketingConsent: boolean;
  source?: string;
};

export type NewsletterResponse = {
  message: string;
};

/**
 * Solicita la suscripción al boletín desde la portada.
 * No requiere sesión: el backend crea la solicitud en estado pendiente y envía
 * un correo de confirmación (doble opt-in). La dirección no queda activa hasta
 * que la persona abre ese enlace.
 */
export async function subscribeNewsletter(
  payload: NewsletterPayload,
): Promise<NewsletterResponse> {
  return apiSend<NewsletterResponse>("/api/newsletter", {
    method: "POST",
    body: payload,
  });
}