const {
  getClaimChannels,
  startClaim,
  verifyClaim,
  listClaimableOrders,
  attachClaimedOrders,
} = require("../Services/orderClaims.js");
const { sendError } = require("../Utils/respond.js");

// GET /api/orders/claims/channels — disponibilidad publica de canales OTP.
const channels = async (req, res) => {
  try {
    return res.status(200).json(getClaimChannels());
  } catch (error) {
    return sendError(res, error, "No se pudo consultar los canales de verificación");
  }
};

// POST /api/orders/claims/start — envia OTP al contacto del pedido o al
// contacto indicado (si coincide con un pedido invitado no afiliado).
const start = async (req, res) => {
  try {
    const { orderId, channel, contact } = req.body || {};
    const result = await startClaim({
      userId: req.user?.id,
      orderId,
      channel,
      contact,
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "No se pudo iniciar la verificación");
  }
};

// POST /api/orders/claims/verify — valida el codigo y lista pedidos coincidentes.
const verify = async (req, res) => {
  try {
    const { challengeId, code } = req.body || {};
    const result = await verifyClaim({
      userId: req.user?.id,
      challengeId,
      code,
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "No se pudo verificar el código");
  }
};

// GET /api/orders/claimable — pedidos no afiliados que coinciden con el correo
// verificado por Google/Facebook de la sesion.
const claimable = async (req, res) => {
  try {
    const result = await listClaimableOrders({ userId: req.user?.id });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "No se pudieron cargar los pedidos por afiliar");
  }
};

// POST /api/orders/claims/attach — afilia explicitamente uno o varios pedidos.
const attach = async (req, res) => {
  try {
    const { orderIds, orderId, challengeId } = req.body || {};
    const list = Array.isArray(orderIds)
      ? orderIds
      : orderId
        ? [orderId]
        : [];
    const result = await attachClaimedOrders({
      userId: req.user?.id,
      orderIds: list,
      challengeId,
      ip: req.ip,
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error, "No se pudo afiliar el pedido");
  }
};

module.exports = { channels, start, verify, claimable, attach };
