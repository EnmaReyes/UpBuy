const { DataTypes } = require("sequelize");
const { sequelize } = require("../db.js");
const { v4: uuidv4 } = require("uuid");

// Proveedor mayorista: el vendedor real que despacha el producto.
//
// No confundir con `Supplier` (plataforma de dropshipping: Venndelo, Dropi,
// MasterShop), que define de donde sale el pedido. El mayorista agrupa los
// productos que salen fisicamente del mismo origen; el carrito lo usa para
// recomendar compras que no dividan el envio.
const WholesaleSupplier = sequelize.define(
  "WholesaleSupplier",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      allowNull: false,
      primaryKey: true,
    },
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    // Identificador estable para el panel y la depuracion. Se deriva del
    // nombre y no se expone al cliente final.
    slug: {
      type: DataTypes.STRING(80),
      allowNull: false,
      unique: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    tableName: "wholesale_suppliers",
    timestamps: true,
    indexes: [
      { fields: ["slug"], name: "wholesale_suppliers_slug_unique", unique: true },
      { fields: ["isActive"], name: "wholesale_suppliers_active_idx" },
    ],
  },
);

module.exports = { WholesaleSupplier };
