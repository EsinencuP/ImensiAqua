import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { AdminCommand, Person } from "@/lib/contracts";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { AppError } from "@/server/errors";
import { findEmployee, type Employee } from "@/server/ordering";
import { createAccess, endSession, findWebAdmin, openSession, readSession, sessionCookie } from "@/server/web-access";

const client = new PGlite();
const db = drizzle(client, { schema: s }) as unknown as Db;
const NOW = new Date("2026-12-24T08:00:00Z");
const later = (days: number) => new Date(+NOW + days * 86_400_000);
const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error instanceof AppError ? error.code : error));
let admin: Employee;

beforeAll(async () => { await migrate(drizzle(client), { migrationsFolder: "drizzle" }); });
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("truncate employees, office_settings, newcomers cascade");
  await db.insert(s.employees).values([{ telegramId: 1, displayName: "Admin", role: "admin" }, { telegramId: 2, displayName: "Ana" }]);
  admin = await findEmployee(db, 1);
});

describe("sign-in link", () => {
  it("works once, even for two attempts at the same time", async () => {
    const token = await createAccess(db, admin, "Laptop", NOW);
    const sessions = await Promise.all([openSession(db, token, NOW), openSession(db, token, NOW)]);
    expect(sessions.filter(Boolean)).toHaveLength(1);
    expect(await findWebAdmin(db, sessions.find(Boolean)!, NOW)).toMatchObject({ webLabel: "Laptop", employee: { id: admin.id } });
    expect(await openSession(db, token, NOW)).toBeNull();
  });
  it("expires after three days, and a session after ninety", async () => {
    expect(await openSession(db, await createAccess(db, admin, "Late", NOW), later(3.01))).toBeNull();
    const session = (await openSession(db, await createAccess(db, admin, "Laptop", NOW), NOW))!;
    expect(await codeOf(findWebAdmin(db, session, later(89)))).toBe("ok");
    expect(await codeOf(findWebAdmin(db, session, later(91)))).toBe("unauthorized");
  });
  it("cannot be used as a session, and nothing secret is stored", async () => {
    const token = await createAccess(db, admin, "Laptop", NOW);
    expect(await codeOf(findWebAdmin(db, token, NOW))).toBe("unauthorized");
    const session = (await openSession(db, token, NOW))!;
    const stored = JSON.stringify([await db.select().from(s.webAccess), await db.select().from(s.auditLog)]);
    expect(stored).not.toContain(token);
    expect(stored).not.toContain(session);
  });
  it("can be created only by an administrator", async () => {
    expect(await codeOf(createAccess(db, await findEmployee(db, 2), "Mine", NOW))).toBe("forbidden");
  });
});

describe("browser session", () => {
  const open = async () => (await openSession(db, await createAccess(db, admin, "Laptop", NOW), NOW))!;

  it("ends on sign-out, on revocation and together with its administrator", async () => {
    const first = await open();
    await endSession(db, first);
    expect(await codeOf(findWebAdmin(db, first, NOW))).toBe("unauthorized");

    const second = await open();
    const { webAccess } = await getAdminState(db, admin, NOW);
    await runAdminCommand(db, admin, { action: "revokeAccess", id: webAccess![0]!.id }, NOW);
    expect(await codeOf(findWebAdmin(db, second, NOW))).toBe("unauthorized");

    const third = await open();
    await db.update(s.employees).set({ role: "employee" }).where(eq(s.employees.id, admin.id));
    expect(await codeOf(findWebAdmin(db, third, NOW))).toBe("unauthorized");
  });
  it("manages the office but not access or administrators", async () => {
    const run = (command: AdminCommand) => runAdminCommand(db, admin, command, NOW, { webLabel: "Laptop" });
    const person = (patch: Partial<Person>): Person => ({ telegramId: 5, displayName: "New", role: "employee", locale: "ru", isActive: true, ...patch });
    const [other] = await db.insert(s.employees).values({ telegramId: 9, displayName: "Second", role: "admin" }).returning();

    const state = await run({ action: "savePerson", id: null, placement: null, person: person({}) });
    expect(state.webAccess).toBeNull();
    expect((await db.select().from(s.auditLog)).at(-1)).toMatchObject({ action: "savePerson", webAccess: "Laptop" });

    const saved = state.people.find((p) => p.telegramId === 5)!;
    expect(await codeOf(run({ action: "savePerson", id: null, placement: null, person: person({ telegramId: 6, role: "admin" }) }))).toBe("telegram_only");
    expect(await codeOf(run({ action: "savePerson", id: saved.id, placement: null, person: person({ role: "admin" }) }))).toBe("telegram_only");
    for (const patch of [{ role: "employee" }, { telegramId: 10 }, { isActive: false }] as Partial<Person>[]) {
      expect(await codeOf(run({ action: "savePerson", id: other!.id, placement: null, person: person({ telegramId: 9, role: "admin", ...patch }) }))).toBe("telegram_only");
    }
    expect(await codeOf(run({ action: "savePerson", id: other!.id, placement: null, person: person({ telegramId: 9, role: "admin", displayName: "Renamed" }) }))).toBe("ok");
    expect(await codeOf(run({ action: "revokeAccess", id: other!.id }))).toBe("telegram_only");
  });
  it("travels in a protected cookie", () => {
    const cookie = sessionCookie("abc");
    for (const part of ["__Host-", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) expect(cookie).toContain(part);
    expect(readSession(new Request("https://a.test", { headers: { cookie: `x=1; ${cookie.split(";")[0]}` } }))).toBe("abc");
    expect(readSession(new Request("https://a.test"))).toBeNull();
  });
});
