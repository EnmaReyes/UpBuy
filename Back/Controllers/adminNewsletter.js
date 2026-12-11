"use strict";

// Panel de suscriptores del boletin (solo lectura).
// La logica de consulta y el CSV viven en Services/newsletter.service.js.

const {
  listNewsletterSubscribers,
  newsletterSubscribersCsv,
} = require("../Services/newsletter.service.js");
const { sendError } = require("../Utils/respond.js");

const list = async (req, res) => {
  try {
    return res.json(
      await listNewsletterSubscribers({
        status: req.query.status,
        q: req.query.q,
        limit: req.query.limit,
        offset: req.query.offset,
      }),
    );
  } catch (error) {
    return sendError(
      res,
      error,
      "No se pudieron listar los suscriptores del boletín",
    );
  }
};

const csv = async (req, res) => {
  try {
    const data = await newsletterSubscribersCsv({
      status: req.query.status,
      q: req.query.q,
    });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="suscriptores-boletin.csv"',
    );
    return res.send(data);
  } catch (error) {
    return sendError(
      res,
      error,
      "No se pudo exportar la lista de suscriptores",
    );
  }
};

module.exports = {
  list,
  csv,
};