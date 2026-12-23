import { timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Locale } from "@/lib/contracts";
import { ensureFirstAdmin } from "./admin";
import { botMessages } from "./bot-messages";
import { telegramUser, type TelegramUser } from "./init-data";
import { guessLocale, registerNewcomer } from "./newcomers";
import { appButton, type Telegram } from "./telegram";
import { webhookSecret } from "./webhook-secret";

const groupChat = z.object({ id: z.number(), type: z.enum(["group", "supergroup"]), title: z.string().default("") });
const startText = z.string().regex(/^\/start(@\w+)?(\s|$)/);

/** Any text, not only /start: people may write their order here and must not think it was accepted. */
const privateText = z.object({ message: z.object({ text: z.string(), chat: z.object({ id: z.number(), type: z.literal("private") }), from: telegramUser }) });
const groupStart = z.object({ message: z.object({ text: startText, chat: groupChat, from: telegramUser }) });
const membership = z.object({ my_chat_member: z.object({ chat: groupChat, from: telegramUser, new_chat_member: z.object({ status: z.string() }) }) });
const migration = z.object({ message: z.object({ chat: z.object({ id: z.number() }), migrate_to_chat_id: z.number() }) });

type GroupChat = z.infer<typeof groupChat>;

const TEXT = {
  ru: {
    welcome: "Здравствуйте! Здесь можно заказать воду для вашего кабинета.",
    useApp: "Здесь заявки не принимаются. Откройте приложение и укажите, сколько нужно воды.",
    unknown: (id: number) => `Администратор увидит, что вы ждёте доступа, и добавит вас. Я напишу, когда вас назначат в кабинет.\n\nВаш Telegram ID: ${id}`,
    disabled: (id: number) => `Ваш доступ закрыт. Если это ошибка, напишите администратору. Ваш Telegram ID: ${id}`,
    failed: "Сервис временно недоступен. Попробуйте ещё раз через несколько минут.",
  },
  ro: {
    welcome: "Bună ziua! Aici puteți comanda apă pentru biroul dumneavoastră.",
    useApp: "Aici nu se primesc cereri. Deschideți aplicația și indicați câtă apă este necesară.",
    unknown: (id: number) => `Administratorul va vedea că așteptați acces și vă va adăuga. Vă scriu când veți fi atribuit unui birou.\n\nID-ul dumneavoastră Telegram: ${id}`,
    disabled: (id: number) => `Accesul dumneavoastră este închis. Dacă este o greșeală, scrieți administratorului. ID-ul dumneavoastră Telegram: ${id}`,
    failed: "Serviciul este temporar indisponibil. Încercați din nou peste câteva minute.",
  },
} satisfies Record<Locale, unknown>;

export function isFromTelegram(request: Request, botToken: string): boolean {
  const received = Buffer.from(request.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const expected = Buffer.from(webhookSecret(botToken));
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const reply = (chatId: number, text: string, extra: object = {}) => ({ method: "sendMessage", chat_id: chatId, text, ...extra });
type Options = { getDb: () => Promise<Db>; appUrl: string; firstAdminId: string | undefined; telegram: Telegram };

/** Returns a Bot API method for the webhook response body, or null when the update needs no answer. */
export async function answerUpdate(update: unknown, options: Options) {
  const personal = privateText.safeParse(update);
  if (personal.success) return answerPerson(personal.data.message.chat.id, personal.data.message.text, personal.data.message.from, options);

  const command = groupStart.safeParse(update);
  if (command.success) return connectGroup(await options.getDb(), command.data.message.chat, command.data.message.from, true);

  const member = membership.safeParse(update);
  if (member.success) {
    const { chat, from, new_chat_member: { status } } = member.data.my_chat_member;
    const db = await options.getDb();
    if (status === "member" || status === "administrator") return connectGroup(db, chat, from, false);
    if (status === "left" || status === "kicked") {
      await db.update(s.officeSettings).set({ groupChatId: null, groupTitle: null }).where(eq(s.officeSettings.groupChatId, chat.id));
    }
    return null;
  }

  const moved = migration.safeParse(update);
  if (moved.success) {
    const { chat, migrate_to_chat_id: groupChatId } = moved.data.message;
    await (await options.getDb()).update(s.officeSettings).set({ groupChatId }).where(eq(s.officeSettings.groupChatId, chat.id));
  }
  return null;
}

async function answerPerson(chatId: number, text: string, from: TelegramUser, options: Options) {
  const { getDb, appUrl, firstAdminId } = options;
  const guessed = guessLocale(from);
  try {
    const db = await getDb();
    await ensureFirstAdmin(db, from, firstAdminId);
    const [employee] = await db.update(s.employees).set({ botConnected: true })
      .where(eq(s.employees.telegramId, from.id)).returning();
    if (!employee) await registerNewcomer(db, from, true, options.telegram, appUrl);
    if (employee && !employee.isActive) return reply(chatId, TEXT[employee.locale].disabled(from.id));
    if (!employee) return reply(chatId, TEXT[guessed].unknown(from.id));
    return reply(chatId, startText.safeParse(text).success ? TEXT[employee.locale].welcome : TEXT[employee.locale].useApp, {
      reply_markup: { inline_keyboard: [[appButton(botMessages[employee.locale].openApp, appUrl)]] },
    });
  } catch (error) {
    console.error("Bot could not answer a private message", error);
    return reply(chatId, TEXT[guessed].failed);
  }
}

/** Only an administrator can choose the office chat. Being added elsewhere does not move messages; an explicit /start does. */
async function connectGroup(db: Db, chat: GroupChat, from: TelegramUser, isExplicit: boolean) {
  const [admin] = await db.select().from(s.employees)
    .where(and(eq(s.employees.telegramId, from.id), eq(s.employees.role, "admin"), eq(s.employees.isActive, true)));
  if (!admin) return null;
  const [before] = await db.select({ groupChatId: s.officeSettings.groupChatId, groupTitle: s.officeSettings.groupTitle }).from(s.officeSettings);
  if (before?.groupChatId === chat.id || (before?.groupChatId && !isExplicit)) return null;
  const after = { groupChatId: chat.id, groupTitle: chat.title };
  const [office] = await db.insert(s.officeSettings).values({ id: 1, ...after })
    .onConflictDoUpdate({ target: s.officeSettings.id, set: after }).returning();
  await db.insert(s.auditLog).values({ actorId: admin.id, action: "connectGroup", before: before ?? null, after });
  return reply(chat.id, botMessages[office?.groupLocale ?? "ru"].groupConnected);
}
