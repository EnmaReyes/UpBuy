const express = require("express");
const { requireAuth, optionalAuth } = require("../Middleware/auth.js");
const {
  requireBuyerAccess,
} = require("../Middlewares/requireBuyerAccess.js");
const {
  create,
  list,
  detail,
  tracking,
  cancel,
  createPayment,
  verifyPayment,
} = require("../Controllers/orders.js");
const {
  channels: claimChannels,
  start: claimStart,
  verify: claimVerify,
  claimable,
  attach: claimAttach,
} = require("../Controllers/orderClaims.js");
const {
  orderLimiter,
  guestOrderLimiter,
  guestCodOrderLimiter,
  paymentLimiter,
  claimStartLimiter,
  claimVerifyLimiter,
  claimAttachLimiter,
} = require("../Middlewares/rateLimits.js");

const router = express.Router();

// Tracking publico: cualquiera con el enlace + telefono/correo del pedido
// puede consultarlo, sin iniciar sesion. Va ANTES de optionalAuth a proposito.
router.get("/:id/tracking", tracking);

// Canales OTP disponibles (sin datos sensibles): publico para que el checkout
// y la pantalla de afiliacion sepan si mostrar telefono.
router.get("/claims/channels", claimChannels);

// El checkout acepta invitados: la sesion se adjunta si existe y, si no, el
// pedido se autoriza con la cookie de invitado emitida al crearlo.
router.use(optionalAuth);

// Crear pedido: con sesion se vincula al usuario; sin sesion queda como
// invitado con snapshot del comprador. Los datos de entrega se validan siempre
// en el servicio, tengan o no perfil completo.
router.post(
  "/",
  orderLimiter,
  guestOrderLimiter,
  guestCodOrderLimiter,
  create,
);

// Listado y cancelacion siguen siendo exclusivos de una sesion iniciada.
router.get("/mine", requireAuth, list);
router.get("/", requireAuth, list);

// Afiliacion posterior de pedidos invitados (solo sesion).
router.get("/claimable", requireAuth, claimable);
router.post("/claims/start", requireAuth, claimStartLimiter, claimStart);
router.post("/claims/verify", requireAuth, claimVerifyLimiter, claimVerify);
router.post("/claims/attach", requireAuth, claimAttachLimiter, claimAttach);

// Detalle y pago: dueno autenticado o invitado con credencial del pedido.
router.get("/:id", requireBuyerAccess, detail);
router.post("/:id/cancel", requireAuth, cancel);
router.post(
  "/:id/payment",
  requireBuyerAccess,
  paymentLimiter,
  createPayment,
);
router.post(
  "/:id/payment/verify",
  requireBuyerAccess,
  paymentLimiter,
  verifyPayment,
);

module.exports = router;
