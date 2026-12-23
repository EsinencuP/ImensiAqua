import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { TICK_MINUTES, type AdminCommand, type AdminState } from "@/lib/contracts";
import { isoWeekday, officeDate } from "@/lib/office-time";
import { AppError } from "./errors";
import type { TelegramUser } from "./init-data";
import { findCurrentCycle, getLimits, type Employee } from "./ordering";
import { lockSchedule, planCycle, syncCycles } from "./schedule";

/** The only way to become an administrator without another one: a Telegram ID set in the server environment. */
export async function ensureFirstAdmin(db: Db, user: TelegramUser, configuredId: string | undefined): Promise<void> {
  if (!configuredId || String(user.id) !== configuredId.trim()) return;
  await db.insert(s.employees)
    .values({ telegramId: user.id, displayName: user.first_name ?? String(user.id), role: "admin" })
    .onConflictDoNothing({ target: s.employees.telegramId });
}

/** Two missed runs and a little slack mean that notifications have stopped. */
const TICK_STALE_MS = (TICK_MINUTES * 2 + 10) * 60_000;

function assertAdmin(employee: Employee) {
  if (employee.role !== "admin") throw new AppError("forbidden");
}

/** Today's closed collection can continue if the schedule now ends later. */
async function findReopening(db: Db, now: Date) {
  const today = officeDate(now);
  const [cycle] = await db.select().from(s.cycles).where(and(eq(s.cycles.orderDate, today), eq(s.cycles.status, "closed")));
  const [slot] = await db.select().from(s.scheduleSlots).where(eq(s.scheduleSlots.weekday, isoWeekday(today)));
  const [open] = await db.select({ id: s.cycles.id }).from(s.cycles).where(eq(s.cycles.status, "open"));
  if (!cycle || !slot || open) return null;
  const { closesAt } = planCycle(slot, today);
  return closesAt > now ? { cycle, closesAt } : null;
}

export async function getAdminState(db: Db, employee: Employee, now: Date): Promise<AdminState> {
  assertAdmin(employee);
  const [slots, rooms, people, assignments] = await Promise.all([
    db.select().from(s.scheduleSlots).orderBy(asc(s.scheduleSlots.weekday)),
    db.select().from(s.rooms),
    db.select().from(s.employees).orderBy(asc(s.employees.displayName)),
    db.select().from(s.roomAssignments),
  ]);
  const current = await findCurrentCycle(db);
  const [next] = await db.select().from(s.cycles)
    .where(and(eq(s.cycles.status, "planned"), gt(s.cycles.opensAt, now))).orderBy(asc(s.cycles.opensAt)).limit(1);
  const [office] = await db.select().from(s.officeSettings);
  const view = (cycle: typeof s.cycles.$inferSelect) => ({
    opensAt: cycle.opensAt.toISOString(), closesAt: cycle.closesAt.toISOString(),
    deliveryDate: cycle.deliveryDate, deliveryTime: cycle.deliveryTime,
  });

  return {
    serverNow: now.toISOString(),
    me: { id: employee.id, locale: employee.locale },
    slots: slots.map(({ createdAt: _, ...slot }) => slot),
    rooms: rooms
      .sort((a, b) => a.number.localeCompare(b.number, "ru", { numeric: true }))
      .map(({ createdAt: _, ...room }) => {
        const own = assignments.filter(({ roomId }) => roomId === room.id);
        return {
          ...room,
          primaryId: own.find(({ kind }) => kind === "primary")?.employeeId ?? null,
          backupIds: own.filter(({ kind }) => kind !== "primary").map(({ employeeId }) => employeeId),
        };
      }),
    people: people.map(({ createdAt: _, preferredRoomId: __, ...person }) => person),
    limits: await getLimits(db),
    current: current ? {
      ...view(current),
      isOpen: current.status === "open" && now < current.closesAt,
      canReopen: (await findReopening(db, now))?.cycle.id === current.id,
    } : null,
    next: next ? view(next) : null,
    notifications: {
      isRunning: !!office?.lastTickAt && +now - +office.lastTickAt < TICK_STALE_MS,
      botUsername: office?.botUsername ?? null,
      group: office?.groupChatId ? { title: office.groupTitle ?? "", locale: office.groupLocale } : null,
    },
  };
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && ((error as { code?: unknown }).code === "23505" || isUniqueViolation(error.cause));

export async function runAdminCommand(db: Db, employee: Employee, command: AdminCommand, now: Date): Promise<AdminState> {
  assertAdmin(employee);
  try {
    await db.transaction((tx) => apply(tx, employee, command, now));
  } catch (error) {
    throw isUniqueViolation(error) ? new AppError("duplicate") : error;
  }
  await syncCycles(db, now);
  return getAdminState(db, employee, now);
}

async function apply(tx: Db, employee: Employee, command: AdminCommand, now: Date): Promise<void> {
  await lockSchedule(tx);
  const audit = (entityId: string | null, before: unknown, after: unknown) =>
    tx.insert(s.auditLog).values({ actorId: employee.id, action: command.action, entityId, before: before ?? null, after: after ?? null });

  switch (command.action) {
    case "saveSlot": {
      const slot = { ...command.slot, reminders: [...command.slot.reminders].sort((a, b) => a.time.localeCompare(b.time)) };
      const [before] = command.id ? await tx.select().from(s.scheduleSlots).where(eq(s.scheduleSlots.id, command.id)) : [];
      const [after] = command.id
        ? await tx.update(s.scheduleSlots).set(slot).where(eq(s.scheduleSlots.id, command.id)).returning()
        : await tx.insert(s.scheduleSlots).values(slot).returning();
      if (!after) throw new AppError("invalid");
      await audit(after.id, before, after);
      return;
    }
    case "deleteSlot": {
      const [before] = await tx.delete(s.scheduleSlots).where(eq(s.scheduleSlots.id, command.id)).returning();
      if (before) await audit(before.id, before, null);
      return;
    }
    case "saveRoom": {
      const { primaryId, backupIds, ...fields } = command.room;
      const [before] = command.id ? await tx.select().from(s.rooms).where(eq(s.rooms.id, command.id)) : [];
      const [room] = command.id
        ? await tx.update(s.rooms).set(fields).where(eq(s.rooms.id, command.id)).returning()
        : await tx.insert(s.rooms).values(fields).returning();
      if (!room) throw new AppError("invalid");

      const people = [...new Set([...(primaryId ? [primaryId] : []), ...backupIds])];
      const known = people.length
        ? await tx.select({ id: s.employees.id }).from(s.employees).where(inArray(s.employees.id, people)) : [];
      if (known.length !== people.length) throw new AppError("invalid");
      const removed = await tx.delete(s.roomAssignments).where(eq(s.roomAssignments.roomId, room.id)).returning();
      if (people.length) {
        await tx.insert(s.roomAssignments).values(people.map((employeeId) => ({
          employeeId, roomId: room.id, kind: employeeId === primaryId ? ("primary" as const) : ("backup" as const),
        })));
      }

      // The running collection follows the directory: a new room can answer, a disabled one is not awaited.
      const [open] = await tx.select({ id: s.cycles.id }).from(s.cycles).where(eq(s.cycles.status, "open"));
      if (open && room.isActive) {
        await tx.insert(s.cycleRooms).values({ cycleId: open.id, roomId: room.id }).onConflictDoUpdate({
          target: [s.cycleRooms.cycleId, s.cycleRooms.roomId], set: { excludedReason: null },
        });
      } else if (open) {
        await tx.update(s.cycleRooms).set({ excludedReason: "room_disabled" }).where(and(
          eq(s.cycleRooms.cycleId, open.id), eq(s.cycleRooms.roomId, room.id),
          sql`not exists (select 1 from ${s.responses} where ${s.responses.cycleId} = ${open.id} and ${s.responses.roomId} = ${room.id} and ${s.responses.status} = 'submitted')`,
        ));
      }
      await audit(room.id, before && { ...before, assignments: removed }, { ...room, primaryId, backupIds });
      return;
    }
    case "savePerson": {
      const { person } = command;
      if (command.id === employee.id && (person.role !== "admin" || !person.isActive || person.telegramId !== employee.telegramId)) {
        throw new AppError("self_lockout");
      }
      const [before] = command.id ? await tx.select().from(s.employees).where(eq(s.employees.id, command.id)) : [];
      // Another Telegram account has not started the bot yet.
      const connection = before && before.telegramId !== person.telegramId ? { botConnected: false } : {};
      const [after] = command.id
        ? await tx.update(s.employees).set({ ...person, ...connection }).where(eq(s.employees.id, command.id)).returning()
        : await tx.insert(s.employees).values(person).returning();
      if (!after) throw new AppError("invalid");
      await audit(after.id, before, after);
      return;
    }
    case "saveLimits": {
      const values = { maxWater: command.limits.water, maxEmpties: command.limits.empties };
      const before = await getLimits(tx);
      await tx.insert(s.officeSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: s.officeSettings.id, set: values });
      await audit(null, before, command.limits);
      return;
    }
    case "saveGroupLocale": {
      const [before] = await tx.select({ groupLocale: s.officeSettings.groupLocale }).from(s.officeSettings);
      const values = { groupLocale: command.locale };
      await tx.insert(s.officeSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: s.officeSettings.id, set: values });
      await audit(null, before, values);
      return;
    }
    case "reopenCycle": {
      const reopening = await findReopening(tx, now);
      if (!reopening) throw new AppError("invalid");
      const { cycle, closesAt } = reopening;
      await tx.update(s.cycles).set({ status: "open", closesAt }).where(eq(s.cycles.id, cycle.id));
      await audit(cycle.id, { status: cycle.status, closesAt: cycle.closesAt }, { status: "open", closesAt });
    }
  }
}
