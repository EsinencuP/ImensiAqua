import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { findEmployee, getState, saveResponse, updatePreferences, type Employee } from "@/server/ordering";

const OPENS = new Date("2026-12-24T07:00:00Z");
const CLOSES = new Date("2026-12-24T16:00:00Z");
const DURING = new Date("2026-12-24T12:00:00Z");
const LAST_MOMENT = new Date(+CLOSES - 1);

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
let ana: Employee;
let ion: Employee;
let room: string;
let otherRoom: string;
let cycleId: string;

const submit = (water: number, empties: number, expectedVersion: number) =>
  ({ action: "submit", water, empties, expectedVersion }) as const;
const withdraw = (expectedVersion: number) => ({ action: "withdraw", expectedVersion }) as const;
const save = (command: Parameters<typeof saveResponse>[3], options: { by?: Employee; roomId?: string; at?: Date } = {}) =>
  saveResponse(db, options.by ?? ana, { cycleId, roomId: options.roomId ?? room }, command, () => options.at ?? DURING);
const codeOf = (promise: Promise<unknown>) =>
  promise.then(() => "ok", (error: unknown) => (error instanceof AppError ? error.code : Promise.reject(error)));
const roomView = async (at = DURING) => (await getState(db, ana, at)).rooms.find((r) => r.id === room)!;

beforeAll(async () => {
  await migrate(drizzle(client), { migrationsFolder: "drizzle" });
});
afterAll(() => client.close());

beforeEach(async () => {
  await client.exec(`truncate rooms, employees, cycles, office_settings cascade`);
  await db.insert(s.officeSettings).values({ id: 1, maxWater: 20, maxEmpties: 40 });
  const rooms = await db.insert(s.rooms).values([{ number: "205" }, { number: "308" }]).returning();
  room = rooms[0]!.id;
  otherRoom = rooms[1]!.id;
  await db.insert(s.employees).values([
    { telegramId: 1, displayName: "Ana" }, { telegramId: 2, displayName: "Ion" },
    { telegramId: 3, displayName: "Former", isActive: false },
  ]);
  ana = await findEmployee(db, 1);
  ion = await findEmployee(db, 2);
  await db.insert(s.roomAssignments).values([
    { employeeId: ana.id, roomId: room, kind: "primary" }, { employeeId: ion.id, roomId: room, kind: "backup" },
  ]);
  const [cycle] = await db.insert(s.cycles).values({ status: "open", opensAt: OPENS, closesAt: CLOSES }).returning();
  cycleId = cycle!.id;
  await db.insert(s.cycleRooms).values([{ cycleId, roomId: room }, { cycleId, roomId: otherRoom }]);
});

describe("room answers", () => {
  it("replaces 3 with 5 and keeps the old version", async () => {
    await save(submit(3, 3, 0));
    expect(await save(submit(5, 4, 1))).toEqual({ state: "submitted", water: 5, empties: 4, version: 2 });
    expect(await db.select().from(s.responses)).toHaveLength(1);
    const history = await db.select().from(s.responseVersions).orderBy(asc(s.responseVersions.version));
    expect(history.map((v) => v.water)).toEqual([3, 5]);
  });

  it("separates no answer, no water and returns only", async () => {
    expect((await roomView()).response.state).toBe("none");
    expect(await save(submit(0, 0, 0))).toMatchObject({ state: "submitted", water: 0, empties: 0 });
    expect(await save(submit(0, 3, 1))).toMatchObject({ state: "submitted", water: 0, empties: 3 });
  });

  it("returns to no answer after withdrawal and allows a new answer", async () => {
    await save(submit(3, 0, 0));
    expect(await save(withdraw(1))).toEqual({ state: "none", water: 0, empties: 0, version: 2 });
    expect(await save(submit(2, 0, 2))).toMatchObject({ water: 2, version: 3 });
  });

  it("rejects a colleague's outdated edit and reports the current values", async () => {
    await save(submit(3, 3, 0));
    await save(submit(5, 3, 1), { by: ion });
    await expect(save(submit(4, 3, 1))).rejects.toMatchObject({
      code: "conflict", details: { current: { water: 5, version: 2 } },
    });
    expect(await codeOf(save(submit(7, 0, 0)))).toBe("conflict");
  });

  it("treats a repeated identical request as saved once", async () => {
    await Promise.all([save(submit(3, 1, 0)), save(submit(3, 1, 0))]);
    expect(await db.select().from(s.responseVersions)).toHaveLength(1);
  });
});

describe("closing time", () => {
  it("accepts the last moment and refuses the exact closing time", async () => {
    await save(submit(1, 0, 0), { at: LAST_MOMENT });
    expect(await codeOf(save(submit(2, 0, 1), { at: CLOSES }))).toBe("closed");
    expect(await codeOf(save(withdraw(1), { at: CLOSES }))).toBe("closed");
    expect((await getState(db, ana, CLOSES)).cycle?.isOpen).toBe(false);
  });

  it("refuses a cycle that was closed early", async () => {
    await db.update(s.cycles).set({ status: "closed" }).where(eq(s.cycles.id, cycleId));
    expect(await codeOf(save(submit(1, 0, 0)))).toBe("closed");
  });
});

describe("access", () => {
  it("shows and changes only assigned rooms", async () => {
    expect((await getState(db, ana, DURING)).rooms.map((r) => r.number)).toEqual(["205"]);
    expect(await codeOf(save(submit(1, 0, 0), { roomId: otherRoom }))).toBe("forbidden");
    expect(await codeOf(updatePreferences(db, ana, { preferredRoomId: otherRoom }))).toBe("forbidden");
  });

  it("refuses unknown and deactivated people", async () => {
    await expect(findEmployee(db, 99)).rejects.toMatchObject({ code: "unknown_user", details: { telegramId: 99 } });
    expect(await codeOf(findEmployee(db, 3))).toBe("unknown_user");
  });

  it("refuses rooms excluded from the cycle", async () => {
    await db.update(s.cycleRooms).set({ excludedReason: "repair" }).where(eq(s.cycleRooms.roomId, room));
    expect((await roomView()).expected).toBe(false);
    expect(await codeOf(save(submit(1, 0, 0)))).toBe("forbidden");
  });
});

it("enforces limits, with empties independent of water", async () => {
  expect(await codeOf(save(submit(21, 0, 0)))).toBe("invalid");
  expect(await codeOf(save(submit(1, 41, 0)))).toBe("invalid");
  expect(await codeOf(save(submit(1, 40, 0)))).toBe("ok");
});

it("offers the latest earlier order that included water", async () => {
  for (const [daysAgo, water] of [[7, 4], [3, 6], [1, 0]] as const) {
    const opensAt = new Date(+OPENS - daysAgo * 86_400_000);
    const [past] = await db.insert(s.cycles)
      .values({ status: "archived", opensAt, closesAt: new Date(+opensAt + 3_600_000) }).returning();
    await db.insert(s.cycleRooms).values({ cycleId: past!.id, roomId: room });
    await db.insert(s.responses).values({
      cycleId: past!.id, roomId: room, status: "submitted", water, empties: 1, updatedBy: ana.id, source: "mini_app",
    });
  }
  await save(submit(9, 9, 0));
  expect((await roomView()).previous).toEqual({ water: 6, empties: 1 });
});
