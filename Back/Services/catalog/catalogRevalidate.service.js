const { FRONTEND_URL, CATALOG_REVALIDATE_SECRET } = require("../../config.js");
const { createLogger } = require("../../Utils/logger.js");

const log = createLogger("catalog.revalidate");

// Avisa al frontend para que invalide el cache publico del catalogo
// (POST /revalidate). Es "best effort": nunca lanza y nunca bloquea la
// mutacion que lo dispara.
//
// Sin CATALOG_REVALIDATE_SECRET o sin FRONTEND_URL no hace nada, asi que en
// desarrollo y en las pruebas es un no-op silencioso.
const notifyCatalogChanged = () => {
  const secret = CATALOG_REVALIDATE_SECRET;
  const base = FRONTEND_URL;
  if (!secret || !base) return;

  const url = `${String(base).replace(/\/+$/, "")}/revalidate`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  fetch(url, {
    method: "POST",
    headers: {
      "x-upbuy-revalidate-secret": secret,
      Accept: "application/json",
    },
    signal: controller.signal,
  })
    .then((response) => {
      if (!response.ok) {
        log.warn("Revalidacion del catalogo rechazada", {
          status: response.status,
        });
      }
    })
    .catch((error) => {
      log.debug("No se pudo revalidar el catalogo", {
        error: error.message,
      });
    })
    .finally(() => clearTimeout(timer));
};

module.exports = { notifyCatalogChanged };