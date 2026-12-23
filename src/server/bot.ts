import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Locale } from "@/lib/contracts";
import { ensureFirstAdmin } from "./admin";
import { webhookSecret } from "./webhook-secret";

const startUpdate = z.object({
  message: z.object({
    text: z.string().regex(/^\/start(@\w+)?(\s|$)/),
    chat: z.object({ id: z.number(), type: z.literal("private") }),
    from: z.object({ id: z.number().int().positive(), first_name: z.string().optional(), language_code: z.string().optional() }),
  }),
});

const TEXT = {
  ru: {
    welcome: "Здравствуйте! Здесь можно заказать воду для вашего кабинета.",
    open: "Открыть ImensiAqua",
    unknown: (id: number) => `У вас пока нет доступа. Передайте администратору ваш Telegram ID: ${id}`,
    failed: "Сервис временно недоступен. Попробуйте ещё раз через несколько минут.",
  },
  ro: {
    welcome: "Bună ziua! Aici puteți comanda apă pentru biroul dumneavoastră.",
    open: "Deschide ImensiAqua",
    unknown: (id: number) => `Încă nu aveți acces. Transmiteți administratorului ID-ul dumneavoastră Telegram: ${id}`,
    failed: "Serviciul este temporar indisponibil. Încercați din nou peste câteva minute.",
  },
} satisfies Record<Locale, unknown>;

export function isFromTelegram(request: Request, botToken: string): boolean {
  const received = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const expected = Buffer.from(webhookSecret(botToken));
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/**
 * Answers /start in a private chat. The result is a Bot API method for the webhook response body,
 * or null when the update needs no answer.
 */
export async function answerUpdate(
  update: unknown, { getDb, appUrl, firstAdminId }: { getDb: () => Promise<Db>; appUrl: string; firstAdminId: string | undefined },
) {
  const parsed = startUpdate.safeParse(update);
  if (!parsed.success) return null;
  const { chat, from } = parsed.data.message;
  const reply = (text: string, extra: object = {}) => ({ method: "sendMessage", chat_id: chat.id, text, ...extra });
  const guessed: Locale = from.language_code?.startsWith("ro") ? "ro" : "ru";

  try {
    const db = await getDb();
    await ensureFirstAdmin(db, from, firstAdminId);
    const [employee] = await db.select().from(s.employees).where(eq(s.employees.telegramId, from.id));
    if (!employee?.isActive) return reply(TEXT[guessed].unknown(from.id));
    const t = TEXT[employee.locale];
    return reply(t.welcome, { reply_markup: { inline_keyboard: [[{ text: t.open, web_app: { url: appUrl } }]] } });
  } catch (error) {
    console.error("Bot could not answer /start", error);
    return reply(TEXT[guessed].failed);
  }
}
