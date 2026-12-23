import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Slot } from "@/lib/contracts";
import { officeInstant } from "@/lib/office-time";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { runTick } from "@/server/notify";
import { findEmployee, getState, saveResponse } from "@/server/ordering";
import type { Button, SendResult, Telegram } from "@/server/telegram";

// 2026-12-24 is a Thursday.
const at = (time: string, day = "2026-12-24") => officeInstant(day, time);
const GROUP = -100;
const [ADMIN, ANA, ION] = [1, 2, 3];
const SLOT: Slot = {
  weekday: 4, opensAt: "09:00", closesAt: "18:00",
  reminders: [{ audience: "primary", time: "15:00" }, { audience: "group", time: "16:30" }, { audience: "backup", time: "17:30" }],
  deliveryWeekday: 5, deliveryTime: "10:00", deliveryReminderAt: "09:00",
};

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
let sent: { chatId: number; text: string; button?: Button }[] = [];
let results: Record<number, SendResult> = {};
const telegram: Telegram = {
  getBot: async () => ({ username: "test_bot", hasMainApp: false }),
  send: async (chatId, text, button) => {
    const result = results[chatId] ?? { status: "sent" };
    if (result.status !== "retry") sent.push({ chatId, text, button });
    return result;
  },
};
const tick = async (now: Date) => { sent = []; await runTick(db, now, telegram, "https://app.test/"); return sent; };
const to = (chatId: number) => sent.filter((message) => message.chatId === chatId).map(({ text }) => text);

async function answer(telegramId: number, number: string, water: number, empties: number, now: Date) {
  const employee = await findEmployee(db, telegramId);
  const state = await getState(db, employee, now);
  const room = state.rooms.find((r) => r.number === number)!;
  await saveResponse(db, employee, { cycleId: state.cycle!.id, roomId: room.id }, { action: "submit", water, empties, expectedVersion: room.response.version }, () => now);
}

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  results = {};
  await client.exec("truncate rooms, employees, cycles, office_settings, schedule_slots, audit_log, notifications cascade");
  const people = await db.insert(s.employees).values([
    { telegramId: ADMIN, displayName: "Admin", role: "admin" }, { telegramId: ANA, displayName: "Ana", locale: "ro" }, { telegramId: ION, displayName: "Ion" },
  ]).returning();
  const [, ana, ion] = people;
  const rooms = await db.insert(s.rooms).values([{ number: "101" }, { number: "102" }, { number: "103" }]).returning();
  await db.insert(s.roomAssignments).values([
    { roomId: rooms[0]!.id, employeeId: ana!.id, kind: "primary" }, { roomId: rooms[1]!.id, employeeId: ana!.id, kind: "primary" },
    { roomId: rooms[2]!.id, employeeId: ion!.id, kind: "primary" }, { roomId: rooms[0]!.id, employeeId: ion!.id, kind: "backup" },
  ]);
  await db.insert(s.officeSettings).values({ id: 1, groupChatId: GROUP, groupTitle: "Office" });
  await db.insert(s.scheduleSlots).values(SLOT);
});

describe("runTick", () => {
  it("announces the opening once, even when runs repeat and overlap", async () => {
    expect(await tick(at("08:45"))).toEqual([]);
    sent = [];
    await Promise.all([1, 2, 3].map(() => runTick(db, at("09:00"), telegram, "https://app.test/")));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chatId: GROUP, text: expect.stringContaining("до 18:00"), button: { url: "https://t.me/test_bot?start=order" } });
    expect(await tick(at("09:15"))).toEqual([]);
  });

  it("reminds only people whose rooms have not answered, in one message each", async () => {
    await tick(at("09:00"));
    await answer(ION, "103", 0, 0, at("10:00"));
    await tick(at("15:00"));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chatId: ANA, text: expect.stringMatching(/101, 102 încă nu au răspuns/), button: { web_app: { url: "https://app.test/" } } });

    await answer(ANA, "102", 2, 1, at("16:00"));
    await tick(at("16:30"));
    expect(sent.map(({ chatId }) => chatId)).toEqual([GROUP]);
    expect(sent[0]!.text).toContain("не ответили кабинеты: 101.");

    await tick(at("17:30"));
    expect(sent.map(({ chatId }) => chatId).sort()).toEqual([ANA, ION]);
    expect(to(ION)[0]).toContain("Кабинет 101 ещё не ответил");
  });

  it("does not send a reminder long after its time", async () => {
    await tick(at("09:00"));
    expect(await tick(at("15:45"))).toEqual([]);
  });

  it("publishes totals after closing and keeps a refusal apart from silence", async () => {
    await tick(at("09:00"));
    await answer(ANA, "101", 3, 2, at("10:00"));
    await answer(ANA, "102", 0, 0, at("10:00"));
    await tick(at("18:00"));
    expect(to(GROUP)).toHaveLength(1);
    const [text] = to(GROUP);
    for (const part of ["24.12.2026", "3 бутыли", "Пустых к возврату: 2", "2 из 3", "Кабинет 101: вода 3, пустые 2", "Вода не нужна: 102", "Нет ответа: 103"]) expect(text).toContain(part);
    expect(await tick(at("18:15"))).toEqual([]);
  });

  it("announces a reopened collection and sends new totals", async () => {
    await tick(at("09:00"));
    await tick(at("18:00"));
    const admin = await findEmployee(db, ADMIN);
    await db.update(s.scheduleSlots).set({ closesAt: "20:00" });
    await runAdminCommand(db, admin, { action: "reopenCycle" }, at("18:30"));
    await tick(at("18:45"));
    expect(to(GROUP)).toEqual([expect.stringContaining("снова открыт до 20:00")]);
    expect(await tick(at("19:00"))).toEqual([]);
    await tick(at("20:00"));
    expect(to(GROUP)).toEqual([expect.stringContaining("Предварительные итоги")]);
  });

  it("reminds about empties on the delivery day only when something was requested", async () => {
    await tick(at("09:00"));
    expect(await tick(at("09:00", "2026-12-25"))).toEqual([]);
    await db.update(s.cycles).set({ status: "open" }).where(eq(s.cycles.orderDate, "2026-12-24"));
    await answer(ANA, "101", 1, 0, at("10:00"));
    await tick(at("09:00", "2026-12-25"));
    expect(to(GROUP)).toEqual([expect.stringContaining("Сегодня доставка воды, ориентировочно в 10:00")]);
    expect(await tick(at("09:15", "2026-12-25"))).toEqual([]);
  });

  it("tells administrators who could not be reached, once", async () => {
    await tick(at("09:00"));
    results = { [ANA]: { status: "failed", error: "403 blocked" } };
    await tick(at("15:00"));
    expect(to(ADMIN)).toEqual([expect.stringContaining("Не получили напоминание: Ana")]);
    expect(await tick(at("15:15"))).toEqual([]);
    const people = await db.select().from(s.employees);
    expect(people.map((p) => [p.telegramId, p.botConnected]).sort()).toEqual([[ADMIN, false], [ANA, false], [ION, true]]);
  });

  it("repeats a message Telegram did not accept, but not one with an unknown outcome", async () => {
    results = { [GROUP]: { status: "retry", error: "429" } };
    expect(await tick(at("09:00"))).toEqual([]);
    results = { [GROUP]: { status: "unknown", error: "TimeoutError" } };
    await tick(at("09:15"));
    expect(to(GROUP)).toHaveLength(1);
    expect(to(ADMIN)).toEqual([expect.stringContaining("общий чат не отправлено")]);
    results = {};
    expect(await tick(at("09:30"))).toEqual([]);
  });

  it("works without a group and uses the group's language", async () => {
    await db.update(s.officeSettings).set({ groupChatId: null });
    expect(await tick(at("09:00"))).toEqual([]);
    await db.update(s.officeSettings).set({ groupChatId: GROUP, groupLocale: "ro" });
    await tick(at("09:15"));
    expect(to(GROUP)).toEqual([expect.stringContaining("a început colectarea")]);
  });

  it("shows administrators whether the job is running", async () => {
    const admin = await findEmployee(db, ADMIN);
    expect((await getAdminState(db, admin, at("09:00"))).notifications.isRunning).toBe(false);
    await tick(at("09:00"));
    expect((await getAdminState(db, admin, at("09:30"))).notifications).toEqual({ isRunning: true, botUsername: "test_bot", group: { title: "Office", locale: "ru" } });
    expect((await getAdminState(db, admin, at("10:00"))).notifications.isRunning).toBe(false);
  });
});
