"use strict";

// Tokens firmados de un solo proposito (baja de campanas, confirmacion y baja
// del boletin). Todos comparten el mismo JWT_SECRET, emisor y audiencia de la
// API; el claim `purpose` evita que un token sirva para otra operacion.

const jwt = require("jsonwebtoken");
const {
  JWT_SECRET,
  JWT_ALGORITHM,
  JWT_ISSUER,
  JWT_AUDIENCE,
} = require("../config.js");

// `subject` viaja como claim `sub`; el resto de claims se copian tal cual.
const signPurposeToken = (
  { purpose, subject, ...claims } = {},
  { expiresIn } = {},
) => {
  if (!purpose) throw new Error("El token necesita un propósito");

  return jwt.sign({ ...claims, purpose }, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    ...(subject ? { subject: String(subject) } : {}),
    ...(expiresIn ? { expiresIn } : {}),
  });
};

// Devuelve el payload solo si la firma es valida y el proposito coincide.
// Cualquier error (firma, expiracion, formato) se traduce a null.
const verifyPurposeToken = (token, purpose) => {
  if (!token || !purpose) return null;

  try {
    const payload = jwt.verify(token, JWT_SECRET, {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (payload.purpose !== purpose) return null;
    return payload;
  } catch {
    return null;
  }
};

module.exports = {
  signPurposeToken,
  verifyPurposeToken,
};