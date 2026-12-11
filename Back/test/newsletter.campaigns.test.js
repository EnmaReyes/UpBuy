// Fase 2 del boletin: suscriptores dentro del motor de campanas.
//
// Cubre:
//   - audiencia combinada (usuarios + boletin) con deduplicacion por correo;
//   - segmento exclusivo "newsletter";
//   - destinatarios con subscriberId y userId NULL;
//   - revalidacion del consentimiento al reclamar el lote;
//   - envio con variables neutras y baja del boletin;
//   - listado y CSV del panel admin.
//
// Sin base de datos los tests se saltan solos. El envio por Gmail se mockea.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

process.chdir(path.join(__dirname, ".."));

process.env.GOOGLE_MAIL_CLIENT_ID =
  process.env.GOOGLE_MAIL_CLIENT_ID || "test-client";
process.env.GOOGLE_MAIL_CLIENT_SECRET =
  process.env.GOOGLE_MAIL_CLIENT_SECRET || "test-secret";
process.env.GOOGLE_MAIL_REFRESH_TOKEN =
  process.env.GOOGLE_MAIL_REFRESH_TOKEN || "test-refresh-token";

const { Op } = require("sequelize");
const {
  sequelize,
  Usuarios,
  Campaign,
  CampaignRecipient,
  NewsletterSubscriber,
} = require("../DataBase/models/index.js");
const {
  ensureCampaignSchema,
} = require("../DataBase/ensureCampaignSchema.js");
const {
  ensureNewsletterSchema,
} = require("../DataBase/ensureNewsletterSchema.js");
const {
  createCampaign,
  claimBatch,
  markExcluded,
  sendBatchForCampaign,
  variablesForRecipient,
  unsubscribeUrlForRecipient,
  unsubscribeByToken: campaignUnsubscribeByToken,
  unsubscribeTokenFor: campaignUnsubscribeTokenFor,
} = require("../Services/campaigns/campaignService.js");
const {
  resolveEmailAudience,
  previewAudience,
  SEGMENTS,
} = require("../Services/consent.js");
const {
  listNewsletterSubscribers,
  newsletterSubscribersCsv,
  confirmNewsletter,
  confirmationTokenFor,
  unsubscribeFromNewsletter: newsletterUnsubscribeByToken,
  unsubscribeTokenFor: newsletterUnsubscribeTokenFor,
} = require("../Services/newsletter.service.js");
const gmail = require("../Services/gmail.js");

let dbError = null;
const sent = [];
const created = { users: [], campaigns: [], subscribers: [] };

const mailMock = async (payload) => {
  sent.push(payload);
  return { id: "test-message" };
};

test.before(async () => {
  gmail.sendEmail = mailMock;

  try {
    await sequelize.authenticate();
    await ensureNewsletterSchema();
    await ensureCampaignSchema();
  } catch (error) {
    dbError = error;
  }
});

test.afterEach(async () => {
  sent.length = 0;

  if (dbError) return;

  if (created.campaigns.length > 0) {
    await CampaignRecipient.destroy({
      where: { campaignId: created.campaigns },
    }).catch(() => {});
    await Campaign.destroy({ where: { id: created.campaigns } }).catch(
      () => {},
    );
    created.campaigns.length = 0;
  }

  if (created.subscribers.length > 0) {
    await NewsletterSubscriber.destroy({
      where: { id: created.subscribers },
    }).catch(() => {});
    created.subscribers.length = 0;
  }

  if (created.users.length > 0) {
    await Usuarios.destroy({ where: { id: created.users } }).catch(() => {});
    created.users.length = 0;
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

const uniqueEmail = (prefix = "news-camp") =>
  `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e9)}@test.local`;

const makeUser = async (overrides = {}) => {
  const user = await Usuarios.create({
    username: `news${Math.floor(Math.random() * 1e9)}`,
    email: overrides.email || uniqueEmail("user"),
    password: "no-importa",
    marketingOptIn: true,
    marketingOptInAt: new Date(),
    ...overrides,
  });
  created.users.push(user.id);
  return user;
};

const makeSubscriber = async ({ status = "active", email } = {}) => {
  const subscriber = await NewsletterSubscriber.create({
    email: email || uniqueEmail("sub"),
    status,
    source: "test",
    consentAt: new Date(),
    confirmedAt: status === "active" ? new Date() : null,
    unsubscribedAt: status === "unsubscribed" ? new Date() : null,
  });
  created.subscribers.push(subscriber.id);
  return subscriber;
};

const makeCreator = () => makeUser({ role: "admin", admin: true });

const createEmailCampaign = async ({ adminId, segment, body = "Hola {{nombre}}" }) => {
  const campaign = await createCampaign({
    adminId,
    subject: `Fase 2 ${Date.now()}`,
    body,
    segment,
  });
  created.campaigns.push(campaign.id);
  return campaign;
};

test("la audiencia combina usuarios y boletin y deduplica por correo", async (t) => {
  if (skipIfNoDb(t)) return;

  const sharedEmail = uniqueEmail("shared");
  const user = await makeUser({ email: sharedEmail });
  const active = await makeSubscriber();
  const pending = await makeSubscriber({ status: "pending" });
  const unsubscribed = await makeSubscriber({ status: "unsubscribed" });
  const sharedSubscriber = await makeSubscriber({ email: sharedEmail });

  const audience = await resolveEmailAudience(SEGMENTS.todos);
  const byEmail = new Map(audience.map((row) => [row.email.toLowerCase(), row]));

  assert.ok(byEmail.has(user.email.toLowerCase()));
  assert.ok(byEmail.has(active.email.toLowerCase()));
  assert.ok(byEmail.has(sharedEmail.toLowerCase()));
  assert.ok(!byEmail.has(pending.email.toLowerCase()));
  assert.ok(!byEmail.has(unsubscribed.email.toLowerCase()));

  // El correo compartido se resuelve como usuario (prioridad 1), no como
  // suscriptor, para no enviar dos veces al mismo buzon.
  const shared = byEmail.get(sharedEmail.toLowerCase());
  assert.equal(shared.userId, user.id);
  assert.equal(shared.subscriberId, null);
  assert.ok(sharedSubscriber.id);
});

test("el segmento newsletter solo incluye suscriptores activos", async (t) => {
  if (skipIfNoDb(t)) return;

  await makeUser();
  const active = await makeSubscriber();
  const pending = await makeSubscriber({ status: "pending" });
  const unsubscribed = await makeSubscriber({ status: "unsubscribed" });

  const audience = await resolveEmailAudience(SEGMENTS.newsletter);
  const emails = audience.map((row) => row.email.toLowerCase());

  assert.ok(emails.includes(active.email.toLowerCase()));
  assert.ok(!emails.includes(pending.email.toLowerCase()));
  assert.ok(!emails.includes(unsubscribed.email.toLowerCase()));
  assert.ok(audience.every((row) => row.userId === null && row.subscriberId));
});

test("createCampaign congela al suscriptor con subscriberId y userId NULL", async (t) => {
  if (skipIfNoDb(t)) return;

  const admin = await makeCreator();
  const subscriber = await makeSubscriber();

  const campaign = await createEmailCampaign({
    adminId: admin.id,
    segment: SEGMENTS.newsletter,
  });

  const row = await CampaignRecipient.findOne({
    where: { campaignId: campaign.id, subscriberId: subscriber.id },
  });

  assert.ok(row);
  assert.equal(row.userId, null);
  assert.equal(row.subscriberId, subscriber.id);
  assert.equal(row.email, subscriber.email);
  assert.equal(row.status, "pending");
});

test("claimBatch revalida el consentimiento del suscriptor", async (t) => {
  if (skipIfNoDb(t)) return;

  const admin = await makeCreator();
  const active = await makeSubscriber();
  const lateUnsubscribe = await makeSubscriber();

  const campaign = await createEmailCampaign({
    adminId: admin.id,
    segment: SEGMENTS.newsletter,
  });

  // Aisla la prueba: cualquier otro suscriptor real queda fuera del lote.
  await CampaignRecipient.update(
    { status: "excluded" },
    {
      where: {
        campaignId: campaign.id,
        subscriberId: { [Op.notIn]: [active.id, lateUnsubscribe.id] },
      },
    },
  );

  // Una baja justo antes del envio debe excluirse, no reclamarse.
  await lateUnsubscribe.update({
    status: "unsubscribed",
    unsubscribedAt: new Date(),
  });

  const excluded = await markExcluded(campaign.id);
  assert.ok(excluded >= 1);

  const claimed = await claimBatch(campaign.id);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].subscriberId, active.id);
  assert.equal(claimed[0].userId, null);

  const excludedRow = await CampaignRecipient.findOne({
    where: {
      campaignId: campaign.id,
      subscriberId: lateUnsubscribe.id,
    },
  });
  assert.equal(excludedRow.status, "excluded");
});

test("el envio a un suscriptor usa variables neutras y la baja del boletin", async (t) => {
  if (skipIfNoDb(t)) return;

  const admin = await makeCreator();
  const subscriber = await makeSubscriber();

  const campaign = await createEmailCampaign({
    adminId: admin.id,
    segment: SEGMENTS.newsletter,
    body: "Hola {{nombre}}, tu ultimo pedido es {{ultimoPedido}}",
  });

  await CampaignRecipient.update(
    { status: "excluded" },
    {
      where: {
        campaignId: campaign.id,
        subscriberId: { [Op.ne]: subscriber.id },
      },
    },
  );

  const values = await variablesForRecipient({
    userId: null,
    subscriberId: subscriber.id,
  });
  assert.deepEqual(values, { nombre: "cliente", ultimoPedido: "", ciudad: "" });

  const unsubscribeUrl = unsubscribeUrlForRecipient({
    userId: null,
    subscriberId: subscriber.id,
  });
  assert.match(unsubscribeUrl, /\/api\/newsletter\/unsubscribe\?token=/);

  const result = await sendBatchForCampaign({
    campaign,
    refreshToken: "test-refresh-token",
  });

  assert.equal(result.sent, 1);
  assert.equal(result.done, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, subscriber.email);
  assert.match(sent[0].html, /newsletter\/unsubscribe\?token=/);

  const row = await CampaignRecipient.findOne({
    where: { campaignId: campaign.id, subscriberId: subscriber.id },
  });
  assert.equal(row.status, "sent");
  assert.ok(row.sentAt);
});

test("previewAudience informa conteo y origen del boletin", async (t) => {
  if (skipIfNoDb(t)) return;

  const subscriber = await makeSubscriber();

  const preview = await previewAudience(SEGMENTS.newsletter);
  assert.equal(preview.segment, SEGMENTS.newsletter);
  assert.ok(preview.count >= 1);

  const sample = preview.sample.find(
    (row) => row.email.toLowerCase() === subscriber.email.toLowerCase(),
  );
  assert.ok(sample);
  assert.equal(sample.source, "boletin");
});

test("el panel lista por estado y exporta un CSV con encabezado", async (t) => {
  if (skipIfNoDb(t)) return;

  const active = await makeSubscriber();
  const pending = await makeSubscriber({ status: "pending" });
  const token = uniqueEmail("panel");

  const result = await listNewsletterSubscribers({
    status: "active",
    q: token,
    limit: 10,
    offset: 0,
  });

  assert.equal(result.total, 0);
  assert.ok(result.counts.active >= 1);
  assert.ok(result.counts.pending >= 1);
  assert.ok(result.counts.total >= 2);
  assert.ok(active.id);
  assert.ok(pending.id);

  const csv = await newsletterSubscribersCsv({ q: active.email });
  assert.match(csv, /^email,estado,origen,consentimiento,confirmado,baja/);
  assert.match(csv, new RegExp(active.email.replace(/[.+]/g, "\\$&")));
});

test("la baja de campanas apaga el mismo correo en el boletin", async (t) => {
  if (skipIfNoDb(t)) return;

  const email = uniqueEmail("sync-unsub");
  const user = await makeUser({ email });
  const subscriber = await makeSubscriber({ email });

  await campaignUnsubscribeByToken(campaignUnsubscribeTokenFor(user.id));

  const after = await NewsletterSubscriber.findByPk(subscriber.id);
  assert.equal(after.status, "unsubscribed");
  assert.ok(after.unsubscribedAt);
});

test("la baja del boletin apaga el opt-in de la cuenta con el mismo correo", async (t) => {
  if (skipIfNoDb(t)) return;

  const email = uniqueEmail("sync-news");
  const user = await makeUser({ email });
  const subscriber = await makeSubscriber({ email });

  await newsletterUnsubscribeByToken(
    newsletterUnsubscribeTokenFor(subscriber),
  );

  const after = await Usuarios.findByPk(user.id);
  assert.equal(after.marketingOptIn, false);
  assert.ok(after.unsubscribedAt);
});

test("confirmar el boletin reactiva el opt-in de una cuenta dada de baja", async (t) => {
  if (skipIfNoDb(t)) return;

  const email = uniqueEmail("sync-confirm");
  const user = await makeUser({
    email,
    marketingOptIn: false,
    marketingOptInAt: null,
    unsubscribedAt: new Date(),
  });
  const subscriber = await makeSubscriber({ email, status: "pending" });

  await confirmNewsletter(confirmationTokenFor(subscriber));

  const after = await Usuarios.findByPk(user.id);
  assert.equal(after.unsubscribedAt, null);
  assert.equal(after.marketingOptIn, true);
  assert.ok(after.marketingOptInAt);
});