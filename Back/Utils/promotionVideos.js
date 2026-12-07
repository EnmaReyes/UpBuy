// Normalizacion de "Material de promocion" (videos) de un producto.
//
// UPBUY solo embebe videos de Google Drive y YouTube. Se valida el host y el
// protocolo en la escritura para que una URL arbitraria nunca llegue al iframe
// publico. La lectura se mantiene tolerante para no romper datos viejos.
const HttpError = require("./HttpError.js");

const MAX_PROMOTION_VIDEOS = 5;

const ALLOWED_HOSTS = new Set([
  "drive.google.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

const isAllowedVideoUrl = (raw) => {
  try {
    const parsed = new URL(String(raw).trim());
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
};

/**
 * Limpia, deduplica y limita los enlaces de video. Lanza 400 si alguno no es
 * https o no pertenece a un proveedor permitido.
 */
const normalizePromotionVideos = (value) => {
  if (!Array.isArray(value)) return [];

  const seen = new Set();
  const videos = [];

  for (const item of value) {
    const raw = String(item || "").trim();
    if (!raw) continue;
    if (!isAllowedVideoUrl(raw)) {
      throw new HttpError(
        400,
        "Solo se aceptan enlaces https de Google Drive o YouTube",
      );
    }
    if (seen.has(raw)) continue;
    seen.add(raw);
    videos.push(raw);
    if (videos.length >= MAX_PROMOTION_VIDEOS) break;
  }

  return videos;
};

module.exports = {
  MAX_PROMOTION_VIDEOS,
  isAllowedVideoUrl,
  normalizePromotionVideos,
};