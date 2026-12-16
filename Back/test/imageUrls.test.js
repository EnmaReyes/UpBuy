const test = require("node:test");
const assert = require("node:assert/strict");

const {
  extractDriveFileId,
  driveImageUrl,
  driveThumbnailUrl,
  normalizeImageUrl,
  verifyImageUrl,
} = require("../Utils/imageUrls.js");

// URL real que fallaba en produccion (Nike An12): pertenece a la sesion
// `/u/0` del admin y sin cookies de Google devuelve HTML, no una imagen.
const SESSION_URL =
  "https://lh3.google.com/u/0/d/1jlaC46L7P5HgJ8XRZfo0WfbbnbINh-Ir=w1920-h912-iv1?auditContext=prefetch";
const FILE_ID = "1jlaC46L7P5HgJ8XRZfo0WfbbnbINh-Ir";
const CANONICAL = `https://lh3.googleusercontent.com/d/${FILE_ID}=w1600`;

test("extrae el id de las distintas variantes de enlaces de Google Drive", () => {
  const urls = [
    SESSION_URL,
    `https://lh3.googleusercontent.com/d/${FILE_ID}=w958-h912-iv2?auditContext=forDisplay`,
    `https://drive.google.com/file/d/${FILE_ID}/view?usp=sharing`,
    `https://drive.google.com/open?id=${FILE_ID}`,
    `https://drive.google.com/uc?export=view&id=${FILE_ID}`,
    `https://drive.google.com/thumbnail?id=${FILE_ID}&sz=w1600`,
    `https://drive.usercontent.google.com/download?id=${FILE_ID}&export=download`,
  ];
  for (const url of urls) {
    assert.equal(extractDriveFileId(url), FILE_ID, url);
  }
});

test("normaliza cualquier enlace de Drive a la URL publica estable", () => {
  assert.equal(normalizeImageUrl(SESSION_URL), CANONICAL);
  assert.equal(
    normalizeImageUrl(
      `https://lh3.googleusercontent.com/d/${FILE_ID}=w958-h912-iv2?auditContext=forDisplay`,
    ),
    CANONICAL,
  );
  assert.equal(
    normalizeImageUrl(`https://drive.google.com/file/d/${FILE_ID}/view`),
    CANONICAL,
  );
  assert.equal(
    normalizeImageUrl(`https://drive.google.com/open?id=${FILE_ID}`),
    CANONICAL,
  );
});

test("respeta el ancho pedido y expone la URL de respaldo", () => {
  assert.equal(driveImageUrl(FILE_ID, 800), `https://lh3.googleusercontent.com/d/${FILE_ID}=w800`);
  assert.equal(
    driveThumbnailUrl(FILE_ID, 800),
    `https://drive.google.com/thumbnail?id=${FILE_ID}&sz=w800`,
  );
  assert.equal(
    normalizeImageUrl(SESSION_URL, 1200),
    `https://lh3.googleusercontent.com/d/${FILE_ID}=w1200`,
  );
});

test("deja intactas las URLs de otros hosts", () => {
  const cloudfront =
    "https://d39ru7awumhhs2.cloudfront.net/colombia/products/1618647/1738937660Imagen%20de%20WhatsApp.jpg";
  const master = "https://cdn.bemaster.com/mastershop/media/images/products/productImage-1.jpeg";
  assert.equal(normalizeImageUrl(cloudfront), cloudfront);
  assert.equal(normalizeImageUrl(`  ${master}  `), master);
  assert.equal(normalizeImageUrl(""), "");
  assert.equal(normalizeImageUrl(null), "");
});

test("no reescribe enlaces inseguros ni hosts que solo se parecen a Drive", () => {
  assert.equal(
    normalizeImageUrl(`http://lh3.google.com/u/0/d/${FILE_ID}=w1920-h912-iv1`),
    `http://lh3.google.com/u/0/d/${FILE_ID}=w1920-h912-iv1`,
  );
  assert.equal(
    normalizeImageUrl(`https://example.com/d/${FILE_ID}`),
    `https://example.com/d/${FILE_ID}`,
  );
  assert.equal(extractDriveFileId("https://drive.google.com/drive/folders/abc"), null);
});

const fakeResponse = ({ status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {
    get: (name) => headers[String(name).toLowerCase()] ?? null,
  },
  body: { cancel: async () => {} },
});

test("verifyImageUrl acepta una imagen publica y consulta la URL normalizada", async () => {
  let requested = null;
  const result = await verifyImageUrl(SESSION_URL, {
    fetchImpl: async (url) => {
      requested = url;
      return fakeResponse({
        headers: { "content-type": "image/jpeg", "content-length": "241953" },
      });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(requested, CANONICAL);
});

test("verifyImageUrl rechaza HTML, errores HTTP y archivos gigantes", async () => {
  const html = await verifyImageUrl(SESSION_URL, {
    fetchImpl: async () =>
      fakeResponse({ headers: { "content-type": "text/html; charset=utf-8" } }),
  });
  assert.deepEqual(
    { ok: html.ok, reason: html.reason },
    { ok: false, reason: "not_image" },
  );

  const forbidden = await verifyImageUrl(SESSION_URL, {
    fetchImpl: async () => fakeResponse({ status: 403 }),
  });
  assert.deepEqual(
    { ok: forbidden.ok, reason: forbidden.reason },
    { ok: false, reason: "http_403" },
  );

  const huge = await verifyImageUrl(SESSION_URL, {
    fetchImpl: async () =>
      fakeResponse({
        headers: {
          "content-type": "image/jpeg",
          "content-length": String(30 * 1024 * 1024),
        },
      }),
  });
  assert.deepEqual(
    { ok: huge.ok, reason: huge.reason },
    { ok: false, reason: "too_large" },
  );
});

test("verifyImageUrl distingue error de red y timeout", async () => {
  const network = await verifyImageUrl(SESSION_URL, {
    fetchImpl: async () => {
      throw new Error("socket hang up");
    },
  });
  assert.deepEqual(
    { ok: network.ok, reason: network.reason },
    { ok: false, reason: "network" },
  );

  const timeout = await verifyImageUrl(SESSION_URL, {
    timeoutMs: 10,
    fetchImpl: (url, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      }),
  });
  assert.deepEqual(
    { ok: timeout.ok, reason: timeout.reason },
    { ok: false, reason: "timeout" },
  );
});
