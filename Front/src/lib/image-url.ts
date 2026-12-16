// Normalizacion de URLs de imagen de producto.
//
// Google Drive entrega enlaces atados a la sesion del admin
// (`lh3.google.com/u/0/d/<id>=w1920-h912-iv1?auditContext=prefetch`). Sin las
// cookies de esa cuenta Google responde HTML en vez de una imagen, por lo que
// Safari/iOS y Edge no la pintan. Aqui se extrae el id del archivo y se
// reconstruye la URL publica estable (`lh3.googleusercontent.com/d/<id>=w...`).

export const DRIVE_IMAGE_WIDTH = 1600;

const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,}$/;
const LH_HOST_RE = /^lh[3-6]\.(?:google|googleusercontent)\.com$/i;

function pathDriveId(pathname: string): string | null {
  const match = pathname.match(/\/d\/([A-Za-z0-9_-]+)/);
  return match && DRIVE_ID_RE.test(match[1]) ? match[1] : null;
}

function queryDriveId(url: URL): string | null {
  const id = url.searchParams.get("id");
  return id && DRIVE_ID_RE.test(id) ? id : null;
}

/** Id del archivo de Drive si la URL es de Drive o su CDN; si no, null. */
export function extractDriveFileId(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase();

  // lh3.google.com/u/0/d/<id>=w...  y  lh3.googleusercontent.com/d/<id>=w...
  if (LH_HOST_RE.test(host)) return pathDriveId(url.pathname);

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
  if (host === "drive.usercontent.google.com") return queryDriveId(url);

  return null;
}

export function driveImageUrl(id: string, width = DRIVE_IMAGE_WIDTH): string {
  return `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w${width}`;
}

export function driveThumbnailUrl(id: string, width = DRIVE_IMAGE_WIDTH): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`;
}

/**
 * URL canonica de una imagen. Los enlaces de Google Drive se reescriben a su
 * CDN publico; el resto se conserva tal cual (sin espacios).
 */
export function normalizeImageUrl(
  raw: string | null | undefined,
  width = DRIVE_IMAGE_WIDTH,
): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const driveId = extractDriveFileId(trimmed);
  return driveId ? driveImageUrl(driveId, width) : trimmed;
}

/**
 * URLs a intentar en orden para una imagen: primero la canonica y, si es de
 * Drive, la miniatura oficial como respaldo.
 */
export function imageCandidates(
  raw: string | null | undefined,
  width = DRIVE_IMAGE_WIDTH,
): string[] {
  const normalized = normalizeImageUrl(raw, width);
  if (!normalized) return [];
  const driveId = extractDriveFileId(normalized);
  return driveId
    ? [normalized, driveThumbnailUrl(driveId, width)]
    : [normalized];
}
