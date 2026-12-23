import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { adminCommand, type AdminCommand, type Room, type Slot } from "@/lib/contracts";
import { officeInstant } from "@/lib/office-time";
import { ensureFirstAdmin, getAdminState, runAdminCommand, type Assignment } from "@/server/admin";
import { AppError } from "@/server/errors";
import { findEmployee, getState, saveResponse, type Employee } from "@/server/ordering";
import { syncCycles } from "@/server/schedule";

// 2026-12-24 is a Thursday.
const at = (time: string, day = "2026-12-24") => officeInstant(day, time);
const THURSDAY: Slot = {
  weekday: 4, opensAt: "09:00", closesAt: "18:00", reminders: [{ audience: "primary", time: "15:00" }],
  deliveryWeekday: 5, deliveryTime: "10:00", deliveryReminderAt: "09:00",
};
const ROOM: Room = { number: "101", floor: null, department: null, isActive: true, primaryId: null, backupIds: [] };

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
let admin: Employee;
let ana: Employee;

const run = (command: AdminCommand, now = at("08:00"), by = admin) => runAdminCommand(db, by, command, now);
const codeOf = (promise: Promise<unknown>) =>
  promise.then(() => "ok", (error: unknown) => (error instanceof AppError ? error.code : Promise.reject(error)));
const cycles = () => db.select().from(s.cycles).orderBy(asc(s.cycles.opensAt));
const saveSlot = (slot: Partial<Slot> = {}, id: string | null = null, now?: Date) =>
  run({ action: "saveSlot", id, slot: { ...THURSDAY, ...slot } }, now);

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("truncate rooms, employees, cycles, office_settings, schedule_slots, audit_log cascade");
  await db.insert(s.employees).values([
    { telegramId: 1, displayName: "Admin", role: "admin" }, { telegramId: 2, displayName: "Ana" },
  ]);
  admin = await findEmployee(db, 1);
  ana = await findEmployee(db, 2);
});

describe("schedule", () => {
  it("opens and closes collections by the office clock, without duplicates", async () => {
    await run({ action: "saveRoom", id: null, room: ROOM });
    await saveSlot();
    for (const now of [at("08:59"), at("09:00"), at("09:00"), at("12:00")]) await syncCycles(db, now);
    let rows = await cycles();
    expect(rows.map((c) => [c.orderDate, c.status])).toEqual([["2026-12-24", "open"], ["2026-12-31", "planned"]]);
    expect(rows[0]).toMatchObject({ closesAt: at("18:00"), deliveryDate: "2026-12-25", deliveryTime: "10:00" });
    expect(await db.select().from(s.cycleRooms)).toHaveLength(1);

    await Promise.all([syncCycles(db, at("18:00")), syncCycles(db, at("18:00"))]);
    rows = await cycles();
    expect(rows.map((c) => c.status)).toEqual(["closed", "planned"]);
  });

  it("applies a new closing time to the running collection, never to a closed one", async () => {
    const id = (await saveSlot()).slots[0]!.id;
    await syncCycles(db, at("10:00"));
    expect((await saveSlot({ closesAt: "17:00" }, id, at("16:00"))).current).toMatchObject({ isOpen: true, closesAt: at("17:00").toISOString() });
    await syncCycles(db, at("17:00"));
    const state = await saveSlot({ closesAt: "20:00" }, id, at("17:30"));
    expect(state.current).toMatchObject({ isOpen: false, closesAt: at("17:00").toISOString(), canReopen: true });

    const reopened = await run({ action: "reopenCycle" }, at("17:31"));
    expect(reopened.current).toMatchObject({ isOpen: true, closesAt: at("20:00").toISOString() });
    expect(await codeOf(run({ action: "reopenCycle" }, at("17:32")))).toBe("invalid");
  });

  it("shows the open collection even when a closed one started later", async () => {
    await db.insert(s.cycles).values({ status: "closed", opensAt: at("10:00"), closesAt: at("11:00") });
    const state = await saveSlot({}, null, at("12:00"));
    expect(state.current).toMatchObject({ isOpen: true, opensAt: at("09:00").toISOString() });
    expect((await getState(db, ana, at("12:00"))).cycle?.isOpen).toBe(true);
  });

  it("closes at once when the new closing time has passed", async () => {
    const id = (await saveSlot()).slots[0]!.id;
    await syncCycles(db, at("10:00"));
    expect((await saveSlot({ closesAt: "12:00", reminders: [] }, id, at("13:00"))).current).toMatchObject({ isOpen: false });
  });

  it("moves planned collections with the schedule and drops deleted days", async () => {
    const id = (await saveSlot()).slots[0]!.id;
    await saveSlot({ weekday: 5, deliveryWeekday: 5 }, id);
    expect((await cycles()).map((c) => [c.orderDate, c.deliveryDate])).toEqual([["2026-12-25", "2027-01-01"], ["2027-01-01", "2027-01-08"]]);
    await run({ action: "deleteSlot", id });
    expect(await cycles()).toEqual([]);
  });

  it("skips a single date and brings it back, without touching the weekly day", async () => {
    const saved = await saveSlot();
    const { id } = saved.upcoming[0]!;
    const skipped = await run({ action: "skipCycle", id, skip: true });
    expect(skipped.upcoming.map((c) => [c.orderDate, c.isSkipped])).toEqual([["2026-12-24", true], ["2026-12-31", false]]);
    expect(skipped.next?.opensAt).toBe(at("09:00", "2026-12-31").toISOString());
    await syncCycles(db, at("10:00"));
    expect((await cycles()).map((c) => c.status)).toEqual(["cancelled", "planned"]);
    expect(await codeOf(run({ action: "skipCycle", id, skip: false }, at("10:00")))).toBe("invalid");

    const other = skipped.upcoming[1]!.id;
    await run({ action: "skipCycle", id: other, skip: true }, at("10:00"));
    expect((await run({ action: "skipCycle", id: other, skip: false }, at("10:00"))).upcoming).toMatchObject([{ isSkipped: false }]);
    await run({ action: "skipCycle", id: other, skip: true }, at("10:00"));
    expect((await run({ action: "deleteSlot", id: saved.slots[0]!.id }, at("10:00"))).upcoming).toEqual([]);
  });

  it("does not remove a running collection when its day is deleted", async () => {
    const id = (await saveSlot()).slots[0]!.id;
    await syncCycles(db, at("10:00"));
    await run({ action: "deleteSlot", id }, at("11:00"));
    expect((await cycles()).map((c) => c.status)).toEqual(["open"]);
  });

  it("records a collection missed during downtime as closed", async () => {
    await saveSlot();
    await syncCycles(db, at("10:00", "2026-12-26"));
    expect((await cycles())[0]).toMatchObject({ orderDate: "2026-12-24", status: "closed" });
  });

  it("rejects impossible times and a second collection on one day", async () => {
    const valid = (slot: Partial<Slot>) => adminCommand.safeParse({ action: "saveSlot", id: null, slot: { ...THURSDAY, ...slot } }).success;
    expect(valid({})).toBe(true);
    expect(valid({ closesAt: "09:00", reminders: [] })).toBe(false);
    expect(valid({ reminders: [{ audience: "group", time: "18:00" }] })).toBe(false);
    expect(valid({ reminders: [{ audience: "group", time: "15:10" }] })).toBe(false);
    expect(valid({ deliveryReminderAt: "09:05" })).toBe(false);
    expect(valid({ opensAt: "25:00" })).toBe(false);
    await saveSlot();
    expect(await codeOf(saveSlot())).toBe("duplicate");
  });
});

describe("rooms and people", () => {
  it("lets a newly added room answer in the running collection", async () => {
    await saveSlot();
    await syncCycles(db, at("10:00"));
    const now = at("11:00");
    await run({ action: "saveRoom", id: null, room: { ...ROOM, primaryId: ana.id } }, now);
    const state = await getState(db, ana, now);
    expect(state.rooms).toMatchObject([{ number: "101", expected: true }]);
    await saveResponse(db, ana, { cycleId: state.cycle!.id, roomId: state.rooms[0]!.id },
      { action: "submit", water: 2, expectedVersion: 0 }, () => now);
  });

  it("stops waiting for a disabled room", async () => {
    await saveSlot();
    const id = (await run({ action: "saveRoom", id: null, room: ROOM })).rooms[0]!.id;
    await syncCycles(db, at("10:00"));
    await run({ action: "saveRoom", id, room: { ...ROOM, isActive: false } }, at("11:00"));
    expect((await db.select().from(s.cycleRooms))[0]!.excludedReason).toBe("room_disabled");
  });

  it("replaces the people responsible for a room and rejects duplicates", async () => {
    const id = (await run({ action: "saveRoom", id: null, room: { ...ROOM, primaryId: ana.id } })).rooms[0]!.id;
    const state = await run({ action: "saveRoom", id, room: { ...ROOM, primaryId: admin.id, backupIds: [ana.id] } });
    expect(state.rooms[0]).toMatchObject({ primaryId: admin.id, backupIds: [ana.id] });
    expect(await codeOf(run({ action: "saveRoom", id: null, room: ROOM }))).toBe("duplicate");
  });

  it("puts a new person into a room in one step", async () => {
    const add = async (telegramId: number, number: string, kind: "primary" | "backup") => {
      const assigned: Assignment[] = [];
      const state = await runAdminCommand(db, admin, {
        action: "savePerson", id: null, placement: { number, kind },
        person: { telegramId, displayName: `P${telegramId}`, role: "employee", locale: "ru", isActive: true },
      }, at("08:00"), { onAssigned: async (list) => { assigned.push(...list); } });
      return { room: state.rooms.find((r) => r.number === "12-A"), assigned, id: state.people.find((p) => p.telegramId === telegramId)!.id };
    };
    const first = await add(10, "12-A", "primary");
    expect(first.room).toMatchObject({ isActive: true, primaryId: first.id, backupIds: [] });
    expect(first.assigned).toEqual([{ employeeId: first.id, roomNumber: "12-A", kind: "primary" }]);
    const second = await add(11, "12-a", "backup");
    expect(second.room).toMatchObject({ primaryId: first.id, backupIds: [second.id] });
    // A new main person does not take access away from the previous one.
    const third = await add(12, "12-A", "primary");
    expect(third.room?.primaryId).toBe(third.id);
    expect([...third.room!.backupIds].sort()).toEqual([first.id, second.id].sort());

    await run({ action: "saveRoom", id: third.room!.id, room: { ...ROOM, number: "12-A", isActive: false } });
    expect(await codeOf(add(13, "12-A", "backup"))).toBe("room_disabled");
    expect(await codeOf(findEmployee(db, 13))).toBe("unknown_user");
  });

  it("answers for a room, also after closing, without overwriting a newer answer", async () => {
    await saveSlot();
    const roomId = (await run({ action: "saveRoom", id: null, room: { ...ROOM, primaryId: ana.id } })).rooms[0]!.id;
    await syncCycles(db, at("10:00"));
    const answer = (water: number, expectedVersion: number, now: Date) => run({ action: "answerForRoom", roomId, water, expectedVersion }, now);
    expect((await answer(3, 0, at("11:00"))).current?.rooms).toMatchObject([{ number: "101", answeredBy: "Admin", response: { water: 3, version: 1 } }]);
    await syncCycles(db, at("18:00"));
    expect((await answer(4, 1, at("18:30"))).current?.rooms[0]?.response).toMatchObject({ water: 4, version: 2 });
    expect(await codeOf(answer(9, 1, at("18:31")))).toBe("conflict");
    expect(await codeOf(answer(21, 2, at("18:31")))).toBe("invalid");
  });

  it("records who changed what", async () => {
    const id = (await saveSlot()).slots[0]!.id;
    await saveSlot({ closesAt: "17:00" }, id);
    const log = await db.select().from(s.auditLog).where(eq(s.auditLog.entityId, id)).orderBy(asc(s.auditLog.createdAt));
    expect(log[1]).toMatchObject({ actorId: admin.id, before: { closesAt: "18:00" }, after: { closesAt: "17:00" } });
  });
});

describe("administrator access", () => {
  it("refuses employees", async () => {
    expect(await codeOf(getAdminState(db, ana, at("10:00")))).toBe("forbidden");
    expect(await codeOf(run({ action: "saveRoom", id: null, room: ROOM }, at("10:00"), ana))).toBe("forbidden");
    expect(await db.select().from(s.rooms)).toEqual([]);
  });

  it("does not let administrators lock themselves out", async () => {
    const person = { telegramId: 1, displayName: "Admin", role: "employee", locale: "ru", isActive: true } as const;
    expect(await codeOf(run({ action: "savePerson", id: admin.id, person, placement: null }))).toBe("self_lockout");
  });

  it("creates the first administrator only for the configured Telegram ID", async () => {
    await ensureFirstAdmin(db, { id: 50 }, "51");
    await ensureFirstAdmin(db, { id: 50 }, undefined);
    expect(await codeOf(findEmployee(db, 50))).toBe("unknown_user");
    await ensureFirstAdmin(db, { id: 50, first_name: "Eva" }, "50");
    expect(await findEmployee(db, 50)).toMatchObject({ role: "admin", displayName: "Eva" });
    await ensureFirstAdmin(db, { id: 2 }, "2");
    expect((await findEmployee(db, 2)).role).toBe("employee");
  });
});
