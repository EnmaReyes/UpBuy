const { sendError } = require("../Utils/respond.js");
const version = require("../Services/catalog/catalogVersion.service.js");

// GET /api/catalog/version  (publico)
//
// Timestamp de la ultima mutacion del catalogo. La tienda lo usa para
// auto-refrescarse. Sin cache: debe reflejar el cambio en la siguiente consulta.
const get = async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    return res.json({ updatedAt: await version.getVersion() });
  } catch (error) {
    return sendError(res, error, "No se pudo obtener la versión del catálogo");
  }
};

module.exports = { get };