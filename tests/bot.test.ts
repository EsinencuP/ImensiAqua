import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { answerUpdate, isFromTelegram } from "@/server/bot";
import { webhookSecret } from "@/server/webhook-secret";

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
const options = { getDb: async () => db, appUrl: "https://app.test/", firstAdminId: "1" };
const start = (id: number, { text = "/start", type = "private", language_code = "ru" } = {}) =>
  ({ update_id: 1, message: { message_id: 1, text, chat: { id, type }, from: { id, first_name: "Ion", language_code } } });

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("truncate employees, office_settings cascade");
  await db.insert(s.employees).values([
    { telegramId: 2, displayName: "Ana", locale: "ro" }, { telegramId: 3, displayName: "Gone", isActive: false }, { telegramId: 4, displayName: "Admin", role: "admin" },
  ]);
});

describe("answerUpdate", () => {
  it("gives an employee a button that opens the app, in their language", async () => {
    expect((await db.select().from(s.employees)).find((e) => e.telegramId === 2)?.botConnected).toBe(false);
    expect(await answerUpdate(start(2), options)).toMatchObject({
      method: "sendMessage", chat_id: 2, text: expect.stringContaining("Bună ziua"),
      reply_markup: { inline_keyboard: [[{ web_app: { url: "https://app.test/" } }]] },
    });
    expect((await db.select().from(s.employees)).find((e) => e.telegramId === 2)?.botConnected).toBe(true);
  });
  it("lets the configured first administrator in", async () => {
    expect(await answerUpdate(start(1, { text: "/start hello" }), options)).toHaveProperty("reply_markup");
    expect((await db.select().from(s.employees)).find((e) => e.telegramId === 1)?.role).toBe("admin");
  });
  it.each([3, 99])("tells person %i without access their ID and gives no button", async (id) => {
    const answer = await answerUpdate(start(id), options);
    expect(answer?.text).toContain(String(id));
    expect(answer).not.toHaveProperty("reply_markup");
  });
  it("ignores groups, other messages and malformed updates", async () => {
    for (const update of [start(2, { type: "group" }), start(2, { text: "hi" }), start(2, { text: "/started" }), {}, null]) {
      expect(await answerUpdate(update, options)).toBeNull();
    }
  });
  it("still answers when the database is unavailable", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await answerUpdate(start(2, { language_code: "ro-MD" }), { ...options, getDb: () => Promise.reject(new Error("down")) });
    expect(answer?.text).toContain("temporar indisponibil");
    log.mockRestore();
  });
});

describe("office chat", () => {
  const added = (from: number, chatId = -10, status = "member") =>
    ({ my_chat_member: { chat: { id: chatId, type: "group", title: "Office" }, from: { id: from }, new_chat_member: { status } } });
  const chat = async () => (await db.select().from(s.officeSettings))[0]?.groupChatId ?? null;

  it("is connected when an administrator adds the bot, and only then", async () => {
    expect(await answerUpdate(added(2), options)).toBeNull();
    expect(await chat()).toBeNull();
    expect(await answerUpdate(added(4), options)).toMatchObject({ chat_id: -10, text: expect.stringContaining("подключён") });
    expect(await chat()).toBe(-10);
  });
  it("moves only on an explicit command from an administrator", async () => {
    await answerUpdate(added(4), options);
    await answerUpdate(added(4, -20), options);
    expect(await chat()).toBe(-10);
    const command = (id: number) => ({ message: { text: "/start@test_bot connect", chat: { id: -20, type: "supergroup", title: "New" }, from: { id } } });
    await answerUpdate(command(2), options);
    expect(await chat()).toBe(-10);
    await answerUpdate(command(4), options);
    expect(await chat()).toBe(-20);
  });
  it("follows an upgrade to a supergroup and is cleared when the bot is removed", async () => {
    await answerUpdate(added(4), options);
    await answerUpdate({ message: { chat: { id: -10 }, migrate_to_chat_id: -100 } }, options);
    expect(await chat()).toBe(-100);
    await answerUpdate(added(4, -100, "kicked"), options);
    expect(await chat()).toBeNull();
  });
});

it("accepts only calls that carry the webhook secret", () => {
  const request = (secret?: string) =>
    new Request("https://app.test", { headers: secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {} });
  expect(isFromTelegram(request(webhookSecret("1:a")), "1:a")).toBe(true);
  expect(isFromTelegram(request(webhookSecret("2:b")), "1:a")).toBe(false);
  expect(isFromTelegram(request(), "1:a")).toBe(false);
});
