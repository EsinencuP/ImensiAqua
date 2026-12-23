import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { answerUpdate, isFromTelegram } from "@/server/bot";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { registerNewcomer } from "@/server/newcomers";
import { announceAssignments } from "@/server/notify";
import { findEmployee } from "@/server/ordering";
import type { Button, Telegram } from "@/server/telegram";
import { webhookSecret } from "@/server/webhook-secret";

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
let sent: { chatId: number; text: string; button?: Button }[] = [];
const telegram: Telegram = {
  getBot: async () => ({ username: "test_bot", hasMainApp: false }),
  send: async (chatId, text, button) => { sent.push({ chatId, text, button }); return { status: "sent" }; },
};
const options = { getDb: async () => db, appUrl: "https://app.test/", firstAdminId: "1", telegram };
const start = (id: number, { text = "/start", type = "private", language_code = "ru" } = {}) =>
  ({ update_id: 1, message: { message_id: 1, text, chat: { id, type }, from: { id, first_name: "Ion", language_code } } });

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  sent = [];
  await client.exec("truncate employees, office_settings, newcomers, rooms, cycles cascade");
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
  it("sends people who write an order as text to the app", async () => {
    const answer = await answerUpdate(start(2, { text: "205 - 3" }), options);
    expect(answer).toMatchObject({ text: expect.stringContaining("nu se primesc cereri"), reply_markup: expect.anything() });
  });
  it("does not promise access to a deactivated person", async () => {
    expect((await answerUpdate(start(3), options))?.text).toContain("доступ закрыт");
    expect(sent).toEqual([]);
  });
  it("ignores groups, other messages and malformed updates", async () => {
    for (const update of [start(2, { type: "group" }), start(2, { type: "group", text: "hi" }), {}, null]) {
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

describe("a new colleague", () => {
  const now = new Date("2026-12-24T08:00:00Z");
  const person = { telegramId: 50, displayName: "Ion", role: "employee" as const, locale: "ru" as const, isActive: true };

  it("is reported to administrators once and appears in the panel until added", async () => {
    await answerUpdate(start(50), options);
    await answerUpdate(start(50), options);
    expect(sent).toEqual([{ chatId: 4, text: expect.stringMatching(/Ion[^]*50/), button: expect.objectContaining({ web_app: { url: "https://app.test/admin" } }) }]);

    const admin = await findEmployee(db, 4);
    expect((await getAdminState(db, admin, now)).newcomers).toEqual([{ telegramId: 50, displayName: "Ion", username: null, locale: "ru" }]);
    const state = await runAdminCommand(db, admin, { action: "savePerson", id: null, person, placement: null }, now);
    expect(state.newcomers).toEqual([]);
    // They started the bot before being added, so reminders will reach them.
    expect(state.people.find((p) => p.telegramId === 50)?.botConnected).toBe(true);
    const other = await runAdminCommand(db, admin, { action: "savePerson", id: null, person: { ...person, telegramId: 51 }, placement: null }, now);
    expect(other.people.find((p) => p.telegramId === 51)?.botConnected).toBe(false);
  });
  it("who only opened the app is reported once and still has to press Start", async () => {
    const admin = await findEmployee(db, 4);
    await registerNewcomer(db, { id: 50, first_name: "Ion" }, false, telegram, "https://app.test/");
    const save = async () => (await runAdminCommand(db, admin, { action: "savePerson", id: null, person, placement: null }, now)).people.find((p) => p.telegramId === 50);
    expect((await save())?.botConnected).toBe(false);
    await client.exec("delete from employees where telegram_id = 50");
    await answerUpdate(start(50), options);
    expect(sent).toHaveLength(1);
    expect((await save())?.botConnected).toBe(true);
  });
  it("can be hidden", async () => {
    await answerUpdate(start(50), options);
    const state = await runAdminCommand(db, await findEmployee(db, 4), { action: "hideNewcomer", telegramId: 50 }, now);
    expect(state.newcomers).toEqual([]);
  });
  it("learns about a room when assigned, and only then", async () => {
    const admin = await findEmployee(db, 4);
    const ana = await findEmployee(db, 2);
    const save = (id: string | null, primaryId: string | null, backupIds: string[]) => runAdminCommand(db, admin, {
      action: "saveRoom", id, room: { number: "301", floor: null, department: null, isActive: true, primaryId, backupIds },
    }, now, { onAssigned: (list) => announceAssignments(db, telegram, "https://app.test/", list) });

    const { rooms, people } = await save(null, ana.id, [admin.id]);
    expect(sent).toEqual([{ chatId: 2, text: expect.stringContaining("Sunteți responsabil pentru biroul 301"), button: expect.anything() }]);
    expect(people.find((p) => p.id === ana.id)?.botConnected).toBe(true);
    await save(rooms[0]!.id, admin.id, [ana.id]);
    expect(sent).toHaveLength(1);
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
