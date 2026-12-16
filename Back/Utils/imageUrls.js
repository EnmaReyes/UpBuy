// Normalizacion de URLs de imagen de producto.
//
// Google Drive entrega enlaces atados a la sesion del admin
// (`lh3.google.com/u/0/d/<id>=w1920-h912-iv1?auditContext=prefetch`). Sin las
// cookies de esa cuenta Google responde HTML en vez de una imagen, por lo que
// Safari/iOS y Edge no la pintan. Aqui se extrae el id del archivo y se
// reconstruye la URL publica estable (`lh3.googleusercontent.com/d/<id>=w...`).
const DRIVE_IMAGE_WIDTH = 1600;
const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,}$/;
const LH_HOST_RE = /^lh[3-6]\.(?:google|googleusercontent)\.com$/i;
const IMAGE_CONTENT_TYPE_RE = /^image\/(?:jpeg|jpg|png|webp|avif|gif|bmp)$/i;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const pathDriveId = (pathname) => {
  const match = String(pathname || "").match(/\/d\/([A-Za-z0-9_-]+)/);
  return match && DRIVE_ID_RE.test(match[1]) ? match[1] : null;
};

const queryDriveId = (url) => {
  const id = url.searchParams.get("id");
  return id && DRIVE_ID_RE.test(id) ? id : null;
};

/**
 * Devuelve el id del archivo de Google Drive si la URL pertenece a Drive o a
 * su CDN de imagenes. En cualquier otro caso devuelve null.
 */
const extractDriveFileId = (raw) => {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;

  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase();

  // lh3.google.com/u/0/d/<id>=w...  y  lh3.googleusercontent.com/d/<id>=w...
  if (LH_HOST_RE.test(host)) {
    return pathDriveId(url.pathname);
  }

  if (host === "drive.google.com" || host === "docs.google.com") {
    const byPath = pathDriveId(url.pathname);
    if (byPath) return byPath;

    const pathname = url.pathname.toLowerCase();
    if (
      pathname.includes("/thumbnail") ||
      pathname.includes("/uc") ||
      pathname.includes("/open")
    ) {
      return queryDriveId(url);
    }
    return null;
  }

  // drive.usercontent.google.com/download?id=<id>&export=download
  if (host === "drive.usercontent.google.com") {
    return queryDriveId(url);
  }

  return null;
};

const driveImageUrl = (id, width = DRIVE_IMAGE_WIDTH) =>
  `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w${width}`;

const driveThumbnailUrl = (id, width = DRIVE_IMAGE_WIDTH) =>
  `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`;

/**
 * Devuelve la URL canonica de una imagen. Los enlaces de Google Drive se
 * reescriben a su CDN publico; el resto se conserva tal cual (sin espacios).
 */
const normalizeImageUrl = (raw, width = DRIVE_IMAGE_WIDTH) => {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  const driveId = extractDriveFileId(trimmed);
  return driveId ? driveImageUrl(driveId, width) : trimmed;
};

/**
 * Comprueba que la URL entrega de verdad una imagen publica por HTTPS.
 * No lanza: devuelve `{ ok, url, reason }` para que el llamador decida.
 *
 * `fetchImpl` se puede inyectar para las pruebas.
 */
const verifyImageUrl = async (
  raw,
  { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {},
) => {
  const url = normalizeImageUrl(raw);
  if (!url) return { ok: false, url: "", reason: "invalid" };

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, url, reason: "invalid" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, url, reason: "invalid" };
  }
  if (typeof fetchImpl !== "function") {
    return { ok: false, url, reason: "network" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
        "User-Agent": "UPBUY-ImageCheck/1.0",
      },
    });

    const headers = response?.headers;
    const contentType = String(
      (typeof headers?.get === "function" ? headers.get("content-type") : "") ||
        "",
    )
      .split(";")[0]
      .trim()
      .toLowerCase();
    const rawLength =
      typeof headers?.get === "function" ? headers.get("content-length") : null;
    const contentLength = Number(rawLength);

    // Solo interesan las cabeceras: se cierra el cuerpo sin descargarlo.
    try {
      await response?.body?.cancel?.();
    } catch {
      // Sin cuerpo cancelable: no importa para la verificacion.
    }

    if (!response?.ok) {
      return { ok: false, url, reason: `http_${response?.status ?? 0}` };
    }
    if (!IMAGE_CONTENT_TYPE_RE.test(contentType)) {
      return { ok: false, url, reason: "not_image", contentType };
    }
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
      return { ok: false, url, reason: "too_large" };
    }
    return { ok: true, url, contentType };
  } catch (error) {
    const aborted =
      error?.name === "AbortError" || error?.name === "TimeoutError";
    return { ok: false, url, reason: aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
};

module.exports = {
  DRIVE_IMAGE_WIDTH,
  MAX_IMAGE_BYTES,
  extractDriveFileId,
  driveImageUrl,
  driveThumbnailUrl,
  normalizeImageUrl,
  verifyImageUrl,
};
