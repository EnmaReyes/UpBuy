// Error con codigo HTTP para respuestas controladas desde servicios.
// Por defecto el mensaje se devuelve como string plano (convencion actual).
// Si se pasa `{ code, details }`, respond.js devuelve un objeto
// `{ message, code, ...details }` para que el front distinga el caso.
class HttpError extends Error {
  constructor(status, message, options = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    if (options?.code) this.code = options.code;
    if (options?.details && typeof options.details === "object") {
      this.details = options.details;
    }
  }
}

module.exports = HttpError;
