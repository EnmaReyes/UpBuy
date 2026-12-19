const { DataTypes } = require("sequelize");
const { sequelize } = require("../db.js");
const { v4: uuidv4 } = require("uuid");

// Codigos OTP para verificar un contacto y afiliar pedidos invitados.
//
// El codigo en claro NUNCA se guarda: se persiste un HMAC-SHA256 con un
// secreto del servidor y el id del registro. Un codigo activo por
// usuario/canal/destino; el anterior se marca como consumido al emitir otro.
const OrderClaimOtp = sequelize.define(
  "OrderClaimOtp",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      allowNull: false,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: "usuarios", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    // Pedido que origino la solicitud (opcional si se inicio por contacto).
    orderId: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "orders", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    // email | phone
    channel: {
      type: DataTypes.STRING(10),
      allowNull: false,
      validate: { isIn: [["email", "phone"]] },
    },
    // Correo normalizado o telefono normalizado al que se envio.
    target: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    codeHash: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    maxAttempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 5,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    verifiedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    consumedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "order_claim_otps",
    timestamps: true,
    indexes: [
      { fields: ["userId", "channel", "target"], name: "claim_otps_user_target_idx" },
      { fields: ["orderId"], name: "claim_otps_order_idx" },
      { fields: ["expiresAt"], name: "claim_otps_expires_at_idx" },
    ],
  },
);

module.exports = { OrderClaimOtp };
