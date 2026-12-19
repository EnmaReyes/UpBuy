import { apiGet, apiSend } from "@/services/api/client";
import type { ClaimableOrder } from "@/types/order";

// Afiliacion posterior de pedidos invitados (Fase 3).
// La mayoria de llamadas requieren sesion; los canales son publicos.

export type ClaimChannel = "email" | "phone";

export type ClaimChannels = {
  email: boolean;
  phone: boolean;
};

export type StartClaimResult = {
  ok: boolean;
  challengeId: string;
  channel: ClaimChannel;
  maskedTarget: string | null;
  expiresIn: number;
  message: string;
};

export type VerifyClaimResult = {
  ok: boolean;
  channel: ClaimChannel;
  method: string;
  verifiedContact: string;
  orders: ClaimableOrder[];
};

export type ClaimableResult = {
  provider: "google" | "facebook" | null;
  verifiedEmail: boolean;
  method?: string;
  orders: ClaimableOrder[];
};

export type AttachClaimResult = {
  ok: boolean;
  method: string;
  attached: string[];
  alreadyOwned: string[];
  orders: ClaimableOrder[];
};

export async function getClaimChannels(): Promise<ClaimChannels> {
  return apiGet<ClaimChannels>("/api/orders/claims/channels");
}

export async function getClaimableOrders(): Promise<ClaimableResult> {
  return apiGet<ClaimableResult>("/api/orders/claimable");
}

export async function startClaim(input: {
  orderId?: string;
  contact?: string;
  channel: ClaimChannel;
}): Promise<StartClaimResult> {
  return apiSend<StartClaimResult>("/api/orders/claims/start", {
    body: input,
  });
}

export async function verifyClaim(input: {
  challengeId: string;
  code: string;
}): Promise<VerifyClaimResult> {
  return apiSend<VerifyClaimResult>("/api/orders/claims/verify", {
    body: input,
  });
}

export async function attachClaimedOrders(input: {
  orderIds: string[];
  challengeId?: string;
}): Promise<AttachClaimResult> {
  return apiSend<AttachClaimResult>("/api/orders/claims/attach", {
    body: input,
  });
}
