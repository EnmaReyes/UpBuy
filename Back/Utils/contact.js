// Normalizacion de contactos para matching de pedidos invitados.
//
// El correo se guarda en minusculas. El telefono se normaliza a digitos en
// formato internacional cuando es posible (Colombia: 57 + 10 digitos) y se
// compara tambien por sus ultimos 10 digitos para tolerar formatos legados
// guardados sin indicativo.

const { normalizePhone } = require("../Services/whatsapp/index.js");

const normalizeEmail = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

const digitsOnly = (value) => String(value ?? "").replace(/\D+/g, "");

// Forma canonica para guardar en orders.phoneNormalized.
const normalizePhoneForMatch = (value) => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;

  const e164 = normalizePhone(raw);
  if (e164) return e164.replace(/\D+/g, "");

  const digits = digitsOnly(raw);
  return digits || null;
};

// Variantes con las que se puede comparar un telefono guardado: canonica y
// ultimos 10 digitos (con y sin 57). Asi coinciden registros nuevos y legados.
const phoneMatchCandidates = (value) => {
  const canonical = normalizePhoneForMatch(value);
  const digits = digitsOnly(value);
  const candidates = new Set();

  if (canonical) candidates.add(canonical);
  if (digits) candidates.add(digits);

  const last10 = digits.length > 10 ? digits.slice(-10) : digits;
  if (last10.length === 10) {
    candidates.add(last10);
    if (last10.startsWith("3")) candidates.add(`57${last10}`);
  }

  return [...candidates].filter(Boolean);
};

const maskEmail = (email) => {
  const normalized = normalizeEmail(email);
  const [local, domain] = normalized.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, 1);
  return `${visible}***@${domain}`;
};

const maskPhone = (phone) => {
  const digits = digitsOnly(phone);
  if (!digits) return "***";
  return `***${digits.slice(-4)}`;
};

const maskContact = (channel, value) =>
  channel === "phone" ? maskPhone(value) : maskEmail(value);

module.exports = {
  normalizeEmail,
  normalizePhoneForMatch,
  phoneMatchCandidates,
  maskContact,
  maskEmail,
  maskPhone,
};
