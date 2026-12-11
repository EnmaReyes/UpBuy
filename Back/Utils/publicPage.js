"use strict";

// Pagina HTML minima para los enlaces publicos que no pasan por el front
// (baja de campanas, confirmacion y baja del boletin). No incluye sesion ni
// datos del pedido: solo el resultado de la operacion.

const publicPage = (title, body) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<title>${title} — UPBUY</title></head>` +
  `<body style="font-family:Arial,Helvetica,sans-serif;background:#F5E9D7;padding:40px;margin:0">` +
  `<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:24px">` +
  `<p style="letter-spacing:2px;font-weight:bold;color:#0B0B0B;margin:0 0 12px">UPBUY</p>` +
  `<h1 style="font-size:20px;color:#0B0B0B;margin:0 0 8px">${title}</h1>` +
  `${body}</div></body></html>`;

module.exports = {
  publicPage,
};