import { and, asc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { addDays, isoWeekday, officeDate, officeInstant } from "@/lib/office-time";

type SlotRow = typeof s.scheduleSlots.$inferSelect;

const HORIZON_DAYS = 14;
/** Serializes schedule work between requests and the background job. */
const SCHEDULE_LOCK = 7201;

export const lockSchedule = (db: Db) => db.execute(sql`select pg_advisory_xact_lock(${SCHEDULE_LOCK})`);

/** Turns a weekly slot into a collection on a specific office date. */
export function planCycle(slot: SlotRow, orderDate: string) {
  // The same weekday means a week later, because delivery follows the collection.
  const daysToDelivery = (slot.deliveryWeekday - slot.weekday + 7) % 7 || 7;
  return {
    orderDate,
    opensAt: officeInstant(orderDate, slot.opensAt),
    closesAt: officeInstant(orderDate, slot.closesAt),
    deliveryDate: addDays(orderDate, daysToDelivery),
    deliveryTime: slot.deliveryTime,
    deliveryReminderAt: slot.deliveryReminderAt,
    reminders: slot.reminders,
  };
}

/**
 * Brings collections in line with the schedule and the clock. Safe to run at any time and any number of times:
 * planned and open collections follow the current schedule, closed and skipped ones never change.
 */
export async function syncCycles(db: Db, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await lockSchedule(tx);
    const today = officeDate(now);
    const slots = await tx.select().from(s.scheduleSlots);
    const existing = await tx.select().from(s.cycles)
      .where(and(isNotNull(s.cycles.orderDate), gte(s.cycles.orderDate, today)));

    const scheduled = new Set<string>();
    for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
      const day = addDays(today, offset);
      const slot = slots.find(({ weekday }) => weekday === isoWeekday(day));
      if (!slot) continue;
      scheduled.add(day);
      const plan = planCycle(slot, day);
      const cycle = existing.find(({ orderDate }) => orderDate === day);
      if (!cycle) {
        if (plan.closesAt > now) await tx.insert(s.cycles).values({ ...plan, status: "planned" });
      } else if (cycle.status === "planned" || cycle.status === "open") {
        // An open collection has already started, so its start can only move earlier.
        const opensAt = cycle.status === "open" && cycle.opensAt < plan.opensAt ? cycle.opensAt : plan.opensAt;
        const next = { ...plan, opensAt, closesAt: plan.closesAt > opensAt ? plan.closesAt : cycle.closesAt };
        const same = +cycle.opensAt === +next.opensAt && +cycle.closesAt === +next.closesAt
          && cycle.deliveryDate === next.deliveryDate && cycle.deliveryTime === next.deliveryTime
          && cycle.deliveryReminderAt === next.deliveryReminderAt
          && JSON.stringify(cycle.reminders.map((r) => [r.time, r.audience])) === JSON.stringify(next.reminders.map((r) => [r.time, r.audience]));
        if (!same) await tx.update(s.cycles).set(next).where(eq(s.cycles.id, cycle.id));
      }
    }

    const dropped = existing.filter((c) => (c.status === "planned" || c.status === "cancelled") && !scheduled.has(c.orderDate!)).map((c) => c.id);
    if (dropped.length) await tx.delete(s.cycles).where(inArray(s.cycles.id, dropped));

    await tx.update(s.cycles).set({ status: "closed" })
      .where(and(eq(s.cycles.status, "open"), lte(s.cycles.closesAt, now)));

    const due = await tx.select().from(s.cycles)
      .where(and(eq(s.cycles.status, "planned"), lte(s.cycles.opensAt, now))).orderBy(asc(s.cycles.opensAt));
    for (const cycle of due) {
      const isOver = cycle.closesAt <= now;
      const [open] = await tx.select({ id: s.cycles.id }).from(s.cycles).where(eq(s.cycles.status, "open"));
      if (open && !isOver) break;
      const rooms = await tx.select({ roomId: s.rooms.id }).from(s.rooms).where(eq(s.rooms.isActive, true));
      if (rooms.length) {
        await tx.insert(s.cycleRooms).values(rooms.map((room) => ({ ...room, cycleId: cycle.id }))).onConflictDoNothing();
      }
      await tx.update(s.cycles).set({ status: isOver ? "closed" : "open" }).where(eq(s.cycles.id, cycle.id));
    }
  });
}
