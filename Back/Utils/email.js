"use strict";

// Validacion y normalizacion de correos, compartida por contacto y newsletter.
// La expresion es deliberadamente estricta pero admite los casos reales
// (subdominios, etiquetas con puntos, +alias) sin permitir espacios ni saltos
// de linea que puedan inyectar cabeceras en un correo.

const EMAIL_REGEX =
  /^(?=.{1,255}$)(?=.{1,64}@)[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-zA-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const normalizeEmail = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

const isValidEmail = (value) =>
  typeof value === "string" && EMAIL_REGEX.test(value);

module.exports = {
  EMAIL_REGEX,
  normalizeEmail,
  isValidEmail,
};