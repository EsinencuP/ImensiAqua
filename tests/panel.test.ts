import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { adminCommand, type AdminCommand, type Person } from "@/lib/contracts";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { AppError } from "@/server/errors";
import { findEmployee, saveResponse, type Employee } from "@/server/ordering";
import { assertSession, endSession, openSession, PANEL, readClient, readSession, sessionCookie } from "@/server/panel";

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
const NOW = new Date("2026-12-24T08:00:00Z");
const PASSWORD = "вода-в-офис";
const minutes = (n: number) => new Date(+NOW + n * 60_000);
const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error instanceof AppError ? error.code : error));
const setPassword = (password: string | null) => runAdminCommand(db, admin, { action: "setPanelPassword", password }, NOW);
const run = (command: AdminCommand) => runAdminCommand(db, PANEL, command, NOW);
let admin: Employee;

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("truncate employees, rooms, schedule_slots, cycles, office_settings, newcomers, panel_sessions, login_attempts, audit_log cascade");
  await db.insert(s.employees).values([{ telegramId: 1, displayName: "Admin", role: "admin" }, { telegramId: 2, displayName: "Ana" }]);
  admin = await findEmployee(db, 1);
});

describe("panel password", () => {
  it("opens nothing until it is set, then only the right one works", async () => {
    expect(await codeOf(openSession(db, PASSWORD, "home", NOW))).toBe("unauthorized");
    await setPassword(PASSWORD);
    expect(await codeOf(openSession(db, "вода-в-офисе", "home", NOW))).toBe("unauthorized");
    expect(await codeOf(assertSession(db, await openSession(db, PASSWORD, "home", NOW), NOW))).toBe("ok");
  });
  it("is limited to ten attempts in fifteen minutes, also when they come together", async () => {
    await setPassword(PASSWORD);
    const codes = await Promise.all(Array.from({ length: 12 }, () => codeOf(openSession(db, "guess-guess", "home", NOW))));
    expect(codes.filter((code) => code === "unauthorized")).toHaveLength(10);
    expect(await codeOf(openSession(db, PASSWORD, "home", minutes(14)))).toBe("rate_limited");
    expect(await codeOf(openSession(db, PASSWORD, "home", minutes(16)))).toBe("ok");
  });
  it("lets others in while one client is guessing without end", async () => {
    await setPassword(PASSWORD);
    for (let i = 0; i < 320; i += 1) await codeOf(openSession(db, "guess-guess", "stranger", NOW));
    expect(await codeOf(openSession(db, PASSWORD, "home", NOW))).toBe("ok");
    const request = (ip: string) => new Request("https://a.test", { headers: { "x-real-ip": ip } });
    const same = (...ips: string[]) => new Set(ips.map((ip) => readClient(request(ip)))).size === 1;
    expect(same("2a01:4f8:1:2::1", "2a01:4f8:1:2:9:9:9:9")).toBe(true);
    expect(same("2a01:4f8::1", "2a01:4f8::a:b:c:d", "2A01:04F8:0:0000:1:2:3:4")).toBe(true);
    expect(same("::ffff:10.0.0.1", "10.0.0.1")).toBe(true);
    expect(same("2a01:4f8:0:1::1", "2a01:4f8:0:2::1")).toBe(false);
    expect(readClient(request("10.0.0.1"))).not.toBe(readClient(request("10.0.0.2")));
  });
  it.each([{ role: "employee" }, { isActive: false }, { telegramId: 10 }] as Partial<Person>[])("stops working when an administrator who knew it changes: %o", async (patch) => {
    const second: Person = { telegramId: 9, displayName: "Second", role: "admin", locale: "ru", isActive: true };
    const save = (id: string | null, person: Person) => runAdminCommand(db, admin, { action: "savePerson", id, person, placement: null }, NOW);
    const id = (await save(null, second)).people.find((p) => p.telegramId === 9)!.id;
    await setPassword(PASSWORD);
    const session = await openSession(db, PASSWORD, "home", NOW);
    await save(id, { ...second, displayName: "Renamed" });
    expect(await codeOf(assertSession(db, session, NOW))).toBe("ok");
    expect((await save(id, { ...second, ...patch })).panel).toEqual({ isReady: false, sessions: 0 });
    expect(await codeOf(assertSession(db, session, NOW))).toBe("unauthorized");
    expect(await codeOf(openSession(db, PASSWORD, "home", NOW))).toBe("unauthorized");
  });
  it("signs every browser out when it is changed or removed", async () => {
    await setPassword(PASSWORD);
    const first = await openSession(db, PASSWORD, "home", NOW);
    await setPassword("another-password");
    expect(await codeOf(assertSession(db, first, NOW))).toBe("unauthorized");
    expect(await codeOf(openSession(db, PASSWORD, "home", NOW))).toBe("unauthorized");
    const second = await openSession(db, "another-password", "home", NOW);
    await setPassword(null);
    expect(await codeOf(assertSession(db, second, NOW))).toBe("unauthorized");
    expect(await codeOf(openSession(db, "another-password", "home", NOW))).toBe("unauthorized");
  });
  it("must be long enough, is set only in Telegram by an administrator and is never stored or returned", async () => {
    expect(adminCommand.safeParse({ action: "setPanelPassword", password: "1234567" }).success).toBe(false);
    expect(await codeOf(run({ action: "setPanelPassword", password: PASSWORD }))).toBe("telegram_only");
    expect(await codeOf(runAdminCommand(db, await findEmployee(db, 2), { action: "setPanelPassword", password: PASSWORD }, NOW))).toBe("forbidden");
    await setPassword(PASSWORD);
    const session = await openSession(db, PASSWORD, "home", NOW);
    const [office] = await db.select().from(s.officeSettings);
    const state = await getAdminState(db, admin, NOW);
    expect(state.panel).toEqual({ isReady: true, sessions: 1 });
    const stored = JSON.stringify([office, await db.select().from(s.auditLog), await db.select().from(s.panelSessions), state]);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(session);
    expect(JSON.stringify(state)).not.toContain(office!.panelPasswordHash);
  });
});

describe("panel session", () => {
  it("lasts ninety days or until sign-out and travels in a protected cookie", async () => {
    await setPassword(PASSWORD);
    const session = await openSession(db, PASSWORD, "home", NOW);
    expect(await codeOf(assertSession(db, session, minutes(89 * 1440)))).toBe("ok");
    expect(await codeOf(assertSession(db, session, minutes(91 * 1440)))).toBe("unauthorized");
    await endSession(db, session);
    expect(await codeOf(assertSession(db, session, NOW))).toBe("unauthorized");

    const cookie = sessionCookie("abc");
    for (const part of ["__Host-", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) expect(cookie).toContain(part);
    expect(readSession(new Request("https://a.test", { headers: { cookie: `x=1; ${cookie.split(";")[0]}` } }))).toBe("abc");
    expect(readSession(new Request("https://a.test"))).toBeNull();
  });
  it("runs the office without being a person", async () => {
    await run({ action: "saveSlot", id: null, slot: { weekday: 4, opensAt: "09:00", closesAt: "18:00", reminders: [], deliveryWeekday: 5, deliveryTime: null, deliveryReminderAt: null } });
    const ana = (await db.select().from(s.employees)).find((e) => e.telegramId === 2)!;
    const person: Person = { telegramId: 2, displayName: "Ana", role: "employee", locale: "ru", isActive: true };
    let state = await run({ action: "savePerson", id: ana.id, person, placement: { number: "205", kind: "primary" } });
    expect(state).toMatchObject({ me: { id: null }, panel: null });

    const roomId = state.current!.rooms[0]!.id;
    state = await run({ action: "answerForRoom", roomId, water: 4, expectedVersion: 0 });
    expect(state.current!.rooms).toEqual([expect.objectContaining({ answeredBy: null, response: expect.objectContaining({ water: 4 }) })]);
    expect((await db.select().from(s.auditLog)).at(-1)).toMatchObject({ action: "answerForRoom", actorId: null });

    // The employee can still change an answer given in the panel, but the panel cannot pose as an employee.
    const target = { cycleId: state.current!.id, roomId };
    const command = { action: "submit", water: 2, expectedVersion: 1 } as const;
    expect(await codeOf(saveResponse(db, PANEL, target, command, () => NOW))).toBe("forbidden");
    expect(await codeOf(saveResponse(db, ana, target, command, () => NOW))).toBe("ok");
    expect((await getAdminState(db, PANEL, NOW)).current!.rooms[0]).toMatchObject({ answeredBy: "Ana", response: { water: 2 } });
  });
  it("cannot appoint or change administrators", async () => {
    const person = (patch: Partial<Person>): Person => ({ telegramId: 5, displayName: "New", role: "employee", locale: "ru", isActive: true, ...patch });
    const save = (id: string | null, patch: Partial<Person>) => codeOf(run({ action: "savePerson", id, placement: null, person: person(patch) }));
    const ana = await findEmployee(db, 2);
    expect(await save(null, {})).toBe("ok");
    expect(await save(null, { telegramId: 6, role: "admin" })).toBe("telegram_only");
    expect(await save(ana.id, { telegramId: 2, role: "admin" })).toBe("telegram_only");
    for (const patch of [{ role: "employee" }, { telegramId: 10 }, { isActive: false }] as Partial<Person>[]) {
      expect(await save(admin.id, { telegramId: 1, role: "admin", ...patch })).toBe("telegram_only");
    }
    expect(await save(admin.id, { telegramId: 1, role: "admin", displayName: "Renamed" })).toBe("ok");
  });
});
