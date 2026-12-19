const express = require("express");
const { webhook, intent } = require("../Controllers/payments.js");
const { optionalAuth } = require("../Middleware/auth.js");
const {
  requireBuyerAccess,
} = require("../Middlewares/requireBuyerAccess.js");
const {
  webhookLimiter,
  paymentLimiter,
} = require("../Middlewares/rateLimits.js");

const router = express.Router();

// Publico a proposito: la autenticidad la da la firma del evento, no una
// cookie. Nada de requireAuth aqui (Wompi no tiene sesion).
// Se conserva por compatibilidad; la ruta canonica es /api/webhooks/wompi.
router.post("/webhook", webhookLimiter, webhook);

// Crear un intento de pago del pedido: dueno autenticado o invitado con la
// cookie del pedido. El servicio valida que la credencial corresponda al
// orderId recibido en el body.
router.post(
  "/intent",
  optionalAuth,
  requireBuyerAccess,
  paymentLimiter,
  intent,
);

module.exports = router;
