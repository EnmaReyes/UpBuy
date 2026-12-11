"use strict";

// Controlador HTTP del boletin. La logica vive en
// Services/newsletter.service.js; aqui solo se traduce a req/res.

const {
  NewsletterError,
  subscribeToNewsletter,
  confirmNewsletter,
  unsubscribeFromNewsletter,
} = require("../Services/newsletter.service.js");
const { publicPage } = require("../Utils/publicPage.js");
const { escapeHtml } = require("../Services/campaigns/render.js");
const { FRONTEND_URL } = require("../config.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("newsletter.controller");

const storeUrl = String(FRONTEND_URL || "").replace(/\/+$/, "") || "/";

const subscribe = async (req, res) => {
  try {
    await subscribeToNewsletter({
      body: req.body || {},
      ip: req.ip,
      userAgent: req.get("User-Agent") || null,
    });

    // Respuesta identica para alta nueva, pendiente o ya activa: no revela si
    // un correo estaba suscrito.
    return res.status(202).json({
      message:
        "Si el correo es válido, te enviamos un enlace para confirmar la suscripción. Revisa también la carpeta de spam.",
    });
  } catch (error) {
    if (error instanceof NewsletterError) {
      return res.status(error.status).json({
        message: error.message,
        code: error.code,
      });
    }

    log.error("Error inesperado al suscribir al boletín", {
      ip: req.ip,
      error: error.message,
    });
    return res.status(500).json({
      message:
        "No se pudo procesar la suscripción. Inténtalo de nuevo más tarde.",
    });
  }
};

const confirm = async (req, res) => {
  try {
    const { email } = await confirmNewsletter(String(req.query.token || ""));
    const safeEmail = escapeHtml(email);

    return res.status(200).send(
      publicPage(
        "Suscripción confirmada",
        `<p style="color:#0B0B0B;margin:0">Tu suscripción al boletín de UPBUY quedó confirmada para <strong>${safeEmail}</strong>.</p>` +
          `<p style="color:#6B5343;margin:12px 0 0;font-size:14px">Recibirás novedades y beneficios. Puedes darte de baja en cualquier momento desde el enlace de cada correo.</p>` +
          `<p style="margin:16px 0 0;font-size:14px"><a href="${storeUrl}" style="color:#D35400">Volver a la tienda</a></p>`,
      ),
    );
  } catch (error) {
    if (error instanceof NewsletterError) {
      return res
        .status(error.status)
        .send(
          publicPage(
            "No se pudo confirmar",
            `<p style="color:#6B5343;margin:0">${error.message}</p>`,
          ),
        );
    }

    log.error("Error inesperado al confirmar el boletín", {
      error: error.message,
    });
    return res
      .status(500)
      .send(
        publicPage(
          "No se pudo confirmar",
          `<p style="color:#6B5343;margin:0">Ocurrió un error inesperado. Intenta de nuevo más tarde.</p>`,
        ),
      );
  }
};

const unsubscribe = async (req, res) => {
  try {
    const { email } = await unsubscribeFromNewsletter(
      String(req.query.token || ""),
    );
    const safeEmail = escapeHtml(email);

    return res.status(200).send(
      publicPage(
        "Baja confirmada",
        `<p style="color:#0B0B0B;margin:0">Se desactivaron las novedades del boletín para <strong>${safeEmail}</strong>.</p>` +
          `<p style="color:#6B5343;margin:12px 0 0;font-size:14px">Los correos operativos (estado de tus pedidos) no se ven afectados.</p>` +
          `<p style="margin:16px 0 0;font-size:14px"><a href="${storeUrl}" style="color:#D35400">Volver a la tienda</a></p>`,
      ),
    );
  } catch (error) {
    if (error instanceof NewsletterError) {
      return res
        .status(error.status)
        .send(
          publicPage(
            "No se pudo procesar la baja",
            `<p style="color:#6B5343;margin:0">${error.message}</p>`,
          ),
        );
    }

    log.error("Error inesperado al dar de baja el boletín", {
      error: error.message,
    });
    return res
      .status(500)
      .send(
        publicPage(
          "No se pudo procesar la baja",
          `<p style="color:#6B5343;margin:0">Ocurrió un error inesperado. Intenta de nuevo más tarde.</p>`,
        ),
      );
  }
};

module.exports = {
  subscribe,
  confirm,
  unsubscribe,
};