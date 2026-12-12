const express = require("express");
const { get } = require("../Controllers/recommendations.controller.js");

const router = express.Router();

// Recomendaciones del carrito: publico y de solo lectura.
router.get("/", get);

module.exports = router;
