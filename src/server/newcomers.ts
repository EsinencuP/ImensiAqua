import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Locale } from "@/lib/contracts";
import { botMessages } from "./bot-messages";
import type { TelegramUser } from "./init-data";
import { appButton, type Telegram } from "./telegram";

export const guessLocale = (user: TelegramUser): Locale => (user.language_code?.startsWith("ro") ? "ro" : "ru");

/** Remembers a person without access and tells administrators once. */
export async function registerNewcomer(db: Db, user: TelegramUser, hasStarted: boolean, telegram: Telegram, appUrl: string): Promise<void> {
  const [known] = await db.select({ id: s.employees.id }).from(s.employees).where(eq(s.employees.telegramId, user.id));
  if (known) return;
  const displayName = ([user.first_name, user.last_name].filter(Boolean).join(" ").trim() || String(user.id)).slice(0, 80);
  const username = user.username ?? null;
  const [added] = await db.insert(s.newcomers).values({ telegramId: user.id, displayName, username, locale: guessLocale(user), hasStarted })
    .onConflictDoNothing().returning();
  if (!added) {
    if (hasStarted) await db.update(s.newcomers).set({ hasStarted }).where(eq(s.newcomers.telegramId, user.id));
    return;
  }
  const admins = await db.select().from(s.employees).where(and(eq(s.employees.role, "admin"), eq(s.employees.isActive, true)));
  await Promise.all(admins.map((admin) => {
    const t = botMessages[admin.locale];
    const name = username ? `${displayName} (@${username})` : displayName;
    return telegram.send(admin.telegramId, t.newcomer(name, user.id), appButton(t.openAdmin, new URL("/admin", appUrl).href));
  }));
}
