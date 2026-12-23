import { and, asc, desc, eq, gt, inArray, ne } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { AppState, PreferencesPatch, ResponseCommand, RoomResponse } from "@/lib/contracts";
import { AppError } from "./errors";

export type Employee = typeof s.employees.$inferSelect;
/** Who makes a change: an employee, or the panel on the website, which has no id. */
export type Actor = Pick<Employee, "role" | "locale"> & { id: string | null; telegramId: number | null };
type ResponseRow = Pick<typeof s.responses.$inferSelect, "status" | "water" | "version">;

const NO_RESPONSE: RoomResponse = { state: "none", water: 0, version: 0 };

export function toView(row: ResponseRow | undefined): RoomResponse {
  if (!row) return NO_RESPONSE;
  if (row.status === "withdrawn") return { ...NO_RESPONSE, version: row.version };
  return { state: "submitted", water: row.water, version: row.version };
}

export async function findEmployee(db: Db, telegramId: number): Promise<Employee> {
  const [employee] = await db.select().from(s.employees).where(eq(s.employees.telegramId, telegramId));
  if (!employee?.isActive) throw new AppError("unknown_user", { telegramId, isDisabled: Boolean(employee) });
  return employee;
}

export async function getLimits(db: Db) {
  const [row] = await db.select().from(s.officeSettings);
  return { water: row?.maxWater ?? 20 };
}

async function assertRoomAccess(db: Db, actor: Actor, roomId: string) {
  if (!actor.id) throw new AppError("forbidden");
  const [row] = await db.select({ id: s.rooms.id }).from(s.roomAssignments)
    .innerJoin(s.rooms, eq(s.rooms.id, s.roomAssignments.roomId))
    .where(and(
      eq(s.roomAssignments.employeeId, actor.id),
      eq(s.roomAssignments.roomId, roomId),
      eq(s.rooms.isActive, true),
    ));
  if (!row) throw new AppError("forbidden");
}

/** The open collection, or the most recent closed one when none is open. */
export async function findCurrentCycle(db: Db) {
  const [cycle] = await db.select().from(s.cycles)
    .where(inArray(s.cycles.status, ["open", "closed"]))
    .orderBy(desc(eq(s.cycles.status, "open")), desc(s.cycles.opensAt)).limit(1);
  return cycle;
}

export async function getState(db: Db, employee: Employee, now: Date): Promise<AppState> {
  const rooms = await db.select({ id: s.rooms.id, number: s.rooms.number }).from(s.roomAssignments)
    .innerJoin(s.rooms, eq(s.rooms.id, s.roomAssignments.roomId))
    .where(and(eq(s.roomAssignments.employeeId, employee.id), eq(s.rooms.isActive, true)))
    .orderBy(asc(s.rooms.number));
  const roomIds = rooms.map((room) => room.id);

  const cycle = await findCurrentCycle(db);
  const [next] = await db.select({ opensAt: s.cycles.opensAt }).from(s.cycles)
    .where(and(eq(s.cycles.status, "planned"), gt(s.cycles.opensAt, now))).orderBy(asc(s.cycles.opensAt)).limit(1);

  const expected = cycle
    ? await db.select().from(s.cycleRooms).where(eq(s.cycleRooms.cycleId, cycle.id))
    : [];
  const current = cycle && roomIds.length
    ? await db.select().from(s.responses)
        .where(and(eq(s.responses.cycleId, cycle.id), inArray(s.responses.roomId, roomIds)))
    : [];
  const previous = roomIds.length
    ? await db.selectDistinctOn([s.responses.roomId], {
        roomId: s.responses.roomId, water: s.responses.water,
      }).from(s.responses)
        .innerJoin(s.cycles, eq(s.cycles.id, s.responses.cycleId))
        .where(and(
          inArray(s.responses.roomId, roomIds),
          eq(s.responses.status, "submitted"),
          gt(s.responses.water, 0),
          cycle ? ne(s.responses.cycleId, cycle.id) : undefined,
        ))
        .orderBy(s.responses.roomId, desc(s.cycles.opensAt))
    : [];

  return {
    serverNow: now.toISOString(),
    isAdmin: employee.role === "admin",
    locale: employee.locale,
    preferredRoomId: employee.preferredRoomId,
    limits: await getLimits(db),
    cycle: cycle
      ? {
          id: cycle.id,
          isOpen: cycle.status === "open" && now < cycle.closesAt,
          closesAt: cycle.closesAt.toISOString(),
          deliveryDate: cycle.deliveryDate,
          deliveryTime: cycle.deliveryTime,
          isDeliveryCancelled: cycle.isDeliveryCancelled,
        }
      : null,
    nextOpensAt: next?.opensAt.toISOString() ?? null,
    rooms: rooms.map((room) => {
      const last = previous.find((row) => row.roomId === room.id);
      return {
        ...room,
        expected: expected.some((row) => row.roomId === room.id && row.excludedReason === null),
        response: toView(current.find((row) => row.roomId === room.id)),
        previous: last ? { water: last.water } : null,
      };
    }),
  };
}

/**
 * Saves one room's answer. `clock` is read after the cycle is locked, so waiting cannot slip past closing time.
 * With the "admin" source the caller has checked the role: any room, also after closing.
 */
export async function saveResponse(
  db: Db, actor: Actor, target: { cycleId: string; roomId: string }, command: ResponseCommand, clock: () => Date,
  source: "mini_app" | "admin" = "mini_app",
): Promise<RoomResponse> {
  return db.transaction(async (tx) => {
    if (source === "mini_app") await assertRoomAccess(tx, actor, target.roomId);

    // Shared lock: rooms save in parallel, while closing the cycle has to wait for them.
    const [cycle] = await tx.select().from(s.cycles).where(eq(s.cycles.id, target.cycleId)).for("share");
    const now = clock();
    const isOpen = cycle?.status === "open" && now >= cycle.opensAt && now < cycle.closesAt;
    if (!cycle || !(isOpen || (source === "admin" && cycle.status === "closed"))) throw new AppError("closed");

    const [room] = await tx.select().from(s.cycleRooms)
      .where(and(eq(s.cycleRooms.cycleId, cycle.id), eq(s.cycleRooms.roomId, target.roomId)));
    if (!room || room.excludedReason !== null) throw new AppError("forbidden");

    const values = command.action === "submit"
      ? { status: "submitted" as const, water: command.water }
      : { status: "withdrawn" as const, water: 0 };
    const limits = await getLimits(tx);
    if (values.water > limits.water) throw new AppError("invalid");

    const match = and(eq(s.responses.cycleId, cycle.id), eq(s.responses.roomId, target.roomId));
    const audit = { updatedBy: actor.id, source, updatedAt: now };
    let saved: typeof s.responses.$inferSelect | undefined;
    if (command.expectedVersion > 0) {
      [saved] = await tx.update(s.responses)
        .set({ ...values, ...audit, version: command.expectedVersion + 1 })
        .where(and(match, eq(s.responses.version, command.expectedVersion))).returning();
    } else if (command.action === "submit") {
      [saved] = await tx.insert(s.responses)
        .values({ ...values, ...audit, cycleId: cycle.id, roomId: target.roomId })
        .onConflictDoNothing({ target: [s.responses.cycleId, s.responses.roomId] }).returning();
    }

    if (!saved) {
      const [current] = await tx.select().from(s.responses).where(match);
      const view = toView(current);
      // A repeated click or a retried request whose result is already stored is a success, not a conflict.
      const wanted = values.status === "submitted" ? "submitted" : "none";
      if (view.state === wanted && view.water === values.water) return view;
      throw new AppError("conflict", { current: view });
    }

    await tx.insert(s.responseVersions).values({
      ...values, responseId: saved.id, version: saved.version, changedBy: actor.id, source, createdAt: now,
    });
    return toView(saved);
  });
}

export async function updatePreferences(db: Db, employee: Employee, patch: PreferencesPatch): Promise<void> {
  if (patch.preferredRoomId) await assertRoomAccess(db, employee, patch.preferredRoomId);
  await db.update(s.employees).set(patch).where(eq(s.employees.id, employee.id));
}
