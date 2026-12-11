const { DataTypes } = require("sequelize");
const { sequelize } = require("../db.js");
const { v4: uuidv4 } = require("uuid");

// Suscriptor del boletin de la portada.
//
// El correo se guarda normalizado (minusculas y sin espacios) y el indice
// unico funcional sobre lower(email) vive en ensureNewsletterSchema.js. El
// consentimiento es explicito y verificable: la fila nace en `pending` y solo
// pasa a `active` cuando la persona confirma el enlace enviado a su correo.
//
// Estados:
//   pending      -> solicitud creada, esperando confirmacion por correo
//   active       -> confirmado, puede recibir novedades
//   unsubscribed -> pidio la baja; no se le envia nada mas
const NewsletterSubscriber = sequelize.define(
  "NewsletterSubscriber",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: uuidv4,
      allowNull: false,
      primaryKey: true,
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "pending",
    },
    // Origen del consentimiento (por ahora "home"; el panel podra sumar otros).
    source: {
      type: DataTypes.STRING(40),
      allowNull: false,
      defaultValue: "home",
    },
    // Prueba de la autorizacion: cuando se otorgo, desde donde y con que
    // navegador. Se conserva aunque luego se confirme o se dé de baja.
    consentAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    confirmationSentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    confirmedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    unsubscribedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    ip: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    userAgent: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
  },
  {
    tableName: "newsletter_subscribers",
    timestamps: true,
    indexes: [
      { fields: ["status"], name: "newsletter_subscribers_status_idx" },
      {
        fields: ["createdAt"],
        name: "newsletter_subscribers_created_at_idx",
      },
    ],
  },
);

module.exports = { NewsletterSubscriber };