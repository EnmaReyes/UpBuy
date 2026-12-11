// Rutas publicas del boletin (newsletter).
//
//   POST /api/newsletter                 alta con consentimiento (doble opt-in)
//   GET  /api/newsletter/confirm?token=  confirma la suscripcion
//   GET  /api/newsletter/unsubscribe?token=  baja (idempotente)
//
// No requieren sesion: el token firmado es la credencial de confirmar/baja.
// La respuesta de confirmacion y baja es una pagina HTML simple, igual que
// la baja de campanas.

const express = require("express");
const {
  subscribe,
  confirm,
  unsubscribe,
} = require("../Controllers/newsletter.controller.js");
const { newsletterLimiter } = require("../Middlewares/rateLimits.js");

const router = express.Router();

router.post("/", newsletterLimiter, subscribe);
router.get("/confirm", confirm);
router.get("/unsubscribe", unsubscribe);

module.exports = router;