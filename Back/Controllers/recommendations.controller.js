const { sendError } = require("../Utils/respond.js");
const recommendations = require("../Services/catalog/recommendations.service.js");

// GET /api/recommendations?ids=<uuid,uuid>&limit=4  (publico)
const get = async (req, res) => {
  try {
    const { ids, limit } = req.query || {};
    return res.json(
      await recommendations.getCartRecommendations({ ids, limit }),
    );
  } catch (error) {
    return sendError(
      res,
      error,
      "No se pudieron cargar las recomendaciones",
    );
  }
};

module.exports = { get };
