// Tipos de pedido.
//
// Reflejan la respuesta de `POST /api/orders` y `GET /api/orders/:id`
// (el backend devuelve el pedido completo con `items`, `payments` e `history`).

export type OrderItem = {
  id: string;
  productId: string;
  productType: string;
  title: string;
  imageUrl: string | null;
  size: string | null;
  shirtColor?: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  nameSnapshot?: string | null;
};

export type OrderAddressSnapshot = {
  recipientName?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  department?: string;
  postalCode?: string | null;
  reference?: string | null;
  notes?: string | null;
};

/** Una fila del historial de estados. Cada cambio es inmutable. */
export type OrderStatusHistoryEntry = {
  id: string;
  kind: string;
  fromStatus: string | null;
  toStatus: string;
  note: string | null;
  createdAt: string;
};

export type Order = {
  id: string;
  orderNumber: string;
  userId: string | null;
  claimedAt?: string | null;
  claimMethod?: string | null;
  fulfillmentStatus: string;
  paymentState: string;
  paymentMethodCode: string | null;
  currency: string;
  subtotal: number;
  shippingCost: number;
  discountTotal: number;
  total: number;
  recipientName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  department: string | null;
  postalCode: string | null;
  notes: string | null;
  shippingZone: string | null;
  estimatedDeliveryDays: number | null;
  addressSnapshot: OrderAddressSnapshot | null;
  /** Logística: guía y enlace del courier (pueden faltar). */
  trackingCarrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  paymentApprovedAt: string | null;
  /** Lo decide el backend: el front solo pinta la acción. */
  canCancel: boolean;
  history?: OrderStatusHistoryEntry[];
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
};

export type OrderListItem = Pick<
  Order,
  | "id"
  | "orderNumber"
  | "fulfillmentStatus"
  | "paymentState"
  | "total"
  | "currency"
  | "createdAt"
  | "canCancel"
  | "trackingCarrier"
  | "shippedAt"
  | "deliveredAt"
  | "cancelledAt"
> & { items: OrderItem[] };

/** Ítem que acepta `POST /api/orders`. El precio y el stock los resuelve el
 *  backend; el cliente solo identifica producto, cantidad y talla. */
export type CreateOrderItem = {
  productId: string;
  quantity: number;
  size?: string | null;
  color?: string | null;
};

export type PaymentMethodCode =
  | "wompi"
  | "cod_vendelo"
  | "cod_dropi";

export type CreateOrderInput = {
  items: CreateOrderItem[];
  /** Snapshot obligatorio del checkout. El backend completa lo que falte con
   *  el perfil si hay sesión, pero el invitado debe enviarlo completo. */
  shipping: {
    recipientName: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    department: string;
    postalCode?: string | null;
    reference?: string | null;
  };
  notes?: string;
  /** Pasarela. El backend público hoy solo crea pedidos Wompi. */
  paymentMethodCode?: PaymentMethodCode;
};

export const FULFILLMENT_LABELS: Record<string, string> = {
  pending_payment: "Pendiente de pago",
  paid: "Confirmado",
  packing: "En preparación",
  shipped: "Enviado",
  delivered: "Entregado",
  cancelled: "Cancelado",
};

export const PAYMENT_STATE_LABELS: Record<string, string> = {
  unpaid: "Sin pagar",
  pending_collection: "Pago contra entrega",
  collected: "Cobrado",
  settled: "Pagado",
  refunded: "Reembolsado",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  wompi: "Pago en línea (Wompi)",
  cod_vendelo: "Contra entrega",
  cod_dropi: "Contra entrega",
};

export const CLAIM_METHOD_LABELS: Record<string, string> = {
  google_email: "Correo verificado con Google",
  facebook_email: "Correo verificado con Facebook",
  email_otp: "Código enviado por correo",
  phone_otp: "Código enviado por WhatsApp",
};

/** Resumen de un pedido invitado por afiliar (claims/verify o claimable). */
export type ClaimableOrder = {
  id: string;
  orderNumber: string;
  createdAt: string;
  total: number;
  currency: string;
  fulfillmentStatus: string;
  paymentState: string;
  recipientName: string | null;
  city: string | null;
  department: string | null;
  items: {
    id: string;
    title: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    imageUrl: string | null;
    size: string | null;
  }[];
};