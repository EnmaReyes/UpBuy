// Acceso de invitado a sus propios pedidos.
//
// La cookie NO es una sesion de usuario: es una capacidad firmada que solo
// autoriza a leer y pagar los pedidos creados como invitado en ese navegador.
// Tiene audiencia JWT propia para que un token de sesion no sirva aqui y un
// token de invitado no sirva como sesion.

const jwt = require("jsonwebtoken");
const {
  JWT_SECRET,
  JWT_ALGORITHM,
  JWT_ISSUER,
} = require("../config.js");

const GUEST_ORDER_AUDIENCE = "upbuy-guest-order";
const GUEST_ORDER_TYPE = "guest_order";
const GUEST_ORDER_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_GUEST_ORDERS = 20;

const isProduction = () => process.env.NODE_ENV === "production";

// En produccion `__Host-` obliga a Secure, Path=/ y sin Domain. El front y la
// API viven en dominios distintos, por eso SameSite=None igual que la sesion.
const GUEST_ORDER_COOKIE_NAME = isProduction()
  ? "__Host-upbuy_guest"
  : "upbuy_guest";

const guestCookieOptions = ({ maxAge = GUEST_ORDER_TTL_SECONDS * 1000 } = {}) => ({
  httpOnly: true,
  secure: isProduction(),
  sameSite: isProduction() ? "none" : "lax",
  path: "/",
  ...(maxAge !== undefined ? { maxAge } : {}),
});

const normalizeOrderIds = (value) => {
  if (!Array.isArray(value)) return [];
  const ids = value
    .filter((id) => typeof id === "string" && id.trim())
    .map((id) => id.trim());
  return [...new Set(ids)].slice(-MAX_GUEST_ORDERS);
};

const signGuestOrderToken = (orderIds) =>
  jwt.sign(
    {
      typ: GUEST_ORDER_TYPE,
      oids: normalizeOrderIds(orderIds),
    },
    JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: GUEST_ORDER_AUDIENCE,
      expiresIn: GUEST_ORDER_TTL_SECONDS,
    },
  );

const readGuestOrderIdsFromToken = (token) => {
  if (!token || typeof token !== "string") return [];

  try {
    const payload = jwt.verify(token, JWT_SECRET, {
      algorithms: [JWT_ALGORITHM],
      issuer: JWT_ISSUER,
      audience: GUEST_ORDER_AUDIENCE,
    });
    if (payload?.typ !== GUEST_ORDER_TYPE) return [];
    return normalizeOrderIds(payload.oids);
  } catch {
    return [];
  }
};

const hasGuestOrderCookie = (req) =>
  Boolean(req?.cookies?.[GUEST_ORDER_COOKIE_NAME]);

const readGuestOrderIds = (req) =>
  readGuestOrderIdsFromToken(req?.cookies?.[GUEST_ORDER_COOKIE_NAME]);

// Anade el pedido recien creado sin perder los anteriores. Si la cookie estaba
// vencida o manipulada, se empieza de cero con el pedido actual.
const setGuestOrderCookie = (req, res, orderId) => {
  const current = readGuestOrderIds(req).filter((id) => id !== orderId);
  const token = signGuestOrderToken([...current, orderId]);
  res.cookie(GUEST_ORDER_COOKIE_NAME, token, guestCookieOptions());
};

const clearGuestOrderCookie = (res) => {
  const { maxAge, ...options } = guestCookieOptions();
  res.clearCookie(GUEST_ORDER_COOKIE_NAME, options);
};

// Acceso efectivo del comprador para un pedido: la sesion manda si existe; si
// no, se usan los IDs autorizados por la cookie de invitado.
const getOrderAccessFromRequest = (req) => {
  if (req?.user?.id) return { userId: req.user.id };
  const guestOrderIds = readGuestOrderIds(req);
  if (guestOrderIds.length > 0) return { guestOrderIds };
  return null;
};

module.exports = {
  GUEST_ORDER_AUDIENCE,
  GUEST_ORDER_TYPE,
  GUEST_ORDER_TTL_SECONDS,
  MAX_GUEST_ORDERS,
  GUEST_ORDER_COOKIE_NAME,
  guestCookieOptions,
  signGuestOrderToken,
  readGuestOrderIdsFromToken,
  hasGuestOrderCookie,
  readGuestOrderIds,
  setGuestOrderCookie,
  clearGuestOrderCookie,
  getOrderAccessFromRequest,
};
