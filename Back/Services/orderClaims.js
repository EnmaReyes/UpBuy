// Afiliacion posterior de pedidos invitados (Fase 3).
//
// Reglas clave:
// - El OTP se envia al contacto que quedo en el pedido, nunca a un valor
//   arbitrario del navegador.
// - Respuestas genericas al iniciar: no revelan si el pedido o contacto existe.
// - Codigo de 6 digitos hasheado (HMAC con JWT_SECRET), 10 minutos, maximo 5
//   intentos y un solo codigo activo por usuario/canal/destino.
// - La afiliacion escribe userId/claimedAt/claimMethod dentro de una
//   transaccion con bloqueo del pedido. No toca el snapshot.
// - Mismo usuario: idempotente. Otro usuario: rechazo (409).

const crypto = require("crypto");
const { Op } = require("sequelize");
const {
  sequelize,
  Order,
  OrderItem,
  Usuarios,
  OrderClaimOtp,
  AuditLog,
} = require("../DataBase/models/index.js");
const {
  JWT_SECRET,
  WHATSAPP_TEMPLATE_AUTH,
  WHATSAPP_TEMPLATE_LANG,
  isTest,
  isWhatsappOtpConfigured,
} = require("../config.js");
const { isTransactionalEmailConfigured, sendEmail } = require("./gmail.js");
const whatsapp = require("./whatsapp/index.js");
const {
  normalizeEmail,
  normalizePhoneForMatch,
  phoneMatchCandidates,
  maskContact,
} = require("../Utils/contact.js");
const { sendClaimConfirmationEmail } = require("./orderEmails.js");
const HttpError = require("../Utils/HttpError.js");
const { assertUuid } = require("../Utils/ids.js");
const { createLogger } = require("../Utils/logger.js");
const { GOOGLE_MAIL_FROM } = require("../config.js");

const log = createLogger("order.claims");

const OTP_TTL_SECONDS = 10 * 60;
const OTP_MAX_ATTEMPTS = 5;
const VERIFIED_WINDOW_MS = 30 * 60 * 1000;
const MAX_ORDERS_PER_ATTACH = 20;
const CHANNELS = ["email", "phone"];
const CLAIM_METHODS = {
  email: "email_otp",
  phone: "phone_otp",
};

const GENERIC_START_MESSAGE =
  "Si los datos coinciden con un pedido, enviamos un código de verificación.";

const CLAIMABLE_INCLUDE = [
  {
    model: OrderItem,
    as: "items",
    attributes: [
      "id",
      "title",
      "quantity",
      "unitPrice",
      "lineTotal",
      "imageUrl",
      "size",
    ],
  },
];

const serializeOrder = (order) => {
  const data = typeof order.toJSON === "function" ? order.toJSON() : order;
  return {
    id: data.id,
    orderNumber: data.orderNumber,
    createdAt: data.createdAt,
    total: data.total,
    currency: data.currency,
    fulfillmentStatus: data.fulfillmentStatus,
    paymentState: data.paymentState,
    recipientName: data.recipientName,
    city: data.city,
    department: data.department,
    items: Array.isArray(data.items)
      ? data.items.map((item) => ({
          id: item.id,
          title: item.title,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
          imageUrl: item.imageUrl || null,
          size: item.size || null,
        }))
      : [],
  };
};

const hashCode = (id, code) =>
  crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${id}:${code}`)
    .digest("hex");

const safeEqualHex = (a, b) => {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};

const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");

const resolveChannel = (value) => {
  const channel = String(value || "").trim().toLowerCase();
  if (!CHANNELS.includes(channel)) {
    throw new HttpError(400, "Canal de verificación inválido");
  }
  return channel;
};

const orderContactWhere = (channel, target) => {
  if (channel === "email") {
    return { email: { [Op.iLike]: target } };
  }
  const candidates = phoneMatchCandidates(target);
  const last10 = candidates
    .slice()
    .sort((a, b) => a.length - b.length)[0];
  const or = [{ phoneNormalized: { [Op.in]: candidates } }];
  if (last10 && last10.length >= 7) {
    or.push({ phone: { [Op.iLike]: `%${last10}%` } });
  }
  return { [Op.or]: or };
};

const orderMatchesContact = (order, channel, target) => {
  if (channel === "email") {
    return normalizeEmail(order.email) === normalizeEmail(target);
  }
  const targetCandidates = new Set(phoneMatchCandidates(target));
  const orderCandidates = [
    ...phoneMatchCandidates(order.phone),
    ...(order.phoneNormalized ? phoneMatchCandidates(order.phoneNormalized) : []),
  ];
  return orderCandidates.some((candidate) => targetCandidates.has(candidate));
};

const resolveVerifiedProvider = (user) => {
  if (!user) return null;
  if (user.emailVerifiedProvider === "google" || user.emailVerifiedProvider === "facebook") {
    return user.emailVerifiedProvider;
  }
  if (user.googleId) return "google";
  if (user.facebookId) return "facebook";
  return null;
};

const providerClaimMethod = (provider) =>
  provider === "google" ? "google_email" : "facebook_email";

const getClaimChannels = () => ({
  email: isTest || isTransactionalEmailConfigured(),
  phone: isWhatsappOtpConfigured(),
});

const deliverOtp = async ({ channel, target, code, order }) => {
  if (channel === "email") {
    if (isTest) return;
    if (!isTransactionalEmailConfigured()) {
      throw new HttpError(
        503,
        "La verificación por correo no está disponible en este momento",
      );
    }
    const name = order?.recipientName || "cliente";
    await sendEmail({
      to: target,
      subject: "Tu código de verificación de UPBUY",
      body:
        `Hola ${name},\n\n` +
        `Tu código para vincular tu pedido a una cuenta UPBUY es: ${code}\n\n` +
        `Vence en 10 minutos. Si no solicitaste este código, ignóralo.\n\nEquipo UPBUY`,
      html: `<!DOCTYPE html><html lang="es"><body style="font-family: Manrope, system-ui, sans-serif; color:#0B0B0B; background:#F5E9D7; padding:20px;">
        <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden">
          <div style="background:#0B0B0B;color:#F5E9D7;padding:24px 32px">
            <h1 style="margin:0;font-family:'Space Grotesk',sans-serif;font-size:22px">UPBUY</h1>
          </div>
          <div style="padding:24px 32px">
            <p style="margin:0 0 12px">Hola ${String(name).replace(/[<>&"]/g, "")},</p>
            <p style="margin:0 0 12px">Tu código para vincular tu pedido es:</p>
            <p style="margin:0 0 16px;font-size:32px;letter-spacing:8px;font-weight:700">${code}</p>
            <p style="margin:0;font-size:12px;color:#8B6F56">Vence en 10 minutos. Si no lo solicitaste, ignóralo. ${GOOGLE_MAIL_FROM}</p>
          </div>
        </div>
      </body></html>`,
      refreshToken: process.env.GOOGLE_MAIL_REFRESH_TOKEN,
    });
    return;
  }

  if (!isWhatsappOtpConfigured()) {
    throw new HttpError(
      503,
      "La verificación por WhatsApp no está disponible en este momento",
      { code: "WHATSAPP_NOT_CONFIGURED" },
    );
  }
  const result = await whatsapp.sendTemplate({
    to: target,
    template: WHATSAPP_TEMPLATE_AUTH,
    language: WHATSAPP_TEMPLATE_LANG,
    variables: [code],
  });
  if (!result.ok) {
    throw new HttpError(
      502,
      "No se pudo enviar el código de verificación por WhatsApp",
    );
  }
};

// POST /api/orders/claims/start
const startClaim = async ({ userId, orderId = null, channel, contact = null }) => {
  if (!userId) throw new HttpError(401, "No estás autenticado");
  const safeChannel = resolveChannel(channel);

  const channels = getClaimChannels();
  if (!channels[safeChannel]) {
    throw new HttpError(
      503,
      safeChannel === "phone"
        ? "La verificación por WhatsApp no está disponible en este momento"
        : "La verificación por correo no está disponible en este momento",
      safeChannel === "phone" ? { code: "WHATSAPP_NOT_CONFIGURED" } : undefined,
    );
  }

  const genericResponse = (challengeId, target = null) => ({
    ok: true,
    challengeId,
    channel: safeChannel,
    maskedTarget: target ? maskContact(safeChannel, target) : null,
    expiresIn: OTP_TTL_SECONDS,
    message: GENERIC_START_MESSAGE,
  });

  let order = null;
  let target = null;

  if (orderId) {
    assertUuid(orderId, "pedido");
    order = await Order.findByPk(orderId);
    if (!order || order.userId || order.claimedAt) {
      return genericResponse(crypto.randomUUID());
    }
    target =
      safeChannel === "email"
        ? normalizeEmail(order.email)
        : normalizePhoneForMatch(order.phone);
  } else if (contact) {
    if (safeChannel === "email") {
      const normalized = normalizeEmail(contact);
      if (!normalized) return genericResponse(crypto.randomUUID());
      order = await Order.findOne({
        where: {
          userId: null,
          claimedAt: null,
          ...orderContactWhere("email", normalized),
        },
        order: [["createdAt", "DESC"]],
      });
      target = normalized;
    } else {
      const normalized = normalizePhoneForMatch(contact);
      if (!normalized) return genericResponse(crypto.randomUUID());
      order = await Order.findOne({
        where: {
          userId: null,
          claimedAt: null,
          ...orderContactWhere("phone", normalized),
        },
        order: [["createdAt", "DESC"]],
      });
      target = normalized;
    }
    if (!order) return genericResponse(crypto.randomUUID());
  } else {
    throw new HttpError(400, "Indica el pedido o el contacto a verificar");
  }

  if (!target) {
    return genericResponse(crypto.randomUUID());
  }

  // Si el contacto no coincide con el snapshot del pedido, respuesta generica.
  if (order && !orderMatchesContact(order, safeChannel, target)) {
    return genericResponse(crypto.randomUUID());
  }

  const id = crypto.randomUUID();
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);

  await sequelize.transaction(async (transaction) => {
    // Un solo codigo activo por usuario/canal/destino.
    await OrderClaimOtp.update(
      { consumedAt: new Date() },
      {
        where: {
          userId,
          channel: safeChannel,
          target,
          verifiedAt: null,
          consumedAt: null,
        },
        transaction,
      },
    );
    await OrderClaimOtp.create(
      {
        id,
        userId,
        orderId: order?.id || null,
        channel: safeChannel,
        target,
        codeHash: hashCode(id, code),
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt,
      },
      { transaction },
    );
  });

  try {
    await deliverOtp({ channel: safeChannel, target, code, order });
  } catch (error) {
    // Si el envio falla, el codigo no debe quedar activo.
    await OrderClaimOtp.update(
      { consumedAt: new Date() },
      { where: { id } },
    ).catch(() => {});
    throw error;
  }

  return genericResponse(id, target);
};

// POST /api/orders/claims/verify
const verifyClaim = async ({ userId, challengeId, code }) => {
  if (!userId) throw new HttpError(401, "No estás autenticado");
  const id = String(challengeId || "").trim();
  const cleanCode = String(code || "").trim();
  if (!id || !/^\d{6}$/.test(cleanCode)) {
    throw new HttpError(400, "Código inválido o expirado", {
      code: "OTP_INVALID",
    });
  }

  const otp = await OrderClaimOtp.findOne({ where: { id, userId } });
  const invalid = () =>
    new HttpError(400, "Código inválido o expirado", { code: "OTP_INVALID" });

  if (!otp) throw invalid();
  if (otp.consumedAt || otp.verifiedAt) throw invalid();
  if (otp.expiresAt.getTime() <= Date.now()) throw invalid();
  if (otp.attempts >= otp.maxAttempts) throw invalid();

  const expected = hashCode(otp.id, cleanCode);
  if (!safeEqualHex(expected, otp.codeHash)) {
    otp.attempts += 1;
    if (otp.attempts >= otp.maxAttempts) otp.consumedAt = new Date();
    await otp.save();
    throw invalid();
  }

  const now = new Date();
  otp.verifiedAt = now;
  otp.consumedAt = now;
  await otp.save();

  const orders = await Order.findAll({
    where: {
      userId: null,
      claimedAt: null,
      ...orderContactWhere(otp.channel, otp.target),
    },
    include: CLAIMABLE_INCLUDE,
    order: [["createdAt", "DESC"]],
  });

  return {
    ok: true,
    channel: otp.channel,
    method: CLAIM_METHODS[otp.channel],
    verifiedContact: maskContact(otp.channel, otp.target),
    orders: orders.map(serializeOrder),
  };
};

// GET /api/orders/claimable
const listClaimableOrders = async ({ userId }) => {
  if (!userId) throw new HttpError(401, "No estás autenticado");
  const user = await Usuarios.findByPk(userId, {
    attributes: [
      "id",
      "email",
      "googleId",
      "facebookId",
      "emailVerifiedProvider",
      "emailVerifiedAt",
    ],
  });
  if (!user) throw new HttpError(401, "No estás autenticado");

  const provider = resolveVerifiedProvider(user);
  if (!provider) {
    return {
      provider: null,
      verifiedEmail: false,
      orders: [],
    };
  }

  const email = normalizeEmail(user.email);
  if (!email) {
    return { provider: null, verifiedEmail: false, orders: [] };
  }

  const orders = await Order.findAll({
    where: {
      userId: null,
      claimedAt: null,
      ...orderContactWhere("email", email),
    },
    include: CLAIMABLE_INCLUDE,
    order: [["createdAt", "DESC"]],
  });

  return {
    provider,
    verifiedEmail: true,
    method: providerClaimMethod(provider),
    orders: orders.map(serializeOrder),
  };
};

// POST /api/orders/claims/attach
const attachClaimedOrders = async ({
  userId,
  orderIds,
  challengeId = null,
  ip = null,
}) => {
  if (!userId) throw new HttpError(401, "No estás autenticado");

  const ids = Array.isArray(orderIds) ? [...new Set(orderIds)] : [];
  if (ids.length === 0) {
    throw new HttpError(400, "Selecciona al menos un pedido para afiliar");
  }
  if (ids.length > MAX_ORDERS_PER_ATTACH) {
    throw new HttpError(400, "Demasiados pedidos en una sola solicitud");
  }
  ids.forEach((id) => assertUuid(id, "pedido"));

  let channel = "email";
  let target = null;
  let method = null;
  let verificationOtp = null;

  if (challengeId) {
    verificationOtp = await OrderClaimOtp.findOne({
      where: { id: String(challengeId), userId },
    });
    if (
      !verificationOtp ||
      !verificationOtp.verifiedAt ||
      Date.now() - verificationOtp.verifiedAt.getTime() > VERIFIED_WINDOW_MS
    ) {
      throw new HttpError(
        403,
        "Verifica tu correo o teléfono antes de afiliar pedidos",
        { code: "CLAIM_VERIFICATION_REQUIRED" },
      );
    }
    channel = verificationOtp.channel;
    target = verificationOtp.target;
    method = CLAIM_METHODS[channel];
  } else {
    const user = await Usuarios.findByPk(userId, {
      attributes: [
        "id",
        "email",
        "googleId",
        "facebookId",
        "emailVerifiedProvider",
      ],
    });
    const provider = resolveVerifiedProvider(user);
    if (!provider) {
      throw new HttpError(
        403,
        "Verifica tu correo o teléfono antes de afiliar pedidos",
        { code: "CLAIM_VERIFICATION_REQUIRED" },
      );
    }
    channel = "email";
    target = normalizeEmail(user.email);
    method = providerClaimMethod(provider);
  }

  const attachedIds = [];
  const alreadyOwnedIds = [];

  await sequelize.transaction(async (transaction) => {
    const orders = await Order.findAll({
      where: { id: { [Op.in]: ids } },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (orders.length !== ids.length) {
      throw new HttpError(404, "Pedido no encontrado");
    }

    const byId = new Map(orders.map((order) => [order.id, order]));

    // Primera pasada: validar todo antes de escribir (atomico).
    for (const id of ids) {
      const order = byId.get(id);
      if (order.userId && order.userId !== userId) {
        throw new HttpError(409, "El pedido ya pertenece a otra cuenta", {
          code: "ORDER_ALREADY_CLAIMED",
        });
      }
      if (order.userId === userId) {
        alreadyOwnedIds.push(order.id);
        continue;
      }
      if (order.claimedAt) {
        throw new HttpError(409, "El pedido ya pertenece a otra cuenta", {
          code: "ORDER_ALREADY_CLAIMED",
        });
      }
      if (!orderMatchesContact(order, channel, target)) {
        // Mismo 404 que un pedido inexistente: no se revela informacion.
        throw new HttpError(404, "Pedido no encontrado");
      }
    }

    const now = new Date();
    for (const id of ids) {
      if (alreadyOwnedIds.includes(id)) continue;
      const order = byId.get(id);
      const before = {
        userId: order.userId || null,
        claimedAt: order.claimedAt || null,
        claimMethod: order.claimMethod || null,
      };
      order.userId = userId;
      order.claimedAt = now;
      order.claimMethod = method;
      await order.save({ transaction });

      await AuditLog.create(
        {
          userId,
          entity: "order",
          entityId: order.id,
          action: "claimed",
          before,
          after: { userId, claimedAt: now, claimMethod: method },
          ip: ip || null,
          note: `Pedido afiliado a la cuenta mediante ${method}`,
        },
        { transaction },
      );
      attachedIds.push(order.id);
    }
  });

  const updated = await Order.findAll({
    where: { id: { [Op.in]: ids } },
    include: CLAIMABLE_INCLUDE,
    order: [["createdAt", "DESC"]],
  });

  // Confirmacion best-effort (no revierte la afiliacion si falla).
  if (attachedIds.length > 0) {
    for (const order of updated) {
      if (!attachedIds.includes(order.id)) continue;
      await sendClaimConfirmationEmail(order, method);
    }
    if (isWhatsappOtpConfigured() && !isTest) {
      for (const order of updated) {
        if (!attachedIds.includes(order.id) || !order.phone) continue;
        try {
          await whatsapp.sendText({
            to: order.phone,
            text: `Tu pedido ${order.orderNumber} quedó vinculado a tu cuenta UPBUY.`,
          });
        } catch (error) {
          log.warn("No se pudo enviar confirmacion por WhatsApp", {
            orderId: order.id,
            error: error.message,
          });
        }
      }
    }
  }

  return {
    ok: true,
    method,
    attached: attachedIds,
    alreadyOwned: alreadyOwnedIds,
    orders: updated.map(serializeOrder),
  };
};

module.exports = {
  OTP_TTL_SECONDS,
  OTP_MAX_ATTEMPTS,
  CLAIM_METHODS,
  getClaimChannels,
  startClaim,
  verifyClaim,
  listClaimableOrders,
  attachClaimedOrders,
  // Exportados para pruebas unitarias.
  hashCode,
  orderMatchesContact,
  resolveVerifiedProvider,
};
