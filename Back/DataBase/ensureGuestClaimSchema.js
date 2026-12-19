// Migracion idempotente para la afiliacion posterior de pedidos invitados
// (Fase 3). Todo es aditivo:
//
//   orders.claimedAt / claimMethod / phoneNormalized
//   usuarios.emailVerifiedProvider / emailVerifiedAt
//   order_claim_otps (codigos OTP con hash, intentos, expiracion y consumo)
//
// Mismo patron que ensureCatalogSchema: camino rapido de solo lectura cuando
// ya esta todo y, si falta algo, transaccion con advisory lock propio.

const { sequelize } = require("./db.js");

const SCHEMA_LOCK_KEY = 2147483014;

const getSchemaState = async (transaction) => {
  const [rows] = await sequelize.query(
    `SELECT
       to_regclass('public.order_claim_otps') IS NOT NULL AS "hasClaimOtps",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'orders'
            AND column_name = 'claimedAt'
       ) AS "hasClaimedAt",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'orders'
            AND column_name = 'claimMethod'
       ) AS "hasClaimMethod",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'orders'
            AND column_name = 'phoneNormalized'
       ) AS "hasPhoneNormalized",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'usuarios'
            AND column_name = 'emailVerifiedProvider'
       ) AS "hasEmailVerifiedProvider",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'usuarios'
            AND column_name = 'emailVerifiedAt'
       ) AS "hasEmailVerifiedAt",
       EXISTS (
         SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = 'orders_claimed_at_idx'
       ) AS "hasClaimedAtIndex",
       EXISTS (
         SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public' AND indexname = 'orders_phone_normalized_idx'
       ) AS "hasPhoneNormalizedIndex"`,
    { transaction },
  );
  return rows[0] || {};
};

const needsMigration = (state) =>
  !state.hasClaimOtps ||
  !state.hasClaimedAt ||
  !state.hasClaimMethod ||
  !state.hasPhoneNormalized ||
  !state.hasEmailVerifiedProvider ||
  !state.hasEmailVerifiedAt ||
  !state.hasClaimedAtIndex ||
  !state.hasPhoneNormalizedIndex;

const applySchema = async (transaction) => {
  await sequelize.query(
    `ALTER TABLE orders
       ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMPTZ,
       ADD COLUMN IF NOT EXISTS "claimMethod" VARCHAR(30),
       ADD COLUMN IF NOT EXISTS "phoneNormalized" VARCHAR(30)`,
    { transaction },
  );

  await sequelize.query(
    `ALTER TABLE usuarios
       ADD COLUMN IF NOT EXISTS "emailVerifiedProvider" VARCHAR(20),
       ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ`,
    { transaction },
  );

  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS order_claim_otps (
       id UUID PRIMARY KEY,
       "userId" UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE ON UPDATE CASCADE,
       "orderId" UUID REFERENCES orders(id) ON DELETE SET NULL ON UPDATE CASCADE,
       channel VARCHAR(10) NOT NULL CHECK (channel IN ('email', 'phone')),
       target VARCHAR(255) NOT NULL,
       "codeHash" VARCHAR(64) NOT NULL,
       attempts INTEGER NOT NULL DEFAULT 0,
       "maxAttempts" INTEGER NOT NULL DEFAULT 5,
       "expiresAt" TIMESTAMPTZ NOT NULL,
       "verifiedAt" TIMESTAMPTZ,
       "consumedAt" TIMESTAMPTZ,
       "createdAt" TIMESTAMPTZ NOT NULL,
       "updatedAt" TIMESTAMPTZ NOT NULL
     )`,
    { transaction },
  );

  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS order_claim_otps_user_target_idx
       ON order_claim_otps ("userId", channel, target)`,
    { transaction },
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS order_claim_otps_order_idx
       ON order_claim_otps ("orderId")`,
    { transaction },
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS order_claim_otps_expires_at_idx
       ON order_claim_otps ("expiresAt")`,
    { transaction },
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS orders_claimed_at_idx
       ON orders ("claimedAt")`,
    { transaction },
  );
  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS orders_phone_normalized_idx
       ON orders ("phoneNormalized")`,
    { transaction },
  );
};

const ensureGuestClaimSchema = async () => {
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

    const state = await getSchemaState(transaction);
    if (!needsMigration(state)) {
      await transaction.commit();
      return { migrated: false };
    }

    await applySchema(transaction);

    // Backfill de telefonos legados (solo digitos) para poder coincidir por
    // telefono. Los pedidos nuevos guardan la forma canonica al crearse.
    if (!state.hasPhoneNormalized) {
      await sequelize.query(
        `UPDATE orders
            SET "phoneNormalized" = NULLIF(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '')
          WHERE "phoneNormalized" IS NULL`,
        { transaction },
      );
    }

    await transaction.commit();
    return { migrated: true };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch {
      // La conexion pudo caerse: el rollback ya no aplica.
    }
    throw error;
  }
};

module.exports = { ensureGuestClaimSchema, SCHEMA_LOCK_KEY };
