// Consentimiento y audiencia de campanas (ADM-7 / fase 2 del boletin).
//
// REGLA CENTRAL: la difusion promocional solo va a contactos con
// consentimiento vigente:
//   - usuarios: marketingOptIn = true, sin baja, sin rebote, con correo,
//     cuenta activa y rol de comprador. Los administradores NUNCA reciben
//     promociones.
//   - suscriptores del boletin: status = active (doble opt-in confirmado).
//
// La baja manda sobre el opt-in: aunque marketingOptIn siga en true, un
// `unsubscribedAt` o un `emailBouncedAt` excluyen al usuario de toda
// audiencia. El envio revalida el consentimiento por destinatario antes de
// cada correo.
//
// Deduplicacion: si un correo esta a la vez en usuarios y en el boletin, la
// fila de usuario manda (su consentimiento es el mas especifico) y el
// suscriptor se descarta para no enviar dos veces al mismo buzon. Un
// suscriptor cuyo mismo correo pertenece a una cuenta dada de baja, rebotada,
// desactivada o staff tambien queda fuera: la baja manda.

const { Op, literal } = require("sequelize");
const { Usuarios } = require("../DataBase/models/index.js");
const { sequelize } = require("../DataBase/db.js");
const { normalizePhone } = require("./whatsapp/index.js");

const SEGMENTS = Object.freeze({
  todos: "todos",
  compradores: "compradores",
  sin_compras: "sin_compras",
  newsletter: "newsletter",
});

const SEGMENT_LABELS = Object.freeze({
  todos: "Todos los contactos con consentimiento",
  compradores: "Solo compradores (con al menos un pedido)",
  sin_compras: "Sin compras (registrados y boletín)",
  newsletter: "Solo suscriptores del boletín",
});

const isValidSegment = (segment) => Boolean(SEGMENTS[segment]);

// Where base de consentimiento de USUARIOS. Pure: no consulta la base.
const consentWhere = () => ({
  role: "customer", // excluye admins y staff
  disabled: false,
  marketingOptIn: true,
  unsubscribedAt: null,
  emailBouncedAt: null,
  email: { [Op.ne]: null },
});

// Where por segmento de usuarios. `compradores` y `sin_compras` usan un
// EXISTS sobre orders; usuarios.id es la PK de la tabla usuarios.
const audienceWhere = (segment) => {
  const where = consentWhere();

  if (segment === SEGMENTS.compradores) {
    where.id = {
      [Op.in]: literal(`(SELECT "userId" FROM orders WHERE "userId" IS NOT NULL)`),
    };
  } else if (segment === SEGMENTS.sin_compras) {
    where.id = {
      [Op.notIn]: literal(
        `(SELECT "userId" FROM orders WHERE "userId" IS NOT NULL)`,
      ),
    };
  }

  return where;
};

// ---------------------------------------------------------------------------
// Audiencia de email combinada (usuarios + boletin)
// ---------------------------------------------------------------------------

const includesUsers = (segment) => segment !== SEGMENTS.newsletter;
const includesSubscribers = (segment) =>
  segment === SEGMENTS.todos ||
  segment === SEGMENTS.sin_compras ||
  segment === SEGMENTS.newsletter;

// Condiciones SQL de usuarios por segmento. Se usan en la UNION de email;
// los valores nunca vienen del cliente (solo se elige una constante).
const userAudienceSql = (segment) => {
  const base = `u.role = 'customer'
    AND u.disabled = false
    AND u."marketingOptIn" = true
    AND u."unsubscribedAt" IS NULL
    AND u."emailBouncedAt" IS NULL
    AND u.email IS NOT NULL`;

  if (segment === SEGMENTS.compradores) {
    return `${base}
      AND EXISTS (SELECT 1 FROM orders o WHERE o."userId" = u.id)`;
  }
  if (segment === SEGMENTS.sin_compras) {
    return `${base}
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o."userId" = u.id)`;
  }
  return base;
};

// UNION ALL de ambas fuentes. `priority` decide que fila sobrevive al
// deduplicar por correo: 1 = usuario, 2 = suscriptor del boletin.
const emailAudienceUnion = (segment) => {
  const parts = [];

  if (includesUsers(segment)) {
    parts.push(`SELECT
        u.id,
        lower(u.email) AS email,
        u.email AS "rawEmail",
        COALESCE(
          NULLIF(TRIM(CONCAT_WS(' ', u.name, u."lastName")), ''),
          u.username,
          ''
        ) AS name,
        u."marketingOptInAt" AS "optedInAt",
        1 AS priority,
        'usuario' AS source
      FROM usuarios u
      WHERE ${userAudienceSql(segment)}`);
  }

  if (includesSubscribers(segment)) {
    parts.push(`SELECT
        s.id,
        lower(s.email) AS email,
        s.email AS "rawEmail",
        '' AS name,
        COALESCE(s."confirmedAt", s."consentAt") AS "optedInAt",
        2 AS priority,
        'boletin' AS source
      FROM newsletter_subscribers s
      WHERE s.status = 'active' AND s.email IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM usuarios u
           WHERE lower(u.email) = lower(s.email)
             AND (
               u."unsubscribedAt" IS NOT NULL
               OR u."emailBouncedAt" IS NOT NULL
               OR u.disabled = true
               OR u.role <> 'customer'
             )
        )`);
  }

  return parts.join("\nUNION ALL\n");
};

// Lista completa y deduplicada de destinatarios de email. La usa
// createCampaign para congelar los destinatarios de la campana.
const resolveEmailAudience = async (segment) => {
  const normalized = isValidSegment(segment) ? segment : SEGMENTS.todos;
  const union = emailAudienceUnion(normalized);
  if (!union) return [];

  const rows = await sequelize.query(
    `SELECT DISTINCT ON (email)
        id, email, "rawEmail", source, priority
       FROM (${union}) audience
      ORDER BY email, priority`,
    { type: sequelize.QueryTypes.SELECT },
  );

  return rows.map((row) => ({
    userId: row.source === "usuario" ? row.id : null,
    subscriberId: row.source === "boletin" ? row.id : null,
    email: row.rawEmail || row.email,
  }));
};

// Conteo + muestra (10) de la audiencia. Nunca devuelve correos completos en
// masa: la muestra es para el panel, acotada a 10 filas.
const previewAudience = async (segment) => {
  const normalized = isValidSegment(segment) ? segment : SEGMENTS.todos;
  const union = emailAudienceUnion(normalized);

  if (!union) {
    return {
      segment: normalized,
      label: SEGMENT_LABELS[normalized],
      count: 0,
      sample: [],
    };
  }

  const [countRows, sampleRows] = await Promise.all([
    sequelize.query(
      `SELECT COUNT(DISTINCT email)::int AS count
         FROM (${union}) audience`,
      { type: sequelize.QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT id, email, "rawEmail", name, "optedInAt", source
         FROM (
           SELECT DISTINCT ON (email)
             id, email, "rawEmail", name, "optedInAt", source, priority
           FROM (${union}) audience
           ORDER BY email, priority
         ) dedup
        ORDER BY "optedInAt" DESC NULLS LAST
        LIMIT 10`,
      { type: sequelize.QueryTypes.SELECT },
    ),
  ]);

  return {
    segment: normalized,
    label: SEGMENT_LABELS[normalized],
    count: Number(countRows[0]?.count || 0),
    sample: sampleRows.map((row) => ({
      id: row.id,
      email: row.rawEmail || row.email,
      name: row.name || "",
      optedInAt: row.optedInAt ? new Date(row.optedInAt).toISOString() : null,
      source: row.source,
    })),
  };
};

// ---------------------------------------------------------------------------
// Audiencia por WhatsApp (ADM-8).
//
// Consentimiento INDEPENDIENTE del de correo: whatsappOptIn explicito, sin
// baja de WhatsApp y telefono normalizable. Los suscriptores del boletin no
// tienen telefono, asi que el segmento newsletter no aplica a este canal.
// ---------------------------------------------------------------------------

const whatsappOptInWhere = () => ({
  role: "customer",
  disabled: false,
  whatsappOptIn: true,
  whatsappUnsubscribedAt: null,
  phone: { [Op.ne]: null },
});

// Segrega elegibles (telefono E.164 valido) de excluidos por telefono
// invalido. `countOnly` evita traer toda la tabla cuando solo se necesita
// el conteo de elegibles.
const whatsappAudience = async (segment, { countOnly = false } = {}) => {
  if (segment === SEGMENTS.newsletter) {
    return { eligible: [], invalidPhoneIds: [], total: 0 };
  }

  const where = whatsappOptInWhere();

  if (segment === SEGMENTS.compradores) {
    where.id = {
      [Op.in]: literal(`(SELECT "userId" FROM orders WHERE "userId" IS NOT NULL)`),
    };
  } else if (segment === SEGMENTS.sin_compras) {
    where.id = {
      [Op.notIn]: literal(
        `(SELECT "userId" FROM orders WHERE "userId" IS NOT NULL)`,
      ),
    };
  }

  const attributes = countOnly
    ? ["id", "phone"]
    : ["id", "name", "lastName", "phone", "whatsappOptInAt"];

  const rows = await Usuarios.findAll({ where, attributes });

  const eligible = [];
  const invalidPhone = [];
  for (const user of rows) {
    const phone = normalizePhone(user.phone);
    if (phone) {
      eligible.push({ id: user.id, phone });
    } else {
      invalidPhone.push(user.id);
    }
  }

  return { eligible, invalidPhoneIds: invalidPhone, total: rows.length };
};

// Conteo + muestra (10) para el panel. Nunca devuelve telefonos en masa.
const previewWhatsappAudience = async (segment) => {
  const { eligible, invalidPhoneIds } = await whatsappAudience(segment);

  const sample = eligible.slice(0, 10).map((row) => ({
    id: row.id,
    phone: row.phone,
  }));

  return {
    channel: "whatsapp",
    segment,
    label: SEGMENT_LABELS[segment],
    count: eligible.length,
    invalidCount: invalidPhoneIds.length,
    invalidPhoneIds,
    sample,
  };
};

module.exports = {
  SEGMENTS,
  SEGMENT_LABELS,
  isValidSegment,
  consentWhere,
  audienceWhere,
  resolveEmailAudience,
  previewAudience,
  whatsappOptInWhere,
  whatsappAudience,
  previewWhatsappAudience,
};