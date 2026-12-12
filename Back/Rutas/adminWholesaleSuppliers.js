const express = require("express");
const {
  requireAuth,
  requireAdminSession,
  requirePermission,
} = require("../Middleware/auth.js");
const {
  listWholesaleSuppliers,
  createWholesaleSupplier,
} = require("../Controllers/catalog.controller.js");

const router = express.Router();

router.use(requireAuth, requireAdminSession);

// Añadir mayoristas desde el alta y la edición del catálogo.
router.get("/", requirePermission("catalog.write"), listWholesaleSuppliers);
router.post("/", requirePermission("catalog.write"), createWholesaleSupplier);

module.exports = router;
