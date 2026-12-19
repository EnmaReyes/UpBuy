// Aplica el esquema de afiliacion de pedidos invitados (idempotente).
const {
  ensureGuestClaimSchema,
} = require("../DataBase/ensureGuestClaimSchema.js");
const { sequelize } = require("../DataBase/db.js");

const run = async () => {
  await sequelize.authenticate();
  const result = await ensureGuestClaimSchema();
  console.log(
    result.migrated
      ? "Esquema de afiliacion aplicado"
      : "El esquema de afiliacion ya estaba al dia",
  );
};

run()
  .then(() => {
    process.exitCode = 0;
  })
  .catch((error) => {
    console.error(error.name, error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
