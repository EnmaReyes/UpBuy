// Correos transaccionales de compra y afiliacion.
//
// Se envian al correo del snapshot del pedido aunque no exista usuario (caso
// invitado). Si el correo transaccional no esta configurado, se omite sin
// romper la operacion; en pruebas nunca se sale a la red.

const { sendEmail, isTransactionalEmailConfigured } = require("./gmail.js");
const { GOOGLE_MAIL_FROM, FRONTEND_URL, isTest } = require("../config.js");
const { escapeHtml } = require("./campaigns/render.js");
const { createLogger } = require("../Utils/logger.js");

const log = createLogger("order.emails");

const canSend = () => !isTest && isTransactionalEmailConfigured();

const formatCop = (value) =>
  `$${(Number(value) || 0).toLocaleString("es-CO")} COP`;

const sendOrderConfirmationEmail = async (order) => {
  const to = String(order?.email || "").trim().toLowerCase();
  if (!to) return { skipped: true, reason: "sin_correo" };
  if (!canSend()) return { skipped: true, reason: "no_configurado" };

  const orderNumber = escapeHtml(order.orderNumber || "");
  const recipient = escapeHtml(order.recipientName || "cliente");
  const total = formatCop(order.total);
  const link = `${FRONTEND_URL}/pedido/${order.id}`;

  try {
    await sendEmail({
      to,
      subject: `Confirmamos tu pedido ${order.orderNumber} - UPBUY`,
      body:
        `Hola ${order.recipientName || "cliente"},\n\n` +
        `Recibimos tu pedido ${order.orderNumber} por ${total}. ` +
        `Puedes consultar el estado en ${link}\n\n` +
        `Si no creaste esta compra, responde a este correo.\n\nEquipo UPBUY`,
      html: `<!DOCTYPE html><html lang="es"><body style="font-family: Manrope, system-ui, sans-serif; color:#0B0B0B; background:#F5E9D7; padding:20px;">
        <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden">
          <div style="background:#0B0B0B;color:#F5E9D7;padding:24px 32px">
            <h1 style="margin:0;font-family:'Space Grotesk',sans-serif;font-size:22px">UPBUY</h1>
          </div>
          <div style="padding:24px 32px">
            <p style="margin:0 0 12px">Hola ${recipient},</p>
            <p style="margin:0 0 12px">Recibimos tu pedido <strong>${orderNumber}</strong> por <strong>${total}</strong>.</p>
            <p style="margin:0 0 12px">Puedes consultar el estado y los datos de entrega en tu pedido:</p>
            <p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="color:#D35400;font-weight:600">Ver mi pedido</a></p>
            <p style="margin:0;font-size:12px;color:#8B6F56">Si no creaste esta compra, responde a este correo.</p>
          </div>
        </div>
      </body></html>`,
      refreshToken: process.env.GOOGLE_MAIL_REFRESH_TOKEN,
    });
    return { sent: true };
  } catch (error) {
    log.error("No se pudo enviar el correo de confirmacion de compra", {
      orderId: order.id,
      error: error.message,
    });
    return { sent: false, error: error.message };
  }
};

const sendClaimConfirmationEmail = async (order, method = null) => {
  const to = String(order?.email || "").trim().toLowerCase();
  if (!to) return { skipped: true, reason: "sin_correo" };
  if (!canSend()) return { skipped: true, reason: "no_configurado" };

  const orderNumber = escapeHtml(order.orderNumber || "");
  const link = `${escapeHtml(FRONTEND_URL)}/pedido/${order.id}`;

  try {
    await sendEmail({
      to,
      subject: `Pedido ${order.orderNumber} vinculado a tu cuenta - UPBUY`,
      body:
        `Tu pedido ${order.orderNumber} quedo vinculado a tu cuenta UPBUY. ` +
        `Ya puedes verlo en Mis pedidos: ${link}\n\nEquipo UPBUY`,
      html: `<!DOCTYPE html><html lang="es"><body style="font-family: Manrope, system-ui, sans-serif; color:#0B0B0B; background:#F5E9D7; padding:20px;">
        <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden">
          <div style="background:#0B0B0B;color:#F5E9D7;padding:24px 32px">
            <h1 style="margin:0;font-family:'Space Grotesk',sans-serif;font-size:22px">UPBUY</h1>
          </div>
          <div style="padding:24px 32px">
            <p style="margin:0 0 12px">Tu pedido <strong>${orderNumber}</strong> quedo vinculado a tu cuenta UPBUY${method ? ` (verificacion: ${escapeHtml(method)})` : ""}.</p>
            <p style="margin:0 0 20px"><a href="${link}" style="color:#D35400;font-weight:600">Ver mi pedido</a></p>
            <p style="margin:0;font-size:12px;color:#8B6F56">Equipo UPBUY · ${escapeHtml(GOOGLE_MAIL_FROM)}</p>
          </div>
        </div>
      </body></html>`,
      refreshToken: process.env.GOOGLE_MAIL_REFRESH_TOKEN,
    });
    return { sent: true };
  } catch (error) {
    log.error("No se pudo enviar el correo de afiliacion", {
      orderId: order.id,
      error: error.message,
    });
    return { sent: false, error: error.message };
  }
};

module.exports = {
  sendOrderConfirmationEmail,
  sendClaimConfirmationEmail,
};
