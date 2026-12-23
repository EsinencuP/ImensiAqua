import { and, asc, desc, eq, gt, gte, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { TICK_MINUTES, type AdminCommand, type AdminState, type Placement } from "@/lib/contracts";
import { isoWeekday, officeDate } from "@/lib/office-time";
import { AppError } from "./errors";
import type { TelegramUser } from "./init-data";
import { findCurrentCycle, getLimits, saveResponse, toView, type Actor, type Employee } from "./ordering";
import { hashPassword } from "./panel";
import { lockSchedule, planCycle, syncCycles } from "./schedule";

export type Assignment = { employeeId: string; roomNumber: string; kind: "primary" | "backup" };
type CommandOptions = {
  /** Receives people who have just become responsible for a room. */
  onAssigned?: (assignments: Assignment[]) => Promise<void>;
};

/** The only way to become an administrator without another one: a Telegram ID set in the server environment. */
export async function ensureFirstAdmin(db: Db, user: TelegramUser, configuredId: string | undefined): Promise<void> {
  if (!configuredId || String(user.id) !== configuredId.trim()) return;
  await db.insert(s.employees)
    .values({ telegramId: user.id, displayName: user.first_name ?? String(user.id), role: "admin" })
    .onConflictDoNothing({ target: s.employees.telegramId });
}

/** Two missed runs and a little slack mean that notifications have stopped. */
const TICK_STALE_MS = (TICK_MINUTES * 2 + 10) * 60_000;

function assertAdmin(employee: Actor) {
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

async function getAnswers(db: Db, cycleId: string) {
  const rows = await db.select({
    id: s.rooms.id, number: s.rooms.number, response: s.responses, answeredBy: s.employees.displayName,
  }).from(s.cycleRooms)
    .innerJoin(s.rooms, eq(s.rooms.id, s.cycleRooms.roomId))
    .leftJoin(s.responses, and(eq(s.responses.cycleId, s.cycleRooms.cycleId), eq(s.responses.roomId, s.cycleRooms.roomId)))
    .leftJoin(s.employees, eq(s.employees.id, s.responses.updatedBy))
    .where(and(eq(s.cycleRooms.cycleId, cycleId), isNull(s.cycleRooms.excludedReason)));
  return rows
    .map(({ response, ...room }) => ({ ...room, response: toView(response ?? undefined) }))
    .sort((a, b) => a.number.localeCompare(b.number, "ru", { numeric: true }));
}

export async function getAdminState(db: Db, employee: Actor, now: Date): Promise<AdminState> {
  assertAdmin(employee);
  const [slots, rooms, people, assignments, current, upcoming, [office], newcomers, sessions, limits, reopening] = await Promise.all([
    db.select().from(s.scheduleSlots).orderBy(asc(s.scheduleSlots.weekday)),
    db.select().from(s.rooms),
    db.select().from(s.employees).orderBy(asc(s.employees.displayName)),
    db.select().from(s.roomAssignments),
    findCurrentCycle(db),
    db.select().from(s.cycles).where(and(
      inArray(s.cycles.status, ["planned", "cancelled"]), gt(s.cycles.opensAt, now), gte(s.cycles.orderDate, officeDate(now)),
    )).orderBy(asc(s.cycles.opensAt)),
    db.select().from(s.officeSettings),
    db.select().from(s.newcomers).where(and(
      eq(s.newcomers.isHidden, false),
      notExists(db.select({ id: s.employees.id }).from(s.employees).where(eq(s.employees.telegramId, s.newcomers.telegramId))),
    )).orderBy(desc(s.newcomers.createdAt)).limit(100),
    db.$count(s.panelSessions, gt(s.panelSessions.expiresAt, now)),
    getLimits(db),
    findReopening(db, now),
  ]);
  const next = upcoming.find(({ status }) => status === "planned");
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
    limits,
    current: current ? {
      ...view(current),
      id: current.id, orderDate: current.orderDate, isDeliveryCancelled: current.isDeliveryCancelled,
      rooms: await getAnswers(db, current.id),
      isOpen: current.status === "open" && now < current.closesAt,
      canReopen: reopening?.cycle.id === current.id,
    } : null,
    next: next ? view(next) : null,
    upcoming: upcoming.map(({ id, orderDate, status }) => ({ id, orderDate: orderDate!, isSkipped: status === "cancelled" })),
    newcomers: newcomers.map(({ telegramId, displayName, username, locale }) => ({ telegramId, displayName, username, locale })),
    panel: employee.id === null ? null : { isReady: Boolean(office?.panelPasswordHash), sessions },
    notifications: {
      isRunning: !!office?.lastTickAt && +now - +office.lastTickAt < TICK_STALE_MS,
      botUsername: office?.botUsername ?? null,
      group: office?.groupChatId ? { title: office.groupTitle ?? "", locale: office.groupLocale } : null,
    },
  };
}

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && ((error as { code?: unknown }).code === "23505" || isUniqueViolation(error.cause));

export async function runAdminCommand(
  db: Db, employee: Actor, command: AdminCommand, now: Date, { onAssigned }: CommandOptions = {},
): Promise<AdminState> {
  assertAdmin(employee);
  let assigned: Assignment[] | void;
  try {
    assigned = await db.transaction((tx) => apply(tx, employee, command, now));
  } catch (error) {
    throw isUniqueViolation(error) ? new AppError("duplicate") : error;
  }
  await syncCycles(db, now);
  if (assigned?.length) await onAssigned?.(assigned);
  return getAdminState(db, employee, now);
}

/** The running collection follows the directory: a new room can answer, a disabled one is not awaited. */
async function joinOpenCycle(tx: Db, roomId: string) {
  const [open] = await tx.select({ id: s.cycles.id }).from(s.cycles).where(eq(s.cycles.status, "open"));
  if (!open) return;
  await tx.insert(s.cycleRooms).values({ cycleId: open.id, roomId }).onConflictDoUpdate({
    target: [s.cycleRooms.cycleId, s.cycleRooms.roomId], set: { excludedReason: null },
  });
}

/** Adds a person to a room. A new main person moves the previous one to backup, so nobody loses access. */
async function place(
  tx: Db, actor: Actor, person: Employee, { number, kind }: Placement, audit: (id: string, before: unknown, after: unknown) => Promise<unknown>,
): Promise<Assignment[]> {
  let [room] = await tx.select().from(s.rooms).where(sql`lower(${s.rooms.number}) = lower(${number})`);
  if (room && !room.isActive) throw new AppError("room_disabled");
  if (!room) {
    [room] = await tx.insert(s.rooms).values({ number }).returning();
    await joinOpenCycle(tx, room!.id);
  }
  const roomId = room!.id;
  const before = await tx.select().from(s.roomAssignments).where(eq(s.roomAssignments.roomId, roomId));
  if (kind === "primary") {
    await tx.update(s.roomAssignments).set({ kind: "backup" }).where(and(eq(s.roomAssignments.roomId, roomId), eq(s.roomAssignments.kind, "primary")));
  }
  await tx.insert(s.roomAssignments).values({ roomId, employeeId: person.id, kind })
    .onConflictDoUpdate({ target: [s.roomAssignments.employeeId, s.roomAssignments.roomId], set: { kind } });
  await audit(roomId, { assignments: before }, { number: room!.number, employeeId: person.id, kind });
  const isNew = !before.some(({ employeeId }) => employeeId === person.id);
  return isNew && person.id !== actor.id ? [{ employeeId: person.id, roomNumber: room!.number, kind }] : [];
}

async function apply(tx: Db, employee: Actor, command: AdminCommand, now: Date): Promise<Assignment[] | void> {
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

      const [open] = await tx.select({ id: s.cycles.id }).from(s.cycles).where(eq(s.cycles.status, "open"));
      if (room.isActive) await joinOpenCycle(tx, room.id);
      else if (open) {
        await tx.update(s.cycleRooms).set({ excludedReason: "room_disabled" }).where(and(
          eq(s.cycleRooms.cycleId, open.id), eq(s.cycleRooms.roomId, room.id),
          sql`not exists (select 1 from ${s.responses} where ${s.responses.cycleId} = ${open.id} and ${s.responses.roomId} = ${room.id} and ${s.responses.status} = 'submitted')`,
        ));
      }
      await audit(room.id, before && { ...before, assignments: removed }, { ...room, primaryId, backupIds });
      if (!room.isActive) return;
      return people.filter((id) => id !== employee.id && !removed.some(({ employeeId }) => employeeId === id))
        .map((id) => ({ employeeId: id, roomNumber: room.number, kind: id === primaryId ? "primary" : "backup" }));
    }
    case "savePerson": {
      const { person } = command;
      if (employee.id !== null && command.id === employee.id && (person.role !== "admin" || !person.isActive || person.telegramId !== employee.telegramId)) {
        throw new AppError("self_lockout");
      }
      const [before] = command.id ? await tx.select().from(s.employees).where(eq(s.employees.id, command.id)) : [];
      // Otherwise someone who learned the password could make themselves an administrator and stay after it is changed.
      const isAdminChange = before?.role === "admin"
        ? person.role !== "admin" || person.telegramId !== before.telegramId || person.isActive !== before.isActive
        : person.role === "admin";
      if (employee.id === null && isAdminChange) throw new AppError("telegram_only");
      const [started] = await tx.select().from(s.newcomers).where(eq(s.newcomers.telegramId, person.telegramId));
      const connection = before?.telegramId === person.telegramId ? {} : { botConnected: started?.hasStarted ?? false };
      const [after] = command.id
        ? await tx.update(s.employees).set({ ...person, ...connection }).where(eq(s.employees.id, command.id)).returning()
        : await tx.insert(s.employees).values({ ...person, ...connection }).returning();
      if (!after) throw new AppError("invalid");
      await audit(after.id, before, after);
      return command.placement ? place(tx, employee, after, command.placement, audit) : undefined;
    }
    case "answerForRoom": {
      const { roomId, water, expectedVersion } = command;
      const cycle = await findCurrentCycle(tx);
      if (!cycle) throw new AppError("closed");
      const saved = await saveResponse(tx, employee, { cycleId: cycle.id, roomId }, { action: "submit", water, expectedVersion }, () => now, "admin");
      await audit(roomId, { version: expectedVersion }, { cycleId: cycle.id, ...saved });
      return;
    }
    case "skipCycle": {
      const [from, to] = command.skip ? ["planned", "cancelled"] as const : ["cancelled", "planned"] as const;
      const [after] = await tx.update(s.cycles).set({ status: to })
        .where(and(eq(s.cycles.id, command.id), eq(s.cycles.status, from), gt(s.cycles.opensAt, now))).returning();
      if (!after) throw new AppError("invalid");
      await audit(after.id, { status: from }, { status: to, orderDate: after.orderDate });
      return;
    }
    case "setDelivery": {
      const values = { isDeliveryCancelled: command.cancelled };
      const [after] = await tx.update(s.cycles).set(values)
        .where(and(eq(s.cycles.id, command.id), inArray(s.cycles.status, ["open", "closed"]))).returning();
      if (!after) throw new AppError("invalid");
      await audit(after.id, null, values);
      return;
    }
    case "saveLimits": {
      const values = { maxWater: command.limits.water };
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
    case "hideNewcomer": {
      await tx.update(s.newcomers).set({ isHidden: true }).where(eq(s.newcomers.telegramId, command.telegramId));
      return;
    }
    case "setPanelPassword": {
      if (employee.id === null) throw new AppError("telegram_only");
      const values = { panelPasswordHash: command.password && await hashPassword(command.password), loginAttempts: 0 };
      await tx.insert(s.officeSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: s.officeSettings.id, set: values });
      // A new password signs everyone out, which is how access is taken back.
      await tx.delete(s.panelSessions);
      await audit(null, null, { isReady: Boolean(command.password) });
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
