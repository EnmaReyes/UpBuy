// Migracion idempotente del proveedor mayorista.
//
// Misma estructura que ensureMastershopSchema.js:
//
//   1. Camino rapido: una consulta de solo lectura si ya esta todo al dia.
//   2. Camino de migracion: transaccion con advisory lock propio y DDL aditivo.
//
// Que agrega:
//
//   - wholesale_suppliers: catalogo de mayoristas (el vendedor real detras del
//     producto), independiente de `suppliers` (la plataforma de dropshipping).
//   - products."wholesaleSupplierId": FK opcional. NULL = sin clasificar.
//   - Indice por mayorista: lo usa el endpoint de recomendaciones del carrito.
const { sequelize } = require("./db.js");

// Llave propia: cada ensure*Schema tiene la suya (ver ensureCatalogSchema).
const SCHEMA_LOCK_KEY = 2147483013;

const getSchemaState = async (transaction) => {
  const [rows] = await sequelize.query(
    `SELECT
       to_regclass('public.wholesale_suppliers') IS NOT NULL AS "hasTable",
       EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'products'
            AND column_name = 'wholesaleSupplierId'
       ) AS "hasColumn",
       EXISTS (
         SELECT 1 FROM pg_indexes
          WHERE schemaname = 'public'
            AND indexname = 'products_wholesale_supplier_idx'
       ) AS "hasIndex",
       EXISTS (
         SELECT 1 FROM pg_constraint
          WHERE conname = 'products_wholesale_supplier_fk'
       ) AS "hasFk"`,
    { transaction },
  );
  return rows[0];
};

const needsMigration = (state) =>
  !state.hasTable || !state.hasColumn || !state.hasIndex || !state.hasFk;

const applySchema = async (transaction) => {
  await sequelize.query(
    `CREATE TABLE IF NOT EXISTS wholesale_suppliers (
       id UUID PRIMARY KEY,
       name VARCHAR(120) NOT NULL,
       slug VARCHAR(80) NOT NULL,
       "isActive" BOOLEAN NOT NULL DEFAULT true,
       "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
       "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
    { transaction },
  );

  await sequelize.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS wholesale_suppliers_slug_unique
       ON wholesale_suppliers (slug)`,
    { transaction },
  );

  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS wholesale_suppliers_active_idx
       ON wholesale_suppliers ("isActive")`,
    { transaction },
  );

  await sequelize.query(
    `ALTER TABLE products
       ADD COLUMN IF NOT EXISTS "wholesaleSupplierId" UUID`,
    { transaction },
  );

  await sequelize.query(
    `CREATE INDEX IF NOT EXISTS products_wholesale_supplier_idx
       ON products ("wholesaleSupplierId")`,
    { transaction },
  );

  // La FK se agrega solo si no existe: el DDL de Postgres no tiene
  // `ADD CONSTRAINT IF NOT EXISTS`.
  await sequelize.query(
    `DO $$
     BEGIN
       IF NOT EXISTS (
         SELECT 1 FROM pg_constraint
          WHERE conname = 'products_wholesale_supplier_fk'
       ) THEN
         ALTER TABLE products
           ADD CONSTRAINT products_wholesale_supplier_fk
           FOREIGN KEY ("wholesaleSupplierId")
           REFERENCES wholesale_suppliers(id)
           ON UPDATE CASCADE
           ON DELETE SET NULL;
       END IF;
     END $$`,
    { transaction },
  );
};

const ensureWholesaleSupplierSchema = async () => {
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
      console.log(
        "✅ Esquema de proveedor mayorista al día (otra instancia ya migró)",
      );
      return { migrated: false };
    }

    console.log("🛠️ Migrando el esquema de proveedor mayorista...");
    await applySchema(transaction);
    await transaction.commit();
    console.log("✅ Esquema de proveedor mayorista verificado");

    return { migrated: true };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch {
      // La conexion pudo caerse: el rollback ya no aplica.
    }
    console.error(
      "❌ Error migrando el esquema de proveedor mayorista:",
      error.message,
    );
    throw error;
  }
};

module.exports = { ensureWholesaleSupplierSchema, SCHEMA_LOCK_KEY };
