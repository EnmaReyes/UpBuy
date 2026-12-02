const express = require("express");
const crypto = require("crypto");
const {
  CRON_SECRET,
  CRON_SCHEDULE,
  CATALOG_SYNC_ENABLED,
  CATALOG_SYNC_SCHEDULE,
} = require("../config.js");
const { runProviderSync } = require("../Services/cron.js");
const { runBatch, runWhatsappBatch, CAMPAIGN_DAILY_LIMIT } = require("../Services/campaigns/campaignService.js");
const whatsapp = require("../Services/whatsapp/index.js");
const { runCatalogSync } = require("../Services/catalog/catalogSync.service.js");
const {
  listActiveSupplierSlugs,
  selectRunnableAdapters,
} = require("../Services/catalog/catalogSelection.service.js");
const { listSupplierAdapters } = require("../integrations/suppliers/index.js");
const { CATALOG_SYNC_TRIGGER } = require("../DataBase/models/enums.js");
const {
  notifyCatalogChanged,
} = require("../Services/catalog/catalogRevalidate.service.js");
const { sendError } = require("../Utils/respond.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("cron.route");

const router = express.Router();

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};

// GET /api/cron/sync-providers
//
// Lo llama Vercel Cron (o cualquier scheduler externo) con
// `Authorization: Bearer ${CRON_SECRET}`. No usa sesion de usuario: un cron
// no tiene cookie, y el secreto es la unica credencial.
// Valida el Bearer del cron. Devuelve true si la peticion puede continuar.
const authorizeCron = (req, res) => {
  if (!CRON_SECRET) {
    // Sin secreto configurado el endpoint queda cerrado: nunca se acepta
    // una peticion anonima que dispara trabajo contra los proveedores.
    res.status(401).json({ message: "Cron no configurado" });
    return false;
  }

  const header = req.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!safeEqual(token, CRON_SECRET)) {
    log.warn("Intento de cron con secreto inválido", { ip: req.ip });
    res.status(401).json({ message: "No autorizado" });
    return false;
  }

  return true;
};

const syncProviders = async (req, res) => {
  try {
    if (!authorizeCron(req, res)) return undefined;

    const result = await runProviderSync({ limit: req.query.limit });
    return res.status(200).json({ ...result, schedule: CRON_SCHEDULE });
  } catch (error) {
    return sendError(res, error, "No se pudo ejecutar el cron");
  }
};

// GET /api/cron/sync-catalog
//
// Sincroniza el catalogo de TODOS los proveedores configurados (direccion IN).
// Igual que el cron de pedidos: Bearer CRON_SECRET y todo el trabajo queda en
// catalog_sync_runs. Un proveedor que falle no cancela a los demas: cada uno
// se reporta por separado.
const syncCatalog = async (req, res) => {
  try {
    if (!authorizeCron(req, res)) return undefined;

    if (!CATALOG_SYNC_ENABLED) {
      return res.status(200).json({
        ok: true,
        skipped: "CATALOG_SYNC_ENABLED=false",
      });
    }

    // Solo se sincronizan los proveedores que estan ACTIVOS en `suppliers`
    // y configurados. Asi se apaga una integracion (MasterShop, Venndelo)
    // sin borrar codigo ni dejar que el cron la reimporte.
    const activeSlugs = await listActiveSupplierSlugs();
    const configured = selectRunnableAdapters({
      adapters: listSupplierAdapters(),
      activeSlugs,
    });

    if (configured.length === 0) {
      return res.status(200).json({
        ok: true,
        skipped: "Ningún proveedor de catálogo está activo y configurado",
        schedule: CATALOG_SYNC_SCHEDULE,
      });
    }

    const suppliers = [];
    for (const adapter of configured) {
      try {
        const result = await runCatalogSync({
          supplierSlug: adapter.slug,
          trigger: CATALOG_SYNC_TRIGGER.CRON,
          triggeredBy: null,
          pageSize: req.query.pageSize,
        });
        suppliers.push({ ok: true, ...result });
      } catch (error) {
        // El error de un proveedor se registra y se sigue con el siguiente.
        log.warn("Falló la sincronización de catálogo del cron", {
          supplier: adapter.slug,
          message: error.message,
        });
        suppliers.push({
          ok: false,
          supplier: adapter.slug,
          status: error.status || 502,
          message: error.message,
        });
      }
    }

    if (suppliers.some((item) => item.ok)) {
      notifyCatalogChanged();
    }

    return res.status(200).json({
      ok: suppliers.every((item) => item.ok),
      suppliers,
      schedule: CATALOG_SYNC_SCHEDULE,
    });
  } catch (error) {
    return sendError(res, error, "No se pudo sincronizar el catálogo");
  }
};

router.get("/sync-providers", syncProviders);
router.get("/sync-catalog", syncCatalog);

// GET /api/cron/campaigns
//
// Continua el envio de campanas con pendientes: UN lote por corrida (el
// schedule se encarga de las siguientes). Prioriza WhatsApp (lote de 20) si
// esta configurado; si no, correo. Reutiliza el remitente de cualquier admin
// con Gmail conectado; si no lo hay responde con `skipped` sin tocar nada
// (no simula envios).
const campaignsBatch = async (req, res) => {
  try {
    if (!authorizeCron(req, res)) return undefined;

    if (whatsapp.isConfigured()) {
      const result = await runWhatsappBatch({ campaignId: null });
      if (result.sent + result.failed > 0 || result.remaining > 0) {
        return res.status(200).json({ ...result, channel: "whatsapp", dailyLimit: CAMPAIGN_DAILY_LIMIT });
      }
      // Sin pendientes de WhatsApp: cae al canal de correo.
    }

    const result = await runBatch({ adminId: null });
    return res.status(200).json({
      ...result,
      dailyLimit: CAMPAIGN_DAILY_LIMIT,
    });
  } catch (error) {
    // Sin Gmail conectado (o sin WhatsApp configurado con pendientes de ese
    // canal) el cron no falla: informa y lo reintenta la proxima corrida.
    if (error.code === "GMAIL_NOT_CONNECTED" || error.code === "WHATSAPP_NOT_CONFIGURED") {
      return res.status(200).json({
        ok: true,
        skipped: error.code,
        message: error.message,
      });
    }
    return sendError(res, error, "No se pudo ejecutar el lote de campañas");
  }
};

router.get("/campaigns", campaignsBatch);

module.exports = router;
