// Firma y verificacion del JWT de sesion (ADM-S1).
//
// La sesion no caduca por tiempo: el token se emite SIN `exp` para todos los
// roles (usuario, support, admin y superadmin). La vigencia real se controla
// en cada peticion (cuenta activa, tokenVersion y, para administradores,
// `admin_sessions` revocable) y en el logout.
//
// El emisor, la audiencia y el algoritmo viven aqui para que firma y
// verificacion no puedan divergir.

const jwt = require("jsonwebtoken");
const {
  JWT_SECRET,
  JWT_ALGORITHM,
  JWT_ISSUER,
  JWT_AUDIENCE,
} = require("../config.js");

const verifyOptions = {
  algorithms: [JWT_ALGORITHM],
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
};

// `id` y `ver` (tokenVersion) siempre viajan. Para administradores se agrega
// `sid` de `admin_sessions`; `mfaAt` conserva el ultimo segundo factor.
const signSessionToken = ({
  id,
  tokenVersion = 0,
  sessionId = null,
  mfaAt = null,
} = {}) => {
  const payload = { id, ver: Number(tokenVersion || 0) };
  if (sessionId) payload.sid = sessionId;
  if (mfaAt) payload.mfaAt = new Date(mfaAt).toISOString();

  return jwt.sign(payload, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    subject: String(id),
  });
};

const verifySessionToken = (token) =>
  jwt.verify(token, JWT_SECRET, verifyOptions);

module.exports = {
  signSessionToken,
  verifySessionToken,
};
