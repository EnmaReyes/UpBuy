const { DataTypes, Op } = require("sequelize");
const { sequelize } = require("../db.js");
const { v4: uuidv4 } = require("uuid");
const {
  FULFILLMENT_MODE,
  FULFILLMENT_MODE_VALUES,
  ORDER_FULFILLMENT_STATUS,
  ORDER_FULFILLMENT_STATUS_VALUES,
} = require("./enums.js");

// Cumplimiento de un pedido: a quien va y en que punto esta.
//
// En esta etapa hay UNA fila activa por pedido (indice unico parcial en la
// base). Las filas canceladas se conservan como historial, por eso el indice
// excluye ese estado. El modelo ya soporta varias filas por pedido para la
// fase de reparto, pero la regla de negocio actual es un solo canal.
//
// El cliente NUNCA ve esta tabla: el proveedor y sus estados crudos no se
// exponen. El pedido sigue siendo la fuente de verdad visible.
const OrderFulfillment = sequelize.define(
  "OrderFulfillment",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      allowNull: false,
      primaryKey: true,
    },
    orderId: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "orders",
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
    },
    // Proveedor destino. Puede quedar NULL si el pedido no se pudo resolver
    // (needs_review): la fila conserva el problema para revisarlo.
    supplierId: {
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: "suppliers",
        key: "id",
      },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
    },
    mode: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: FULFILLMENT_MODE.UNRESOLVED,
      validate: { isIn: [FULFILLMENT_MODE_VALUES] },
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: ORDER_FULFILLMENT_STATUS.PENDING,
      validate: { isIn: [ORDER_FULFILLMENT_STATUS_VALUES] },
    },
    // Id del pedido en el proveedor cuando exista integracion por API.
    externalId: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    // Guia que reporta el proveedor.
    trackingCode: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    attempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    // Codigo estable para el panel (item_sin_proveedor, pedido_mixto, ...).
    reviewReason: {
      type: DataTypes.STRING(60),
      allowNull: true,
    },
    lastError: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    // Datos propios de cada modo (CSV exportado, respuesta del proveedor...).
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    exportedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    loadedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    shippedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "order_fulfillments",
    timestamps: true,
    indexes: [
      { fields: ["orderId"], name: "order_fulfillments_order_id_idx" },
      { fields: ["status"], name: "order_fulfillments_status_idx" },
      {
        fields: ["orderId"],
        name: "order_fulfillments_active_order_unique",
        unique: true,
        where: { status: { [Op.ne]: "cancelled" } },
      },
    ],
  },
);

module.exports = { OrderFulfillment };
