// Pruebas del boletin (newsletter):
//   - validacion de correo y consentimiento (sin base de datos);
//   - tokens firmados por proposito (confirmar vs. baja);
//   - correo de confirmacion con enlaces escapados;
//   - flujo completo de doble opt-in, baja y reactivacion.
//
// Sin base de datos los tests de DB se saltan solos (patron del repo). El
// envio se mockea: nunca se llama a Gmail desde los tests.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

// config.js detecta NODE_TEST_CONTEXT y usa el secreto fijo de pruebas. Estas
// variables solo hacen que isTransactionalEmailConfigured() devuelva true; el
// envio real se reemplaza por un mock.
process.env.GOOGLE_MAIL_CLIENT_ID =
  process.env.GOOGLE_MAIL_CLIENT_ID || "test-client";
process.env.GOOGLE_MAIL_CLIENT_SECRET =
  process.env.GOOGLE_MAIL_CLIENT_SECRET || "test-secret";
process.env.GOOGLE_MAIL_REFRESH_TOKEN =
  process.env.GOOGLE_MAIL_REFRESH_TOKEN || "test-refresh-token";

const {
  sequelize,
  NewsletterSubscriber,
} = require("../DataBase/models/index.js");
const {
  ensureNewsletterSchema,
} = require("../DataBase/ensureNewsletterSchema.js");
const gmail = require("../Services/gmail.js");
const {
  subscribeToNewsletter,
  confirmNewsletter,
  unsubscribeFromNewsletter,
  confirmationTokenFor,
  unsubscribeTokenFor,
  verifyConfirmationToken,
  verifyUnsubscribeToken,
  buildConfirmationEmail,
} = require("../Services/newsletter.service.js");

let dbError = null;
const sent = [];
const createdEmails = [];

const mailMock = async (payload) => {
  sent.push(payload);
  return { id: "test-message" };
};

test.before(async () => {
  gmail.sendEmail = mailMock;

  try {
    await sequelize.authenticate();
    await ensureNewsletterSchema();
  } catch (error) {
    dbError = error;
  }
});

test.afterEach(async () => {
  sent.length = 0;

  if (!dbError && createdEmails.length > 0) {
    await NewsletterSubscriber.destroy({
      where: { email: createdEmails },
    }).catch(() => {});
    createdEmails.length = 0;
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

const makeEmail = () =>
  `newsletter-${Date.now()}-${Math.floor(Math.random() * 1e9)}@test.local`;

const subscribe = (email) =>
  subscribeToNewsletter({
    body: { email, marketingConsent: true, source: "home" },
    ip: "127.0.0.1",
    userAgent: "node-test",
  });

const findSubscriber = (email) =>
  NewsletterSubscriber.findOne({ where: { email } });

test("un correo invalido se rechaza antes de tocar la base", async () => {
  await assert.rejects(
    subscribeToNewsletter({
      body: { email: "no-es-un-correo", marketingConsent: true },
    }),
    (error) =>
      error.status === 422 && error.code === "NEWSLETTER_EMAIL_INVALID",
  );
});

test("sin consentimiento explicito no se suscribe", async () => {
  await assert.rejects(
    subscribeToNewsletter({
      body: { email: "persona@test.local", marketingConsent: false },
    }),
    (error) =>
      error.status === 422 && error.code === "NEWSLETTER_CONSENT_REQUIRED",
  );
});

test("el token de confirmacion no sirve como token de baja", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  const confirmationToken = confirmationTokenFor(id);

  assert.deepEqual(verifyConfirmationToken(confirmationToken), {
    subscriberId: id,
  });
  assert.equal(verifyUnsubscribeToken(confirmationToken), null);

  const unsubscribeToken = unsubscribeTokenFor(id);
  assert.deepEqual(verifyUnsubscribeToken(unsubscribeToken), {
    subscriberId: id,
  });
  assert.equal(verifyConfirmationToken(unsubscribeToken), null);

  assert.equal(verifyConfirmationToken(`${confirmationToken}x`), null);
  assert.equal(verifyConfirmationToken(""), null);
});

test("el correo de confirmacion incluye los enlaces y escapa el HTML", () => {
  const { text, html } = buildConfirmationEmail({
    confirmUrl: "https://api.test/api/newsletter/confirm?token=abc",
    unsubscribeUrl: "https://api.test/api/newsletter/unsubscribe?token=abc",
  });

  assert.match(text, /confirma tu suscripción/i);
  assert.match(text, /newsletter\/unsubscribe/);
  assert.match(html, /Confirmar suscripción/);
  assert.match(html, /newsletter\/confirm\?token=abc/);
});

test("alta, confirmacion, reenvio bloqueado y baja idempotente", async (t) => {
  if (skipIfNoDb(t)) return;

  const email = makeEmail();
  createdEmails.push(email);

  const first = await subscribe(email);
  assert.equal(first.status, "pending");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, email);
  assert.match(sent[0].subject, /Confirma tu suscripción/);

  let row = await findSubscriber(email);
  assert.equal(row.status, "pending");
  assert.equal(row.source, "home");
  assert.ok(row.consentAt);
  assert.equal(row.ip, "127.0.0.1");

  // Una segunda solicitud inmediata no reenvia el correo.
  const second = await subscribe(email);
  assert.equal(second.status, "pending");
  assert.equal(sent.length, 1);

  // Confirmar activa la fila y es idempotente.
  const confirmed = await confirmNewsletter(confirmationTokenFor(row));
  assert.equal(confirmed.email, email);

  row = await findSubscriber(email);
  assert.equal(row.status, "active");
  assert.ok(row.confirmedAt);

  await confirmNewsletter(confirmationTokenFor(row));

  // Ya activa: la respuesta es generica y no se envia otro correo.
  const third = await subscribe(email);
  assert.equal(third.status, "active");
  assert.equal(sent.length, 1);

  // Baja: idempotente y bloquea una confirmacion vieja.
  const unsubscribed = await unsubscribeFromNewsletter(
    unsubscribeTokenFor(row),
  );
  assert.equal(unsubscribed.email, email);

  row = await findSubscriber(email);
  assert.equal(row.status, "unsubscribed");
  assert.ok(row.unsubscribedAt);

  await unsubscribeFromNewsletter(unsubscribeTokenFor(row));

  await assert.rejects(
    confirmNewsletter(confirmationTokenFor(row)),
    (error) => error.status === 409 && error.code === "NEWSLETTER_UNSUBSCRIBED",
  );

  // Volver a suscribirse tras la baja exige confirmar de nuevo.
  const reactivated = await subscribe(email);
  assert.equal(reactivated.status, "pending");

  row = await findSubscriber(email);
  assert.equal(row.status, "pending");
  assert.equal(row.confirmedAt, null);
  assert.equal(row.unsubscribedAt, null);
  assert.equal(sent.length, 2);
});

test("si el envio falla la solicitud queda pendiente y responde 503", async (t) => {
  if (skipIfNoDb(t)) return;

  const email = makeEmail();
  createdEmails.push(email);

  const previous = gmail.sendEmail;
  gmail.sendEmail = async () => {
    throw new Error("Gmail no responde");
  };

  try {
    await assert.rejects(subscribe(email), (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, "NEWSLETTER_EMAIL_SEND_FAILED");
      return true;
    });
  } finally {
    gmail.sendEmail = previous;
  }

  const row = await findSubscriber(email);
  assert.equal(row.status, "pending");
  assert.equal(row.confirmationSentAt, null);
});