import { createHmac } from "node:crypto";

/** Telegram echoes this value in every webhook call. Derived from the token, so there is nothing extra to configure. */
export function webhookSecret(botToken: string): string {
  return createHmac("sha256", botToken).update("imensiaqua-webhook").digest("hex");
}

/** The scheduler sends this value to /api/tick. It changes together with the bot token. */
export function tickSecret(botToken: string): string {
  return createHmac("sha256", botToken).update("imensiaqua-tick").digest("hex");
}
