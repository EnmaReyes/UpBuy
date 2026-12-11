// Migracion manual del esquema del boletin. La API tambien lo corre al
// arrancar; este script sirve para prepararlo a mano contra una base nueva
// (p. ej. Neon).
//
// Uso: node scripts/migrateNewsletter.js
//   (usa DATABASE_URL / DB_* de .env / .env.local)

require("dotenv").config();
require("dotenv").config({ path: ".env.local", override: true });

const { sequelize } = require("../DataBase/db.js");
const {
  ensureNewsletterSchema,
} = require("../DataBase/ensureNewsletterSchema.js");

const run = async () => {
  try {
    await sequelize.authenticate();
    const result = await ensureNewsletterSchema();
    console.log(
      result.migrated
        ? "✅ Esquema del boletin aplicado"
        : "ℹ️  El esquema del boletin ya estaba al dia",
    );
    await sequelize.close();
    process.exit(0);
  } catch (error) {
    console.error("❌", error.message);
    process.exit(1);
  }
};

run();