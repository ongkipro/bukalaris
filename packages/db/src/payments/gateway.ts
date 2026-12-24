// T-161 (D-79): the payment gateway slot. One server setting names the gateway of the deployment. Absent means none: buyers pay by COD or
// bank transfer, and no screen, job, callback or start-up check offers, asks for or needs a gateway.

/** `autolaris` is the paused integration, kept working for its tests. A new gateway adds its name here together with its adapter. */
export type PaymentGateway = "none" | "autolaris";

/** A name without an adapter stops the start instead of silently running without payments. */
export function paymentGateway(env: Record<string, string | undefined> = process.env): PaymentGateway {
  const name = env.PAYMENT_GATEWAY || "none";
  if (name === "none" || name === "autolaris") return name;
  throw new Error("PAYMENT_GATEWAY must be none or autolaris");
}
/** QRIS and virtual account exist only through a gateway. */
export const gatewayEnabled = (env?: Record<string, string | undefined>): boolean => paymentGateway(env) !== "none";
