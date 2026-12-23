import { eq } from "drizzle-orm";
import type { Db } from "./index";
import * as s from "./schema";

/** Fictional people and rooms for local development only. */
const PEOPLE = [
  { telegramId: 1001, displayName: "Demo: два кабинета", rooms: ["205", "206"], locale: "ru" },
  { telegramId: 1002, displayName: "Demo: un birou", rooms: ["205"], locale: "ro" },
  { telegramId: 1003, displayName: "Demo: без кабинета", rooms: [], locale: "ru" },
] as const;

/** Fills an empty development database once; anything entered later in the admin panel stays. */
export async function seedDemo(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const [room] = await tx.select({ id: s.rooms.id }).from(s.rooms).limit(1);
    if (!room) {
      const rooms = await tx.insert(s.rooms)
        .values(["101", "205", "206"].map((number) => ({ number, floor: number.charAt(0) }))).returning();
      const people = await tx.insert(s.employees)
        .values(PEOPLE.map(({ telegramId, displayName, locale }) => ({ telegramId, displayName, locale }))).returning();
      await tx.insert(s.roomAssignments).values(PEOPLE.flatMap((person) => person.rooms.map((number) => ({
        employeeId: people.find((p) => p.telegramId === person.telegramId)!.id,
        roomId: rooms.find((r) => r.number === number)!.id,
        kind: person.telegramId === 1001 ? ("primary" as const) : ("backup" as const),
      }))));
    }

    const [admin] = await tx.select({ id: s.employees.id }).from(s.employees).where(eq(s.employees.role, "admin")).limit(1);
    if (admin) return;
    await tx.insert(s.employees).values({ telegramId: 1000, displayName: "Demo: администратор", role: "admin" });
    // The example schedule from the requirements, not a confirmed one.
    await tx.insert(s.scheduleSlots).values([[1, 2], [4, 5]].map(([weekday, deliveryWeekday]) => ({
      weekday: weekday!, deliveryWeekday: deliveryWeekday!, opensAt: "09:00", closesAt: "18:00",
      reminders: [
        { audience: "primary" as const, time: "15:00" }, { audience: "group" as const, time: "16:30" },
        { audience: "backup" as const, time: "17:30" },
      ],
      deliveryTime: null, deliveryReminderAt: "09:00",
    }))).onConflictDoNothing();
  });
}
