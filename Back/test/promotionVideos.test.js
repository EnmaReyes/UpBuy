const test = require("node:test");
const assert = require("node:assert/strict");

const {
  MAX_PROMOTION_VIDEOS,
  isAllowedVideoUrl,
  normalizePromotionVideos,
} = require("../Utils/promotionVideos.js");

const DRIVE = "https://drive.google.com/file/d/abc123/view";
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const SHORT = "https://youtube.com/shorts/dQw4w9WgXcQ";
const YOUTU_BE = "https://youtu.be/dQw4w9WgXcQ";

test("acepta enlaces https de Drive y YouTube", () => {
  assert.equal(isAllowedVideoUrl(DRIVE), true);
  assert.equal(isAllowedVideoUrl(YOUTUBE), true);
  assert.equal(isAllowedVideoUrl(SHORT), true);
  assert.equal(isAllowedVideoUrl(YOUTU_BE), true);
  assert.equal(isAllowedVideoUrl("https://youtube-nocookie.com/embed/x"), true);
});

test("rechaza hosts no permitidos y protocolos inseguros", () => {
  assert.equal(isAllowedVideoUrl("https://example.com/video"), false);
  assert.equal(isAllowedVideoUrl("http://youtube.com/watch?v=x"), false);
  assert.equal(isAllowedVideoUrl("javascript:alert(1)"), false);
  assert.equal(isAllowedVideoUrl(""), false);
});

test("normaliza, quita vacios y deduplica conservando el orden", () => {
  assert.deepEqual(
    normalizePromotionVideos([DRIVE, YOUTUBE, DRIVE, "", null, "  "]),
    [DRIVE, YOUTUBE],
  );
});

test("limita a 5 videos", () => {
  const six = Array.from(
    { length: 6 },
    (_, index) => `https://youtu.be/video0000${index}`,
  );
  const result = normalizePromotionVideos(six);
  assert.equal(result.length, MAX_PROMOTION_VIDEOS);
  assert.equal(MAX_PROMOTION_VIDEOS, 5);
  assert.deepEqual(result, six.slice(0, 5));
});

test("un valor que no es arreglo devuelve lista vacia", () => {
  assert.deepEqual(normalizePromotionVideos(undefined), []);
  assert.deepEqual(normalizePromotionVideos(null), []);
  assert.deepEqual(normalizePromotionVideos("https://youtu.be/x"), []);
});

test("un enlace no soportado lanza 400 en la escritura", () => {
  assert.throws(
    () => normalizePromotionVideos([DRIVE, "https://example.com/video"]),
    (error) => error.status === 400,
  );
});