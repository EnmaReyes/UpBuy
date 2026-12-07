// Parseo de enlaces de video de "Material de promocion".
//
// UPBUY solo embebe dos proveedores conocidos: Google Drive y YouTube. La URL
// cruda del usuario nunca se mete en un iframe; siempre se reconstruye desde un
// id validado. Asi una URL arbitraria no puede convertirse en un embed.

export type VideoProvider = "drive" | "youtube";

export type VideoDescriptor = {
  provider: VideoProvider;
  /** Id del video validado (11 caracteres en YouTube). */
  id: string;
  /** URL lista para el iframe. */
  embedUrl: string;
  /** Portada; null si el proveedor no ofrece una. */
  posterUrl: string | null;
  /** Proporcion conocida; null = detectar con la portada. */
  ratio: number | null;
};

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

// Parametros del reproductor: modo privacidad, sin muro de relacionados ni
// anotaciones, inline en iOS. `controls` se deja por defecto (1) para no perder
// pausa y seek.
const YOUTUBE_PARAMS =
  "autoplay=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&color=white";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function parseHttpsUrl(raw: string): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function getYouTubeId(url: URL): { id: string; ratio: number } | null {
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  // Un video normal es 16/9; un short es vertical.
  let ratio = 16 / 9;

  if (host === "youtu.be") {
    id = parts[0] ?? null;
  } else if (url.pathname === "/watch") {
    id = url.searchParams.get("v");
  } else if (parts[0] === "shorts") {
    id = parts[1] ?? null;
    ratio = 9 / 16;
  } else if (parts[0] === "embed" || parts[0] === "live") {
    id = parts[1] ?? null;
  }

  if (!id || !YOUTUBE_ID.test(id)) return null;
  return { id, ratio };
}

function getDriveId(url: URL): string | null {
  if (url.hostname.toLowerCase() !== "drive.google.com") return null;

  const byPath = url.pathname.match(/\/file\/d\/([^/]+)/);
  if (byPath) return byPath[1];
  return url.searchParams.get("id");
}

/**
 * Normaliza un enlace de Drive o YouTube a un descriptor embebible.
 * Devuelve null si el enlace no es https o el proveedor no esta permitido.
 */
export function parseVideoUrl(raw: string): VideoDescriptor | null {
  const url = parseHttpsUrl(raw);
  if (!url) return null;

  const youtube = getYouTubeId(url);
  if (youtube) {
    const id = encodeURIComponent(youtube.id);
    return {
      provider: "youtube",
      id: youtube.id,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?${YOUTUBE_PARAMS}`,
      posterUrl: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
      ratio: youtube.ratio,
    };
  }

  const driveId = getDriveId(url);
  if (driveId) {
    const id = encodeURIComponent(driveId);
    return {
      provider: "drive",
      id: driveId,
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      posterUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w1600`,
      ratio: null,
    };
  }

  return null;
}

/** True si el enlace se puede embeber (Drive o YouTube). */
export function isSupportedVideoUrl(raw: string): boolean {
  return parseVideoUrl(raw) !== null;
}