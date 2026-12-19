const {
  ADMIN_MFA_REQUIRED,
  SESSION_COOKIE_REFRESH_MS,
} = require("../config.js");
const { Usuarios } = require("../DataBase/models/Usuarios.js");
const {
  resolveRole,
  permissionsFor,
  isAdminRole,
} = require("../Services/permissions.js");
const {
  findActiveSession,
  touchSession,
  revokeSession,
} = require("../Services/adminSessions.js");
const { logger } = require("../Utils/logger.js");
const {
  readSessionToken,
  setSessionCookie,
} = require("../Services/sessionCookie.js");
const {
  signSessionToken,
  verifySessionToken,
} = require("../Services/sessionToken.js");

// Middleware de autenticacion basado en la cookie httpOnly existente.
// El token identifica al usuario: `{ id }`. Para los administradores agrega
// `sid` (sesion revocable) y `ver` (tokenVersion). El rol NUNCA se toma del
// token: `requireAdminSession` lo lee de la base.
//
// La sesion no vence por tiempo. En cada peticion se comprueba que la cuenta
// siga activa y que `tokenVersion` coincida con la base: desactivar la cuenta o
// invalidar sus sesiones surte efecto de inmediato. La cookie se renueva de
// forma deslizante (tope tecnico del navegador: ~400 dias).
//
// El nombre de la cookie cambia en produccion (ADM-S4): `__Host-upbuy_session`
// con respaldo temporal en `access_token` (ver Services/sessionCookie.js).

const getToken = (req) => readSessionToken(req);

const SESSION_USER_ATTRIBUTES = [
  "id",
  "disabled",
  "tokenVersion",
  "role",
  "admin",
  "mfaEnabled",
];

// Se cachea la fila del usuario en el request para que `requireAdminSession`
// no repita la consulta cuando viene de `requireAuth`.
const loadSessionUser = async (userId) =>
  Usuarios.findByPk(userId, { attributes: SESSION_USER_ATTRIBUTES });

const buildReqUser = (payload) => {
  // Solo el id y los claims de sesion. Nunca se copia un claim `admin`.
  const user = { id: payload.id };
  if (payload.sid) user.sessionId = payload.sid;
  if (payload.ver !== undefined) {
    user.tokenVersion = Number(payload.ver) || 0;
  }
  return user;
};

const sessionIsStale = (payload, user) =>
  Number(payload.ver || 0) !== Number(user.tokenVersion || 0);

// La cookie se reemite cuando el token ya supero la ventana de renovacion.
// Al firmar un token nuevo se actualiza `iat`, asi que no se repite en cada
// peticion.
const refreshSessionCookie = (res, payload) => {
  if (!res || typeof res.cookie !== "function") return;

  // Un token heredado con `exp` se reemite sin vencimiento en su primera
  // peticion valida, para que las sesiones abiertas antes del despliegue no
  // caduquen por la fecha vieja.
  const legacyExpiringToken = payload.exp !== undefined;
  const issuedAt = Number(payload.iat) * 1000;
  if (
    !legacyExpiringToken &&
    Number.isFinite(issuedAt) &&
    issuedAt > 0 &&
    Date.now() - issuedAt < SESSION_COOKIE_REFRESH_MS
  ) {
    return;
  }

  const token = signSessionToken({
    id: payload.id,
    tokenVersion: payload.ver,
    sessionId: payload.sid,
    mfaAt: payload.mfaAt,
  });
  setSessionCookie(res, token);
};

const requireAuth = async (req, res, next) => {
  const token = getToken(req);

  if (!token) {
    return res.status(401).json("No estás autenticado");
  }

  let payload;
  try {
    payload = verifySessionToken(token);
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json("Sesión expirada");
    }
    return res.status(403).json("Token no válido");
  }

  try {
    const user = await loadSessionUser(payload.id);
    if (!user || user.disabled) {
      return res.status(401).json("Sesión inválida");
    }

    if (sessionIsStale(payload, user)) {
      return res.status(401).json({
        message: "La sesión quedó obsoleta. Inicia sesión de nuevo.",
        code: "SESSION_STALE",
      });
    }

    req.user = buildReqUser(payload);
    req.sessionUser = user;
    refreshSessionCookie(res, payload);
    return next();
  } catch (error) {
    logger.error("Error al validar la sesión", { error: error.message });
    return res.status(500).json("Error interno del servidor");
  }
};

// Sesion opcional para endpoints que tambien aceptan invitados (checkout).
// Si no hay token, la cuenta no existe/esta desactivada o el token es
// invalido, la peticion sigue como invitado: una cookie vieja nunca bloquea
// una compra nueva. Nunca copia el claim `admin`.
const optionalAuth = async (req, res, next) => {
  const token = getToken(req);
  if (!token) return next();

  try {
    const payload = verifySessionToken(token);
    const user = await loadSessionUser(payload.id);
    if (!user || user.disabled || sessionIsStale(payload, user)) {
      return next();
    }

    req.user = buildReqUser(payload);
    req.sessionUser = user;
    refreshSessionCookie(res, payload);
  } catch {
    // Sin sesion valida: continua como invitado.
  }

  return next();
};

// Verifica el rol administrativo y la sesion revocable contra la base.
//
// Reglas (ADM-S1):
//   - El rol sale de `usuarios.role` (con respaldo en `admin` legacy).
//   - La cuenta no puede estar desactivada.
//   - El token debe traer `sid` de una sesion viva y no revocada.
//   - `tokenVersion` debe coincidir con la de la base.
//
// Deja en `req.user` el rol y los permisos efectivos para `requirePermission`.
const requireAdminSession = (req, res, next) => {
  const checkRole = async () => {
    if (!req.user) {
      return res.status(401).json("No estás autenticado");
    }

    try {
      // `requireAuth` ya cargo la fila: se reutiliza para no consultar dos
      // veces. Si el middleware se invoca con `req.user` ya resuelto por otra
      // capa, se carga aqui.
      const user =
        req.sessionUser || (await loadSessionUser(req.user.id));
      if (!user) {
        return res.status(401).json("No estás autenticado");
      }

      const role = resolveRole(user);

      if (user.disabled) {
        return res.status(403).json({
          message: "La cuenta está desactivada",
          code: "ACCOUNT_DISABLED",
        });
      }

      if (!isAdminRole(role)) {
        return res.status(403).json({
          message: "No tienes permisos de administrador",
          code: "ADMIN_REQUIRED",
        });
      }

      // Los tokens emitidos antes de ADM-S1 no tienen sesion revocable.
      if (!req.user.sessionId) {
        return res.status(401).json({
          message: "Vuelve a iniciar sesión para usar el panel",
          code: "ADMIN_SESSION_REQUIRED",
        });
      }

      if (
        Number(req.user.tokenVersion || 0) !== Number(user.tokenVersion || 0)
      ) {
        await revokeSession({
          sessionId: req.user.sessionId,
          userId: user.id,
        });
        return res.status(401).json({
          message: "La sesión quedó obsoleta. Inicia sesión de nuevo.",
          code: "SESSION_STALE",
        });
      }

      const session = await findActiveSession({
        sessionId: req.user.sessionId,
        userId: user.id,
      });
      if (!session) {
        return res.status(403).json({
          message: "La sesión administrativa no está activa",
          code: "ADMIN_SESSION_REVOKED",
        });
      }

      // MFA obligatorio (ADM-S2). Una sesion sin `mfaAt` es anterior al
      // segundo paso: no sirve para el panel aunque el JWT sea valido.
      if (ADMIN_MFA_REQUIRED) {
        if (!user.mfaEnabled) {
          return res.status(403).json({
            message:
              "Configura el segundo factor para usar el panel administrativo",
            code: "ADMIN_MFA_SETUP_REQUIRED",
          });
        }

        if (!session.mfaAt) {
          return res.status(403).json({
            message: "Falta la verificación en dos pasos",
            code: "MFA_REQUIRED",
          });
        }
      }

      await touchSession(session);

      req.user = {
        id: user.id,
        role,
        admin: true,
        permissions: permissionsFor(role),
        sessionId: req.user.sessionId,
        tokenVersion: Number(user.tokenVersion || 0),
        mfaEnabled: Boolean(user.mfaEnabled),
        mfaAt: session.mfaAt || null,
      };

      return next();
    } catch (error) {
      logger.error("Error al validar la sesión de administrador", {
        error: error.message,
      });
      return res.status(500).json("Error interno del servidor");
    }
  };

  if (req.user) return checkRole();
  return requireAuth(req, res, checkRole);
};

// Exige uno o varios permisos. Debe usarse DESPUES de requireAdminSession.
const requirePermission = (...permissions) => (req, res, next) => {
  const effective = req.user?.permissions;
  if (!Array.isArray(effective)) {
    return res.status(401).json({
      message: "Sesión administrativa requerida",
      code: "ADMIN_SESSION_REQUIRED",
    });
  }

  const missing = permissions.filter(
    (permission) => !effective.includes(permission),
  );
  if (missing.length > 0) {
    return res.status(403).json({
      message: "No tienes permiso para esta acción",
      code: "PERMISSION_DENIED",
      required: missing,
    });
  }

  return next();
};

// Alias de compatibilidad: las rutas administrativas existentes siguen
// usando `requireAdmin`, que ahora equivale a la sesion revocable.
const requireAdmin = requireAdminSession;

module.exports = {
  requireAuth,
  optionalAuth,
  requireAdmin,
  requireAdminSession,
  requirePermission,
};
