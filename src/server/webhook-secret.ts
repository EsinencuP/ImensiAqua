import { createHmac } from "node:crypto";

/** Telegram echoes this value in every webhook call. Derived from the token, so there is nothing extra to configure. */
export function webhookSecret(botToken: string): string {
  return createHmac("sha256", botToken).update("imensiaqua-webhook").digest("hex");
}
