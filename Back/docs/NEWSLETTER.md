# Boletín de la portada (newsletter)

Suscripción pública desde la sección «Un paso adelante» de la Home, con doble
opt-in y baja desde cada correo. No requiere cuenta ni sesión.

## Modelo

Tabla `newsletter_subscribers` (modelo
`DataBase/models/NewsletterSubscriber.js`), creada por
`ensureNewsletterSchema` (idempotente, llave de advisory lock propia).

| Campo | Uso |
|---|---|
| `email` | Correo normalizado (minúsculas, sin espacios). Índice único funcional sobre `lower(email)` |
| `status` | `pending` → `active` → `unsubscribed` |
| `source` | Origen de la solicitud (`home` por ahora) |
| `consentAt` | Momento en que se marcó la casilla |
| `confirmationSentAt` | Último envío del enlace de confirmación (evita reenvíos seguidos) |
| `confirmedAt` | Momento en que se abrió el enlace |
| `unsubscribedAt` | Fecha de la baja |
| `ip`, `userAgent` | Prueba técnica del consentimiento |

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/newsletter` | `{ email, marketingConsent: true, source? }`. Responde 202 siempre que la solicitud sea válida (no revela si el correo ya estaba suscrito). |
| GET | `/api/newsletter/confirm?token=` | Token firmado (`purpose: newsletter_confirm`, 7 días). Pasa la fila a `active`. |
| GET | `/api/newsletter/unsubscribe?token=` | Token sin expiración (`purpose: newsletter_unsub`). Idempotente. |

Confirmación y baja responden una página HTML simple (`Utils/publicPage.js`),
igual que la baja de campañas.

## Correo

Se reutiliza `Services/gmail.js#sendEmail` con
`GOOGLE_MAIL_REFRESH_TOKEN`, el mismo canal del formulario de contacto. No
depende del OAuth por administrador ni de `GMAIL_TOKEN_ENCRYPTION_KEY`.

- Sin `GOOGLE_MAIL_CLIENT_ID`, `GOOGLE_MAIL_CLIENT_SECRET` o
  `GOOGLE_MAIL_REFRESH_TOKEN`, el alta responde 503 y **no** se simula.
- Si el envío falla, la fila queda `pending` y se puede reintentar.
- El enlace de confirmación usa `BACKEND_URL` en producción y
  `http://localhost:3000` en desarrollo.

## Límites y consentimiento

- `newsletterLimiter`: 5 solicitudes por hora e IP (igual que contacto).
- El consentimiento se valida en el servidor (`marketingConsent === true`).
- Una solicitud `pending` no reenvía el correo antes de 10 minutos.
- Una dirección `active` no recibe un nuevo enlace: la respuesta es genérica
  para evitar enumerar suscriptores.
- Tras una baja, volver a suscribirse exige confirmar de nuevo.

## Migración

La API aplica el esquema al arrancar. Para una base nueva o para correrlo a
mano:

```bash
cd Back
npm run db:migrate:newsletter
```

## Integración con campañas (fase 2)

Los suscriptores confirmados ya entran al motor de difusión:

- `campaign_recipients` acepta `userId` **o** `subscriberId` (nunca ambos).
  `ensureCampaignSchema` agrega la columna, quita el `NOT NULL` de `userId` y
  crea el índice único parcial `(campaignId, subscriberId)`.
- Segmentos de email: `todos` (usuarios + boletín), `compradores` (solo
  usuarios con pedidos), `sin_compras` (usuarios sin pedidos + boletín) y
  `newsletter` (solo suscriptores activos).
- La audiencia se deduplica por correo. Si el mismo buzón está como usuario y
  como suscriptor, gana el usuario para no enviar dos veces.
- El lote revalida el consentimiento de cada fila: `marketingOptIn` para
  usuarios y `status = active` para suscriptores. Una baja ocurrida después de
  crear la campaña se marca `excluded`.
- El enlace de baja del correo usa el token del boletín para suscriptores y el
  token de campañas para usuarios.
- La baja es transversal al mismo buzón: la baja de campañas marca también el
  suscriptor con el mismo correo, y la baja del boletín apaga `marketingOptIn`
  de la cuenta. Confirmar el boletín reactiva el opt-in de la cuenta. Así no
  queda un registro activo contradiciendo al otro.
- Variables de plantilla para suscriptores: `{{nombre}}` = "cliente",
  `{{ultimoPedido}}` y `{{ciudad}}` vacíos (no tienen cuenta ni pedidos).

## Panel administrativo

- `GET /api/admin/newsletter/subscribers` → listado paginado, filtros
  `status`/`q` y conteos por estado.
- `GET /api/admin/newsletter/subscribers/export.csv` → CSV con los mismos
  filtros.
- UI: `/admin/difusion/boletin`. Exige `campaigns.read` (mismo permiso que el
  historial de difusión). Es solo lectura: la baja la controla la persona desde
  su correo.