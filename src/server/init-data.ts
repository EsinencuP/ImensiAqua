import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const MAX_AGE_SECONDS = 24 * 60 * 60;
const MAX_CLOCK_SKEW_SECONDS = 60;

export const telegramUser = z.object({
  id: z.number().int().positive(), first_name: z.string().optional(), last_name: z.string().optional(),
  username: z.string().optional(), language_code: z.string().optional(),
});
export type TelegramUser = z.infer<typeof telegramUser>;

function sign(params: URLSearchParams, botToken: string): Buffer {
  const checkString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", secret).update(checkString).digest();
}

/** Returns the Telegram user, or null when the data is forged, malformed or stale. */
export function verifyInitData(initData: string, botToken: string, now: Date): TelegramUser | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  if (!timingSafeEqual(sign(params, botToken), Buffer.from(hash, "hex"))) return null;

  const age = Math.floor(now.getTime() / 1000) - Number(params.get("auth_date") ?? NaN);
  if (!(age <= MAX_AGE_SECONDS && age >= -MAX_CLOCK_SKEW_SECONDS)) return null;

  try {
    return telegramUser.parse(JSON.parse(params.get("user") ?? "null"));
  } catch {
    return null;
  }
}

/** Builds signed data the way Telegram does. Used by tests and the development-only sign-in. */
export function createInitData(user: TelegramUser, botToken: string, now: Date): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(now.getTime() / 1000)),
    user: JSON.stringify(user),
  });
  params.set("hash", sign(params, botToken).toString("hex"));
  return params.toString();
}
