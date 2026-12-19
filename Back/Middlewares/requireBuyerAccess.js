// Exige una credencial de comprador: sesion iniciada o cookie de invitado con
// al menos un pedido. Debe usarse DESPUES de optionalAuth.
//
// No comprueba aqui que la credencial corresponda al pedido de la ruta: eso lo
// hace el servicio con `req.orderAccess` y responde 404 si no coincide.

const {
  getOrderAccessFromRequest,
  readGuestOrderIds,
} = require("../Services/guestOrderAccess.js");

const requireBuyerAccess = (req, res, next) => {
  let access = getOrderAccessFromRequest(req);
  if (!access) {
    return res.status(401).json("No estás autenticado");
  }
  // Sesion + cookie de invitado: se conserva la cookie para permitir que un
  // invitado que acaba de crear cuenta siga viendo/pagando su pedido aun no
  // afiliado. El servicio solo la usa mientras el pedido siga sin dueño.
  if (req.user?.id && !access.guestOrderIds) {
    const guestOrderIds = readGuestOrderIds(req);
    if (guestOrderIds.length > 0) {
      access = { userId: req.user.id, guestOrderIds };
    }
  }
  req.orderAccess = access;
  return next();
};

module.exports = { requireBuyerAccess };
