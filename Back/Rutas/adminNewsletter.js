// Panel de suscriptores del boletin (solo lectura).
//
//   GET /api/admin/newsletter/subscribers
//   GET /api/admin/newsletter/subscribers/export.csv
//
// Exige sesion admin revocable y permiso `campaigns.read`, el mismo que el
// historial de difusion. No muta nada: no requiere step-up.

const express = require("express");
const {
  requireAuth,
  requireAdminSession,
  requirePermission,
} = require("../Middleware/auth.js");
const { list, csv } = require("../Controllers/adminNewsletter.js");

const router = express.Router();

router.use(requireAuth, requireAdminSession);

const canRead = requirePermission("campaigns.read");

router.get("/subscribers", canRead, list);
router.get("/subscribers/export.csv", canRead, csv);

module.exports = router;