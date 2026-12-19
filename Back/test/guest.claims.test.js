// Afiliacion posterior de pedidos invitados (Fases 3 y 5).
//
// Cubre normalizacion de contactos, OTP hasheado e intentos, verificacion,
// afiliacion idempotente/rechazo, concurrencia, claimable social y expiracion
// de pedidos Wompi impagos. Las pruebas con base real se saltan solas.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const crypto = require("crypto");

process.chdir(path.join(__dirname, ".."));

const {
  sequelize,
  Order,
  Usuarios,
  OrderClaimOtp,
  AuditLog,
} = require("../DataBase/models/index.js");
const {
  normalizeEmail,
  normalizePhoneForMatch,
  phoneMatchCandidates,
  maskContact,
} = require("../Utils/contact.js");
const {
  hashCode,
  startClaim,
  verifyClaim,
  listClaimableOrders,
  attachClaimedOrders,
  orderMatchesContact,
  resolveVerifiedProvider,
} = require("../Services/orderClaims.js");
const {
  releaseExpiredReservations,
} = require("../Services/orders.js");
const { buyerTypeFor } = require("../Services/adminOrders.js");
const { FULFILLMENT_STATUS, PAYMENT_STATE } = require("../DataBase/models/enums.js");

test("normaliza correo y telefono para coincidencias", () => {
  assert.equal(normalizeEmail("  Compra@Ejemplo.COM "), "compra@ejemplo.com");
  assert.equal(normalizePhoneForMatch("+57 300 123 4567"), "573001234567");
  assert.equal(normalizePhoneForMatch("3001234567"), "573001234567");

  const candidates = phoneMatchCandidates("3001234567");
  assert.ok(candidates.includes("3001234567"));
  assert.ok(candidates.includes("573001234567"));

  assert.equal(orderMatchesContact({ email: "A@B.COM" }, "email", "a@b.com"), true);
  assert.equal(
    orderMatchesContact({ phone: "+57 300 123 4567" }, "phone", "3001234567"),
    true,
  );
  assert.equal(maskContact("email", "persona@dominio.com"), "p***@dominio.com");
  assert.equal(maskContact("phone", "+573001234567"), "***4567");
});

test("un token de sesion no es proveedor verificado por si solo", () => {
  assert.equal(resolveVerifiedProvider({ email: "a@b.com" }), null);
  assert.equal(resolveVerifiedProvider({ googleId: "g1" }), "google");
  assert.equal(
    resolveVerifiedProvider({ facebookId: "f1", emailVerifiedProvider: "facebook" }),
    "facebook",
  );
});

test("el hash del OTP no contiene el codigo en claro", () => {
  const id = crypto.randomUUID();
  const hash = hashCode(id, "123456");
  assert.equal(hash.length, 64);
  assert.equal(hash.includes("123456"), false);
  assert.notEqual(hash, hashCode(id, "654321"));
});

test("buyerType distingue registrado, invitado y afiliado", () => {
  assert.equal(buyerTypeFor({ userId: "u1", claimedAt: null }), "registered");
  assert.equal(buyerTypeFor({ userId: null, claimedAt: null }), "guest");
  assert.equal(
    buyerTypeFor({ userId: "u1", claimedAt: new Date() }),
    "claimed_guest",
  );
});

let dbError = null;

test.before(async () => {
  try {
    await sequelize.authenticate();
  } catch (error) {
    dbError = error;
  }
});

test.after(async () => {
  await sequelize.close().catch(() => {});
});

const skipIfNoDb = (t) => {
  if (dbError) {
    t.skip(`sin base de datos: ${dbError.message}`);
    return true;
  }
  return false;
};

const makeGuestOrder = async (stamp, suffix, extra = {}) => {
  const phone = extra.phone || "+573001234567";
  return Order.create({
    orderNumber: `CLAIM-${stamp}-${suffix}`,
    userId: null,
    recipientName: "Invitada Prueba",
    email: extra.email || `claim${stamp}@test.local`,
    phone,
    phoneNormalized: normalizePhoneForMatch(phone),
    address: "Calle 1 # 2-3",
    city: "Bogotá",
    department: "Cundinamarca",
    total: 50000,
    ...extra,
  });
};

test("startClaim responde generico y no crea OTP para un pedido inexistente", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const user = await Usuarios.create({
    username: `claimstart${stamp}`,
    email: `claimstart${stamp}@test.local`,
    password: "x",
  });

  try {
    const missing = await startClaim({
      userId: user.id,
      orderId: crypto.randomUUID(),
      channel: "email",
    });
    assert.equal(missing.ok, true);
    assert.ok(missing.challengeId);
    assert.equal(
      await OrderClaimOtp.count({ where: { userId: user.id } }),
      0,
    );
  } finally {
    await OrderClaimOtp.destroy({ where: { userId: user.id } });
    await Usuarios.destroy({ where: { id: user.id } });
  }
});

test("startClaim crea OTP hasheado, invalida el anterior y limita intentos", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const user = await Usuarios.create({
    username: `claimotp${stamp}`,
    email: `claimotp${stamp}@test.local`,
    password: "x",
  });
  const order = await makeGuestOrder(stamp, "OTP");
  const created = [];

  try {
    const first = await startClaim({
      userId: user.id,
      orderId: order.id,
      channel: "email",
    });
    assert.equal(first.ok, true);
    const firstRecord = await OrderClaimOtp.findByPk(first.challengeId);
    assert.ok(firstRecord);
    assert.equal(firstRecord.target, order.email);
    assert.equal(/^\d{6}$/.test(firstRecord.codeHash), false);
    assert.equal(firstRecord.expiresAt.getTime() > Date.now(), true);

    const second = await startClaim({
      userId: user.id,
      orderId: order.id,
      channel: "email",
    });
    created.push(second.challengeId);
    const refreshedFirst = await OrderClaimOtp.findByPk(first.challengeId);
    assert.ok(refreshedFirst.consumedAt, "el código anterior queda consumido");

    // Codigo incorrecto: incrementa intentos y no verifica.
    await assert.rejects(
      () =>
        verifyClaim({
          userId: user.id,
          challengeId: second.challengeId,
          code: "000000",
        }),
      (error) => error.status === 400,
    );
    const afterWrong = await OrderClaimOtp.findByPk(second.challengeId);
    assert.equal(afterWrong.attempts, 1);
    assert.equal(afterWrong.verifiedAt, null);
  } finally {
    await OrderClaimOtp.destroy({ where: { userId: user.id } });
    await Order.destroy({ where: { id: order.id } });
    await Usuarios.destroy({ where: { id: user.id } });
  }
});

test("verificar OTP lista pedidos coincidentes y afiliar es idempotente", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const email = `match${stamp}@test.local`;
  const user = await Usuarios.create({
    username: `claimmatch${stamp}`,
    email: `usermatch${stamp}@test.local`,
    password: "x",
  });
  const otherUser = await Usuarios.create({
    username: `claimother${stamp}`,
    email: `othermatch${stamp}@test.local`,
    password: "x",
  });
  const orderA = await makeGuestOrder(stamp, "A", { email });
  const orderB = await makeGuestOrder(stamp, "B", { email });
  const foreign = await makeGuestOrder(stamp, "C", {
    email: `foreign${stamp}@test.local`,
  });

  try {
    const otpId = crypto.randomUUID();
    const code = "482913";
    await OrderClaimOtp.create({
      id: otpId,
      userId: user.id,
      orderId: orderA.id,
      channel: "email",
      target: email,
      codeHash: hashCode(otpId, code),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    const verified = await verifyClaim({
      userId: user.id,
      challengeId: otpId,
      code,
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.method, "email_otp");
    assert.deepEqual(
      verified.orders.map((o) => o.id).sort(),
      [orderA.id, orderB.id].sort(),
    );

    // No se puede afiliar un pedido que no coincide con el contacto verificado.
    await assert.rejects(
      () =>
        attachClaimedOrders({
          userId: user.id,
          orderIds: [foreign.id],
          challengeId: otpId,
        }),
      (error) => error.status === 404,
    );

    const attached = await attachClaimedOrders({
      userId: user.id,
      orderIds: [orderA.id, orderB.id],
      challengeId: otpId,
    });
    assert.equal(attached.attached.length, 2);

    const refreshedA = await Order.findByPk(orderA.id);
    assert.equal(refreshedA.userId, user.id);
    assert.equal(refreshedA.claimMethod, "email_otp");
    assert.ok(refreshedA.claimedAt);
    // El snapshot no cambia.
    assert.equal(refreshedA.email, email);
    assert.equal(refreshedA.recipientName, "Invitada Prueba");

    const audits = await AuditLog.count({
      where: { entity: "order", entityId: orderA.id, action: "claimed" },
    });
    assert.equal(audits, 1);

    // Idempotente para el mismo usuario (no duplica auditoria).
    const again = await attachClaimedOrders({
      userId: user.id,
      orderIds: [orderA.id],
      challengeId: otpId,
    });
    assert.equal(again.alreadyOwned.includes(orderA.id), true);
    assert.equal(
      await AuditLog.count({
        where: { entity: "order", entityId: orderA.id, action: "claimed" },
      }),
      1,
    );

    // Otro usuario no puede apropiarse del pedido.
    const otherOtpId = crypto.randomUUID();
    await OrderClaimOtp.create({
      id: otherOtpId,
      userId: otherUser.id,
      channel: "email",
      target: email,
      codeHash: hashCode(otherOtpId, "111111"),
      verifiedAt: new Date(),
      consumedAt: new Date(),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await assert.rejects(
      () =>
        attachClaimedOrders({
          userId: otherUser.id,
          orderIds: [orderA.id],
          challengeId: otherOtpId,
        }),
      (error) => error.status === 409,
    );
  } finally {
    await AuditLog.destroy({ where: { entityId: [orderA.id, orderB.id] } });
    await OrderClaimOtp.destroy({
      where: { userId: [user.id, otherUser.id] },
    });
    await Order.destroy({
      where: { id: [orderA.id, orderB.id, foreign.id] },
    });
    await Usuarios.destroy({ where: { id: [user.id, otherUser.id] } });
  }
});

test("claimable por correo verificado de Google permite afiliar con confirmacion", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const email = `social${stamp}@test.local`;
  const user = await Usuarios.create({
    username: `claimgoogle${stamp}`,
    email,
    googleId: `google-${stamp}`,
    emailVerifiedProvider: "google",
    emailVerifiedAt: new Date(),
    password: "x",
  });
  const order = await makeGuestOrder(stamp, "SOCIAL", { email });

  try {
    const claimable = await listClaimableOrders({ userId: user.id });
    assert.equal(claimable.provider, "google");
    assert.equal(claimable.method, "google_email");
    assert.deepEqual(
      claimable.orders.map((o) => o.id),
      [order.id],
    );

    const attached = await attachClaimedOrders({
      userId: user.id,
      orderIds: [order.id],
    });
    assert.equal(attached.method, "google_email");
    const refreshed = await Order.findByPk(order.id);
    assert.equal(refreshed.userId, user.id);
    assert.equal(refreshed.claimMethod, "google_email");
  } finally {
    await AuditLog.destroy({ where: { entityId: order.id } });
    await OrderClaimOtp.destroy({ where: { userId: user.id } });
    await Order.destroy({ where: { id: order.id } });
    await Usuarios.destroy({ where: { id: user.id } });
  }
});

test("concurrencia de afiliacion: solo un usuario gana el pedido", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const email = `race${stamp}@test.local`;
  const userA = await Usuarios.create({
    username: `racea${stamp}`,
    email: `racea${stamp}@test.local`,
    password: "x",
  });
  const userB = await Usuarios.create({
    username: `raceb${stamp}`,
    email: `raceb${stamp}@test.local`,
    password: "x",
  });
  const order = await makeGuestOrder(stamp, "RACE", { email });
  const otps = [];

  try {
    for (const user of [userA, userB]) {
      const id = crypto.randomUUID();
      otps.push(id);
      await OrderClaimOtp.create({
        id,
        userId: user.id,
        channel: "email",
        target: email,
        codeHash: hashCode(id, "123456"),
        verifiedAt: new Date(),
        consumedAt: new Date(),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
    }

    const results = await Promise.allSettled([
      attachClaimedOrders({
        userId: userA.id,
        orderIds: [order.id],
        challengeId: otps[0],
      }),
      attachClaimedOrders({
        userId: userB.id,
        orderIds: [order.id],
        challengeId: otps[1],
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.status, 409);

    const refreshed = await Order.findByPk(order.id);
    assert.ok([userA.id, userB.id].includes(refreshed.userId));
  } finally {
    await AuditLog.destroy({ where: { entityId: order.id } });
    await OrderClaimOtp.destroy({
      where: { userId: [userA.id, userB.id] },
    });
    await Order.destroy({ where: { id: order.id } });
    await Usuarios.destroy({ where: { id: [userA.id, userB.id] } });
  }
});

test("expira pedidos Wompi impagos vencidos y respeta los recientes", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const oldDate = new Date(Date.now() - 45 * 60 * 1000);
  const recentDate = new Date();

  const expiredOrder = await Order.create({
    orderNumber: `EXP-${stamp}-OLD`,
    userId: null,
    paymentMethodCode: "wompi",
    fulfillmentStatus: FULFILLMENT_STATUS.PENDING_PAYMENT,
    paymentState: PAYMENT_STATE.UNPAID,
    recipientName: "Invitada Vencida",
    email: `expired${stamp}@test.local`,
    phone: "+573001234567",
    phoneNormalized: "573001234567",
    address: "Calle 1",
    city: "Bogotá",
    department: "Cundinamarca",
    createdAt: oldDate,
    updatedAt: oldDate,
  });
  const recentOrder = await Order.create({
    orderNumber: `EXP-${stamp}-NEW`,
    userId: null,
    paymentMethodCode: "wompi",
    fulfillmentStatus: FULFILLMENT_STATUS.PENDING_PAYMENT,
    paymentState: PAYMENT_STATE.UNPAID,
    recipientName: "Invitada Reciente",
    email: `recent${stamp}@test.local`,
    phone: "+573001234567",
    phoneNormalized: "573001234567",
    address: "Calle 2",
    city: "Bogotá",
    department: "Cundinamarca",
    createdAt: recentDate,
    updatedAt: recentDate,
  });

  try {
    await releaseExpiredReservations();

    const refreshedExpired = await Order.findByPk(expiredOrder.id);
    const refreshedRecent = await Order.findByPk(recentOrder.id);
    assert.equal(
      refreshedExpired.fulfillmentStatus,
      FULFILLMENT_STATUS.CANCELLED,
    );
    assert.ok(refreshedExpired.cancelledAt);
    assert.equal(
      refreshedRecent.fulfillmentStatus,
      FULFILLMENT_STATUS.PENDING_PAYMENT,
    );
  } finally {
    await Order.destroy({ where: { id: [expiredOrder.id, recentOrder.id] } });
  }
});
