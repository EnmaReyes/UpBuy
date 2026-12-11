"use strict";

// Servicio del boletin (newsletter) con doble opt-in.
//
// Flujo:
//   1. POST /api/newsletter valida correo + consentimiento y crea la fila en
//      `pending` (nunca activa directamente).
//   2. Se envia un correo con un token firmado (7 dias) a /confirm. Solo al
//      abrirlo la fila pasa a `active`.
//   3. Cualquier correo incluye un enlace de baja sin expiracion. La baja es
//      idempotente y manda sobre cualquier estado anterior.
//
// El correo transaccional usa GOOGLE_MAIL_REFRESH_TOKEN, igual que el
// formulario de contacto: no depende del OAuth de campanas ni de
// GMAIL_TOKEN_ENCRYPTION_KEY. Si el envio falla, la fila queda `pending` y se
// responde error: nunca se simula una suscripcion.

const {
  NewsletterSubscriber,
  Usuarios,
  sequelize,
} = require("../DataBase/models/index.js");
const { Op } = require("sequelize");
const gmail = require("./gmail.js");
const { BACKEND_URL } = require("../config.js");
const { normalizeEmail, isValidEmail } = require("../Utils/email.js");
const {
  signPurposeToken,
  verifyPurposeToken,
} = require("../Utils/signedToken.js");
const { escapeHtml, buildHtmlDocument } = require("./campaigns/render.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("newsletter");

const CONFIRM_PURPOSE = "newsletter_confirm";
const UNSUB_PURPOSE = "newsletter_unsub";
const CONFIRM_TOKEN_TTL = "7d";
// Una solicitud pendiente no se reenvia antes de este margen: evita que el
// formulario publico se use para inundar el correo de una persona.
const RESEND_WINDOW_MS = 10 * 60 * 1000;
const SOURCE_MAX = 40;

class NewsletterError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const subscriberIdOf = (value) =>
  typeof value === "string" ? value : value?.id;

// Usuario con el mismo correo (sin distinguir mayusculas). Permite mantener
// sincronizado el consentimiento de email entre la cuenta y el boletin.
const findUserByEmail = (email) =>
  Usuarios.findOne({
    where: sequelize.where(
      sequelize.fn("lower", sequelize.col("email")),
      String(email || "").toLowerCase(),
    ),
    attributes: [
      "id",
      "email",
      "role",
      "disabled",
      "marketingOptIn",
      "unsubscribedAt",
    ],
  });

const confirmationTokenFor = (subscriber) => {
  const subscriberId = subscriberIdOf(subscriber);
  return signPurposeToken(
    { purpose: CONFIRM_PURPOSE, subscriberId },
    { subject: subscriberId, expiresIn: CONFIRM_TOKEN_TTL },
  );
};

const unsubscribeTokenFor = (subscriber) => {
  const subscriberId = subscriberIdOf(subscriber);
  return signPurposeToken(
    { purpose: UNSUB_PURPOSE, subscriberId },
    { subject: subscriberId },
  );
};

const verifyConfirmationToken = (token) => {
  const payload = verifyPurposeToken(token, CONFIRM_PURPOSE);
  return payload?.subscriberId
    ? { subscriberId: payload.subscriberId }
    : null;
};

const verifyUnsubscribeToken = (token) => {
  const payload = verifyPurposeToken(token, UNSUB_PURPOSE);
  return payload?.subscriberId
    ? { subscriberId: payload.subscriberId }
    : null;
};

// URL publica de la API para los enlaces del correo. En produccion debe venir
// de BACKEND_URL (la misma que usa el OAuth de Gmail); en local se usa el
// puerto por defecto del backend.
const apiBaseUrl = () => {
  const base = String(BACKEND_URL || "").replace(/\/+$/, "");
  if (base) return base;
  if (process.env.NODE_ENV !== "production") return "http://localhost:3000";

  throw new NewsletterError(
    503,
    "NEWSLETTER_URL_NOT_CONFIGURED",
    "La URL pública de la API no está configurada. Inténtalo más tarde.",
  );
};

// URL de baja para los correos de campana enviados a suscriptores del
// boletin. No depende de la cuenta: el token firmado es la credencial.
const buildNewsletterUnsubscribeUrl = (subscriberId) =>
  `${apiBaseUrl()}/api/newsletter/unsubscribe?token=${encodeURIComponent(
    unsubscribeTokenFor(subscriberId),
  )}`;

const buildConfirmationEmail = ({ confirmUrl, unsubscribeUrl }) => {
  const text = [
    "Hola,",
    "",
    "Gracias por querer recibir las novedades de UPBUY.",
    "Confirma tu suscripción con este enlace (válido 7 días):",
    confirmUrl,
    "",
    "Si no fuiste tú, ignora este correo y no activaremos nada.",
    `También puedes cancelar la solicitud en cualquier momento: ${unsubscribeUrl}`,
    "",
    "Equipo UPBUY",
  ].join("\n");

  const html = buildHtmlDocument({
    textHtml: [
      "<p>Hola,</p>",
      "<p>Gracias por querer recibir las novedades de UPBUY.</p>",
      `<p style="margin:24px 0"><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#D35400;color:#F5E9D7;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Confirmar suscripción</a></p>`,
      "<p>El enlace vale 7 días. Si no fuiste tú, ignora este correo y no activaremos nada.</p>",
      `<p style="font-size:12px;color:#8B6F56">También puedes <a href="${escapeHtml(unsubscribeUrl)}" style="color:#D35400">cancelar la solicitud</a>.</p>`,
    ].join(""),
  });

  return { text, html };
};

const validarAlta = (body) => {
  const email = normalizeEmail(body?.email);

  if (!isValidEmail(email)) {
    throw new NewsletterError(
      422,
      "NEWSLETTER_EMAIL_INVALID",
      "El correo electrónico no es válido.",
    );
  }

  // El consentimiento se exige en el servidor: no basta con una casilla
  // marcada en el navegador.
  if (body?.marketingConsent !== true) {
    throw new NewsletterError(
      422,
      "NEWSLETTER_CONSENT_REQUIRED",
      "Debes aceptar recibir novedades de UPBUY para suscribirte.",
    );
  }

  const source =
    (typeof body?.source === "string" ? body.source : "home")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, SOURCE_MAX) || "home";

  return { email, source };
};

const subscribeToNewsletter = async ({ body, ip, userAgent }) => {
  const { email, source } = validarAlta(body);

  if (!gmail.isTransactionalEmailConfigured()) {
    throw new NewsletterError(
      503,
      "NEWSLETTER_EMAIL_NOT_CONFIGURED",
      "El envío de correo no está configurado. Inténtalo más tarde.",
    );
  }

  // Validar la URL publica antes de crear la fila: sin BACKEND_URL en
  // produccion no hay enlace de confirmacion posible.
  const baseUrl = apiBaseUrl();

  const now = new Date();
  const prueba = {
    source,
    consentAt: now,
    ip: ip ? String(ip).slice(0, 64) : null,
    userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
  };

  const [subscriber, created] = await NewsletterSubscriber.findOrCreate({
    where: { email },
    defaults: {
      email,
      status: "pending",
      ...prueba,
    },
  });

  // Ya confirmado: se responde igual que una alta nueva (no revela si el
  // correo estaba registrado) y no se reenvia nada.
  if (!created && subscriber.status === "active") {
    return { status: "active" };
  }

  // Solicitud pendiente reciente: no se reenvia para no permitir spam.
  if (
    !created &&
    subscriber.status === "pending" &&
    subscriber.confirmationSentAt &&
    now.getTime() - new Date(subscriber.confirmationSentAt).getTime() <
      RESEND_WINDOW_MS
  ) {
    return { status: "pending" };
  }

  // Alta nueva, reintento de una solicitud pendiente o reactivacion tras una
  // baja: siempre se vuelve a `pending` y se exige confirmar de nuevo.
  if (!created) {
    await subscriber.update({
      status: "pending",
      ...prueba,
      confirmedAt: null,
      unsubscribedAt: null,
    });
  }

  const confirmUrl = `${baseUrl}/api/newsletter/confirm?token=${encodeURIComponent(
    confirmationTokenFor(subscriber),
  )}`;
  const unsubscribeUrl = `${baseUrl}/api/newsletter/unsubscribe?token=${encodeURIComponent(
    unsubscribeTokenFor(subscriber),
  )}`;

  const content = buildConfirmationEmail({ confirmUrl, unsubscribeUrl });

  try {
    await gmail.sendEmail({
      to: email,
      subject: "Confirma tu suscripción al boletín de UPBUY",
      body: content.text,
      html: content.html,
      refreshToken: process.env.GOOGLE_MAIL_REFRESH_TOKEN,
    });
  } catch (error) {
    log.error("No se pudo enviar la confirmación del boletín", {
      email,
      error: error.message,
    });
    throw new NewsletterError(
      503,
      "NEWSLETTER_EMAIL_SEND_FAILED",
      "No pudimos enviar el correo de confirmación. Inténtalo de nuevo en unos minutos.",
    );
  }

  await subscriber.update({ confirmationSentAt: new Date() });

  return { status: "pending" };
};

const confirmNewsletter = async (token) => {
  const payload = verifyConfirmationToken(token);
  if (!payload) {
    throw new NewsletterError(
      400,
      "NEWSLETTER_TOKEN_INVALID",
      "El enlace de confirmación no es válido o expiró.",
    );
  }

  const subscriber = await NewsletterSubscriber.findByPk(payload.subscriberId, {
    attributes: ["id", "email", "status", "confirmedAt", "unsubscribedAt"],
  });

  if (!subscriber) {
    throw new NewsletterError(
      404,
      "NEWSLETTER_SUBSCRIBER_NOT_FOUND",
      "No encontramos esta suscripción.",
    );
  }

  // Un enlace emitido antes de la baja no puede reactivar la suscripcion.
  if (subscriber.status === "unsubscribed") {
    throw new NewsletterError(
      409,
      "NEWSLETTER_UNSUBSCRIBED",
      "Esta suscripción fue dada de baja. Vuelve a solicitarla desde la tienda.",
    );
  }

  if (subscriber.status !== "active") {
    await subscriber.update({
      status: "active",
      confirmedAt: new Date(),
      unsubscribedAt: null,
    });
  }

  // Nuevo consentimiento confirmado: si el mismo correo pertenece a una
  // cuenta que estaba de baja, se reactiva el opt-in de email para que ambos
  // registros no se contradigan.
  const user = await findUserByEmail(subscriber.email);
  if (
    user &&
    user.role === "customer" &&
    !user.disabled &&
    (user.unsubscribedAt || !user.marketingOptIn)
  ) {
    await user.update({
      unsubscribedAt: null,
      marketingOptIn: true,
      marketingOptInAt: new Date(),
    });
  }

  return { email: subscriber.email };
};

const unsubscribeFromNewsletter = async (token) => {
  const payload = verifyUnsubscribeToken(token);
  if (!payload) {
    throw new NewsletterError(
      400,
      "NEWSLETTER_TOKEN_INVALID",
      "El enlace de baja no es válido o expiró.",
    );
  }

  const subscriber = await NewsletterSubscriber.findByPk(payload.subscriberId, {
    attributes: ["id", "email", "status", "unsubscribedAt"],
  });

  if (!subscriber) {
    throw new NewsletterError(
      404,
      "NEWSLETTER_SUBSCRIBER_NOT_FOUND",
      "No encontramos esta suscripción.",
    );
  }

  // Idempotente: darse de baja dos veces no falla ni cambia la fecha.
  if (subscriber.status !== "unsubscribed") {
    await subscriber.update({
      status: "unsubscribed",
      unsubscribedAt: new Date(),
    });
  }

  // La baja de email manda para el mismo buzon: si el correo pertenece a una
  // cuenta, se apaga tambien su opt-in de difusion.
  const user = await findUserByEmail(subscriber.email);
  if (user && !user.unsubscribedAt) {
    await user.update({
      unsubscribedAt: new Date(),
      marketingOptIn: false,
    });
  }

  return { email: subscriber.email };
};

// ---------------------------------------------------------------------------
// Panel administrativo: listado, conteos y CSV
// ---------------------------------------------------------------------------

const NEWSLETTER_STATUSES = ["pending", "active", "unsubscribed"];

const normalizeSubscriberFilters = ({ status, q } = {}) => {
  const where = {};

  if (NEWSLETTER_STATUSES.includes(status)) where.status = status;

  const term = String(q || "").trim();
  if (term) where.email = { [Op.iLike]: `%${term}%` };

  return where;
};

const subscriberCounts = async () => {
  const rows = await NewsletterSubscriber.findAll({
    attributes: [
      "status",
      [sequelize.fn("COUNT", sequelize.col("id")), "count"],
    ],
    group: ["status"],
    raw: true,
  });

  const counts = { pending: 0, active: 0, unsubscribed: 0, total: 0 };
  for (const row of rows) {
    const value = Number(row.count || 0);
    if (NEWSLETTER_STATUSES.includes(row.status)) counts[row.status] = value;
    counts.total += value;
  }
  return counts;
};

const listNewsletterSubscribers = async ({
  status,
  q,
  limit = 50,
  offset = 0,
} = {}) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);

  const { rows, count } = await NewsletterSubscriber.findAndCountAll({
    where: normalizeSubscriberFilters({ status, q }),
    order: [["createdAt", "DESC"]],
    limit: safeLimit,
    offset: safeOffset,
    attributes: [
      "id",
      "email",
      "status",
      "source",
      "consentAt",
      "confirmedAt",
      "unsubscribedAt",
      "createdAt",
    ],
  });

  return {
    subscribers: rows,
    total: count,
    limit: safeLimit,
    offset: safeOffset,
    counts: await subscriberCounts(),
  };
};

const csvCell = (value) => {
  const text = String(value ?? "");
  // Evita inyeccion de formulas al abrir el CSV en Excel/Sheets: un correo
  // puede empezar por =, +, - o @ (son validos en la parte local).
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const isoOrEmpty = (value) =>
  value ? new Date(value).toISOString() : "";

const newsletterSubscribersCsv = async ({ status, q } = {}) => {
  const rows = await NewsletterSubscriber.findAll({
    where: normalizeSubscriberFilters({ status, q }),
    order: [["createdAt", "DESC"]],
    attributes: [
      "email",
      "status",
      "source",
      "consentAt",
      "confirmedAt",
      "unsubscribedAt",
    ],
  });

  const header = "email,estado,origen,consentimiento,confirmado,baja";
  const body = rows
    .map((row) =>
      [
        row.email,
        row.status,
        row.source,
        isoOrEmpty(row.consentAt),
        isoOrEmpty(row.confirmedAt),
        isoOrEmpty(row.unsubscribedAt),
      ]
        .map(csvCell)
        .join(","),
    )
    .join("\n");

  return `${header}\n${body}`;
};

module.exports = {
  NewsletterError,
  CONFIRM_PURPOSE,
  UNSUB_PURPOSE,
  confirmationTokenFor,
  unsubscribeTokenFor,
  verifyConfirmationToken,
  verifyUnsubscribeToken,
  buildConfirmationEmail,
  subscribeToNewsletter,
  confirmNewsletter,
  unsubscribeFromNewsletter,
  buildNewsletterUnsubscribeUrl,
  listNewsletterSubscribers,
  newsletterSubscribersCsv,
  subscriberCounts,
};