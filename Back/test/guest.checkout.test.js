// Checkout invitado (Fase 1).
//
// Cubre la credencial de invitado, el acceso por pedido y la validacion del
// snapshot. Las pruebas con base real se saltan solas si no hay PostgreSQL.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const jwt = require("jsonwebtoken");

process.chdir(path.join(__dirname, ".."));

const {
  JWT_SECRET,
  JWT_ALGORITHM,
  JWT_ISSUER,
  JWT_AUDIENCE,
  FRONTEND_URLS,
} = require("../config.js");
const {
  GUEST_ORDER_COOKIE_NAME,
  GUEST_ORDER_AUDIENCE,
  MAX_GUEST_ORDERS,
  signGuestOrderToken,
  readGuestOrderIdsFromToken,
  readGuestOrderIds,
  setGuestOrderCookie,
  getOrderAccessFromRequest,
} = require("../Services/guestOrderAccess.js");
const {
  requireTrustedOrigin,
} = require("../Middlewares/requireTrustedOrigin.js");
const {
  sequelize,
  Order,
  Usuarios,
} = require("../DataBase/models/index.js");
const {
  getOrderForAccess,
  findAccessibleOrder,
  validateShipping,
} = require("../Services/orders.js");

const ORDER_A = "11111111-1111-4111-8111-111111111111";
const ORDER_B = "22222222-2222-4222-8222-222222222222";

test("la credencial de invitado guarda varios pedidos sin duplicados", () => {
  const token = signGuestOrderToken([ORDER_A, ORDER_B, ORDER_A]);
  assert.deepEqual(readGuestOrderIdsFromToken(token), [ORDER_A, ORDER_B]);
});

test("la credencial de invitado limita la cantidad de pedidos", () => {
  const ids = Array.from(
    { length: MAX_GUEST_ORDERS + 5 },
    (_, index) =>
      `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  );
  const token = signGuestOrderToken(ids);
  const result = readGuestOrderIdsFromToken(token);
  assert.equal(result.length, MAX_GUEST_ORDERS);
  assert.equal(result[0], ids[5]);
  assert.equal(result.at(-1), ids.at(-1));
});

test("una credencial manipulada o vencida no autoriza nada", () => {
  const token = signGuestOrderToken([ORDER_A]);
  assert.deepEqual(readGuestOrderIdsFromToken(`${token}x`), []);

  const expired = jwt.sign(
    { typ: "guest_order", oids: [ORDER_A] },
    JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: GUEST_ORDER_AUDIENCE,
      expiresIn: -10,
    },
  );
  assert.deepEqual(readGuestOrderIdsFromToken(expired), []);
});

test("un token de sesion no sirve como credencial de invitado", () => {
  const sessionToken = jwt.sign({ id: ORDER_A }, JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: "5m",
  });
  assert.deepEqual(readGuestOrderIdsFromToken(sessionToken), []);
});

test("la cookie de invitado acumula pedidos y no pierde los anteriores", () => {
  let cookieValue = null;
  const res = {
    cookie: (name, value) => {
      assert.equal(name, GUEST_ORDER_COOKIE_NAME);
      cookieValue = value;
    },
  };

  const firstReq = { cookies: {} };
  setGuestOrderCookie(firstReq, res, ORDER_A);

  const secondReq = { cookies: { [GUEST_ORDER_COOKIE_NAME]: cookieValue } };
  setGuestOrderCookie(secondReq, res, ORDER_B);

  assert.deepEqual(
    readGuestOrderIds({ cookies: { [GUEST_ORDER_COOKIE_NAME]: cookieValue } }),
    [ORDER_A, ORDER_B],
  );
});

test("la sesion manda sobre la cookie de invitado al resolver el acceso", () => {
  const token = signGuestOrderToken([ORDER_A]);
  const access = getOrderAccessFromRequest({
    user: { id: "usuario-1" },
    cookies: { [GUEST_ORDER_COOKIE_NAME]: token },
  });
  assert.deepEqual(access, { userId: "usuario-1" });

  const guestAccess = getOrderAccessFromRequest({
    cookies: { [GUEST_ORDER_COOKIE_NAME]: token },
  });
  assert.deepEqual(guestAccess, { guestOrderIds: [ORDER_A] });
});

test("la cookie de invitado exige CSRF en mutaciones", () => {
  const token = signGuestOrderToken([ORDER_A]);
  const origin = FRONTEND_URLS[0] || "http://localhost:3001";
  const baseReq = {
    method: "POST",
    cookies: { [GUEST_ORDER_COOKIE_NAME]: token },
    headers: { origin },
    get: (name) => (name === "origin" ? origin : undefined),
  };

  let status = null;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json() {
      return this;
    },
  };

  let nextCalled = false;
  requireTrustedOrigin(baseReq, res, () => {
    nextCalled = true;
  });
  assert.equal(status, 403);
  assert.equal(nextCalled, false);

  const withHeader = {
    ...baseReq,
    get: (name) => {
      if (name === "origin") return origin;
      if (name === "x-upbuy-csrf") return "1";
      return undefined;
    },
  };
  requireTrustedOrigin(withHeader, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test("el snapshot de invitado exige los datos de entrega y conserva la referencia", () => {
  const base = {
    recipientName: "Compradora Invitada",
    email: "INVITADA@EXAMPLE.COM",
    phone: "+573001234567",
    address: "Calle 10 # 20-30",
    city: "Bogotá",
    department: "Cundinamarca",
    reference: "Torre 2, apto 501",
  };

  const clean = validateShipping(base);
  assert.equal(clean.email, "invitada@example.com");
  assert.equal(clean.reference, "Torre 2, apto 501");

  for (const field of [
    "recipientName",
    "email",
    "phone",
    "address",
    "city",
    "department",
  ]) {
    assert.throws(
      () => validateShipping({ ...base, [field]: "" }),
      (error) => error.status === 400,
    );
  }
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

test("un invitado solo accede a los pedidos de su credencial", async (t) => {
  if (skipIfNoDb(t)) return;

  const stamp = Date.now();
  const owner = await Usuarios.create({
    username: `guestowner${stamp}`,
    email: `guestowner${stamp}@test.local`,
    password: "x",
  });

  const guestOrder = await Order.create({
    orderNumber: `GUEST-${stamp}-A`,
    userId: null,
    recipientName: "Invitada Prueba",
    email: `guest${stamp}@test.local`,
    phone: "+573001234567",
    address: "Calle 1 # 2-3",
    city: "Bogotá",
    department: "Cundinamarca",
  });
  const otherGuestOrder = await Order.create({
    orderNumber: `GUEST-${stamp}-B`,
    userId: null,
    recipientName: "Otro Invitado",
    email: `other${stamp}@test.local`,
    phone: "+573007654321",
    address: "Calle 4 # 5-6",
    city: "Medellín",
    department: "Antioquia",
  });
  const ownedOrder = await Order.create({
    orderNumber: `OWNED-${stamp}`,
    userId: owner.id,
    recipientName: "Compradora Registrada",
    email: `owned${stamp}@test.local`,
    phone: "+573001112233",
  });

  try {
    const guestAccess = { guestOrderIds: [guestOrder.id] };

    const detail = await getOrderForAccess({
      orderId: guestOrder.id,
      access: guestAccess,
    });
    assert.equal(detail.id, guestOrder.id);
    assert.equal(detail.canCancel, false);

    await assert.rejects(
      () =>
        getOrderForAccess({
          orderId: otherGuestOrder.id,
          access: guestAccess,
        }),
      (error) => error.status === 404,
    );

    await assert.rejects(
      () =>
        getOrderForAccess({
          orderId: ownedOrder.id,
          access: guestAccess,
        }),
      (error) => error.status === 404,
    );

    await assert.rejects(
      () =>
        findAccessibleOrder({
          orderId: guestOrder.id,
          access: { guestOrderIds: [otherGuestOrder.id] },
        }),
      (error) => error.status === 404,
    );

    const ownDetail = await getOrderForAccess({
      orderId: ownedOrder.id,
      access: { userId: owner.id },
    });
    assert.equal(ownDetail.id, ownedOrder.id);
    assert.equal(ownDetail.canCancel, true);

    await assert.rejects(
      () =>
        getOrderForAccess({
          orderId: guestOrder.id,
          access: { userId: owner.id },
        }),
      (error) => error.status === 404,
    );
  } finally {
    await Order.destroy({
      where: { id: [guestOrder.id, otherGuestOrder.id, ownedOrder.id] },
    });
    await Usuarios.destroy({ where: { id: owner.id } });
  }
});
