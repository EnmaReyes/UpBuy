const express = require("express");
const { get } = require("../Controllers/catalogVersion.controller.js");

const router = express.Router();

// Version publica del catalogo (para el auto-refresco de la tienda).
router.get("/version", get);

module.exports = router;