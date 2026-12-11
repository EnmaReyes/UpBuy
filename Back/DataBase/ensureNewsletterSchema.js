// Migracion idempotente del boletin (newsletter).
//
// Mismo patron que ensureCampaignSchema.js:
//   1. Camino rapido: una consulta de solo lectura cuando todo esta al dia.
//   2. Camino de migracion: transaccion + advisory lock + lock_timeout corto.
//
// Agrega:
//   newsletter_subscribers -> correo, estado del doble opt-in y prueba de
//                             consentimiento (fecha, origen, IP, user-agent).
//
// El indice unico es funcional sobre lower(email): aunque un cliente escriba
// el correo con mayusculas, nunca se duplica la suscripcion.

const { sequelize } = require("./db.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("newsletter.schema");

// Llave propia: cada ensure*Schema tiene la suya (ver ensureCatalogSchema).
const SCHEMA_LOCK_KEY = 2147483012;

const getSchemaState = async (transaction) => {
  const [rows] = await sequelize.query(
    `SELECT
       to_regclass('public.newsletter_subscribers') IS NOT NULL AS "hasTable",
       EXISTS (
         SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename = 'newsletter_subscribers'
            AND indexname = 'newsletter_subscribers_email_key'
       ) AS "hasEmailIndex"`,
    { transaction },
  );

  return rows[0] || {};
};

const needsMigration = (state) => !state.hasTable || !state.hasEmailIndex;

const applySchema = async (transaction) => {
  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
        id UUID PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        source VARCHAR(40) NOT NULL DEFAULT 'home',
        "consentAt" TIMESTAMPTZ NOT NULL,
        "confirmationSentAt" TIMESTAMPTZ,
        "confirmedAt" TIMESTAMPTZ,
        "unsubscribedAt" TIMESTAMPTZ,
        ip VARCHAR(64),
        "userAgent" VARCHAR(255),
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    { transaction },
  );

  await sequelize.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS newsletter_subscribers_email_key
        ON newsletter_subscribers (lower(email))`,
    { transaction },
  );

  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS newsletter_subscribers_status_idx
        ON newsletter_subscribers (status, "createdAt" DESC)`,
    { transaction },
  );

  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS newsletter_subscribers_created_at_idx
        ON newsletter_subscribers ("createdAt" DESC)`,
    { transaction },
  );
};

const ensureNewsletterSchema = async () => {
  const initialState = await getSchemaState();
  if (!needsMigration(initialState)) {
    return { migrated: false };
  }

  const transaction = await sequelize.transaction();

  try {
    await sequelize.query("SET LOCAL lock_timeout = '10s'", { transaction });
    await sequelize.query("SET LOCAL statement_timeout = '120s'", {
      transaction,
    });

    await sequelize.query(`SELECT pg_advisory_xact_lock(${SCHEMA_LOCK_KEY})`, {
      transaction,
    });

    // Otra instancia pudo migrar mientras esperabamos el lock.
    const state = await getSchemaState(transaction);
    if (!needsMigration(state)) {
      await transaction.commit();
      return { migrated: false };
    }

    log.info("Migrando el esquema del boletin...");
    await applySchema(transaction);
    await transaction.commit();
    log.info("Esquema del boletin verificado");

    return { migrated: true };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch {
      // La conexion pudo caerse: el rollback ya no aplica.
    }
    log.error("Error migrando el esquema del boletin", {
      error: error.message,
    });
    throw error;
  }
};

module.exports = {
  ensureNewsletterSchema,
  getSchemaState,
  needsMigration,
};