// Ruta publica de baja de difusion (ADM-7).
//
//   GET /api/public/campaigns/unsubscribe?token=<JWT firmado>
//
// Sin sesion: el token firmado por usuario es la unica credencial. Responde
// una pagina HTML simple de confirmacion (sin datos del pedido ni del
// usuario, solo el correo al que se aplico la baja).
//
// La baja es permanente para lo promocional: marca unsubscribedAt y apaga
// marketingOptIn. El envio de campanas revalida el consentimiento por
// destinatario en cada lote, asi que una baja surte efecto aunque la campana
// ya exista.

const express = require("express");
const {
  unsubscribeByToken,
  CampaignError,
} = require("../Services/campaigns/campaignService.js");
const { publicPage } = require("../Utils/publicPage.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("campaigns.public");

const router = express.Router();

const unsubscribe = async (req, res) => {
  try {
    const token = String(req.query.token || "");
    const { email } = await unsubscribeByToken(token);

    return res
      .status(200)
      .send(
        publicPage(
          "Baja confirmada",
          `<p style="color:#0B0B0B;margin:0">Se desactivaron las promociones para <strong>${email}</strong>.</p>` +
            `<p style="color:#6B5343;margin:12px 0 0;font-size:14px">Los correos operativos (estado de tus pedidos) no se ven afectados.</p>`,
        ),
      );
  } catch (error) {
    if (error instanceof CampaignError) {
      return res
        .status(error.status)
        .send(
          publicPage(
            "No se pudo procesar la baja",
            `<p style="color:#6B5343;margin:0">${error.message}</p>`,
          ),
        );
    }

    log.error("Error inesperado en la baja", { error: error.message });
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

router.get("/unsubscribe", unsubscribe);

module.exports = router;
