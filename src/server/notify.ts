import { and, asc, desc, eq, gte, inArray, isNull, like, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import type { Locale } from "@/lib/contracts";
import { addDays, officeDate, officeInstant, officeTime } from "@/lib/office-time";
import { botMessages, type RoomResult } from "./bot-messages";
import { syncCycles } from "./schedule";
import type { Assignment } from "./admin";
import { appButton, type Button, type SendResult, type Telegram } from "./telegram";

type Cycle = typeof s.cycles.$inferSelect;
type Recipient = { id: string; telegramId: number; displayName: string; locale: Locale };
type Message = { key: string; cycleId: string; chatId: number; text: string; button?: Button };

const MINUTE = 60_000;
/** After an outage a message is still useful for this long; later it would only confuse people. */
const REMINDER_GRACE = 30 * MINUTE;
const SUMMARY_GRACE = 3 * 60 * MINUTE;
const DELIVERY_GRACE = 2 * 60 * MINUTE;

const isDue = (at: Date, now: Date, grace: number) => at <= now && +now - +at < grace;

/** Claims the key, then sends. Returns null when the message was already handled, by this or a parallel run. */
async function deliver(db: Db, telegram: Telegram, message: Message, now: Date): Promise<SendResult["status"] | null> {
  const { key, cycleId, chatId, text, button } = message;
  const [claim] = await db.insert(s.notifications).values({ key, cycleId, chatId, status: "sending", updatedAt: now })
    .onConflictDoUpdate({
      target: s.notifications.key,
      set: { status: "sending", chatId, attempts: sql`${s.notifications.attempts} + 1`, updatedAt: now },
      setWhere: eq(s.notifications.status, "retry"),
    }).returning({ id: s.notifications.id });
  if (!claim) return null;
  const result = await telegram.send(chatId, text, button);
  await db.update(s.notifications)
    .set({ status: result.status, error: result.status === "sent" ? null : result.error, updatedAt: now })
    .where(eq(s.notifications.id, claim.id));
  return result.status;
}

async function rememberConnection(db: Db, employeeId: string, status: SendResult["status"]) {
  if (status !== "sent" && status !== "failed") return;
  await db.update(s.employees).set({ botConnected: status === "sent" }).where(eq(s.employees.id, employeeId));
}

/** Tells people which room they are now responsible for. */
export async function announceAssignments(db: Db, telegram: Telegram, appUrl: string, assignments: Assignment[]): Promise<void> {
  const people = await db.select().from(s.employees)
    .where(and(inArray(s.employees.id, assignments.map(({ employeeId }) => employeeId)), eq(s.employees.isActive, true)));
  await Promise.all(people.map(async (person) => {
    const { roomNumber, kind } = assignments.find(({ employeeId }) => employeeId === person.id)!;
    const t = botMessages[person.locale];
    const { status } = await telegram.send(person.telegramId, t.assigned(roomNumber, kind === "primary"), appButton(t.openApp, appUrl));
    await rememberConnection(db, person.id, status);
  }));
}

async function roomResults(db: Db, cycleId: string): Promise<(RoomResult & { roomId: string })[]> {
  const rows = await db.select({
    roomId: s.rooms.id, number: s.rooms.number, status: s.responses.status, water: s.responses.water,
  }).from(s.cycleRooms)
    .innerJoin(s.rooms, eq(s.rooms.id, s.cycleRooms.roomId))
    .leftJoin(s.responses, and(eq(s.responses.cycleId, s.cycleRooms.cycleId), eq(s.responses.roomId, s.cycleRooms.roomId)))
    .where(and(eq(s.cycleRooms.cycleId, cycleId), isNull(s.cycleRooms.excludedReason)));
  return rows
    .map(({ roomId, number, status, water }) => ({
      roomId, number, answer: status === "submitted" ? { water: water ?? 0 } : null,
    }))
    .sort((a, b) => a.number.localeCompare(b.number, "ru", { numeric: true }));
}

const unanswered = async (db: Db, cycleId: string) => (await roomResults(db, cycleId)).filter(({ answer }) => !answer);

async function lastCorrection(db: Db, cycle: Cycle): Promise<Date | null> {
  const [last] = await db.select({ at: s.responses.updatedAt }).from(s.responses)
    .where(and(eq(s.responses.cycleId, cycle.id), eq(s.responses.source, "admin"), gte(s.responses.updatedAt, cycle.closesAt)))
    .orderBy(desc(s.responses.updatedAt)).limit(1);
  return last?.at ?? null;
}

/** Sends everything that is due. Safe to run at any time, repeatedly and in parallel. */
export async function runTick(db: Db, now: Date, telegram: Telegram, appUrl: string): Promise<Record<string, number>> {
  await syncCycles(db, now);
  const bot = await telegram.getBot();
  const run = { lastTickAt: now, botUsername: bot.username };
  const [office] = await db.insert(s.officeSettings).values({ id: 1, ...run })
    .onConflictDoUpdate({ target: s.officeSettings.id, set: run }).returning();
  const group = office?.groupChatId ? { chatId: office.groupChatId, t: botMessages[office.groupLocale] } : null;

  const counts: Record<string, number> = {};
  const failed = { cycleId: "", key: "", names: new Set<string>(), group: false };
  const track = (message: Message, status: SendResult["status"] | null, person?: Recipient) => {
    if (!status) return;
    counts[status] = (counts[status] ?? 0) + 1;
    if (status !== "failed" && status !== "unknown") return;
    failed.cycleId = message.cycleId;
    failed.key ||= message.key;
    if (person) failed.names.add(person.displayName); else failed.group = true;
  };
  // Mini App buttons do not work in groups, so a link opens the app, or the private chat if the app is not set up in BotFather.
  const groupLink = `https://t.me/${bot.username}?${bot.hasMainApp ? "startapp" : "start=order"}`;
  const toGroup = async (cycle: Cycle, key: string, text: string, withButton: boolean) => {
    if (!group) return;
    const message = { key, cycleId: cycle.id, chatId: group.chatId, text, ...(withButton && { button: { text: group.t.order, url: groupLink } }) };
    track(message, await deliver(db, telegram, message, now));
  };

  const today = officeDate(now);
  const cycles = await db.select().from(s.cycles)
    .where(and(inArray(s.cycles.status, ["open", "closed"]), gte(s.cycles.orderDate, addDays(today, -8)))).orderBy(asc(s.cycles.opensAt));

  for (const cycle of cycles) {
    const until = officeTime(cycle.closesAt);
    if (cycle.status === "open" && cycle.closesAt > now) {
      const summaries = await db.select({ id: s.notifications.id }).from(s.notifications).where(like(s.notifications.key, `summary:${cycle.id}:%`));
      if (group && summaries.length) await toGroup(cycle, `reopened:${cycle.id}:${summaries.length}`, group.t.reopened(until), true);
      else if (group) await toGroup(cycle, `opened:${cycle.id}`, group.t.opened(until), true);

      for (const { time, audience } of cycle.reminders) {
        if (!isDue(officeInstant(cycle.orderDate!, time), now, REMINDER_GRACE)) continue;
        const key = `reminder:${cycle.id}:${time}:${audience}`;
        if (audience === "group") {
          const rooms = await unanswered(db, cycle.id);
          if (group && rooms.length) await toGroup(cycle, key, group.t.groupReminder(rooms.map(({ number }) => number), until), true);
          continue;
        }
        const responsible = await db.select({
          id: s.employees.id, telegramId: s.employees.telegramId, displayName: s.employees.displayName, locale: s.employees.locale,
          roomId: s.roomAssignments.roomId,
        }).from(s.roomAssignments).innerJoin(s.employees, eq(s.employees.id, s.roomAssignments.employeeId))
          .where(and(eq(s.employees.isActive, true), inArray(s.roomAssignments.kind, audience === "primary" ? ["primary"] : ["primary", "backup"])));
        const people = new Map(responsible.map((person) => [person.id, person]));
        for (const person of people.values()) {
          // Checked again for every person: a room may answer while earlier messages are being sent.
          const own = new Set(responsible.filter(({ id }) => id === person.id).map(({ roomId }) => roomId));
          const rooms = (await unanswered(db, cycle.id)).filter(({ roomId }) => own.has(roomId));
          if (!rooms.length) continue;
          const t = botMessages[person.locale];
          const message = {
            key: `${key}:${person.id}`, cycleId: cycle.id, chatId: person.telegramId,
            text: t.reminder(rooms.map(({ number }) => number), until), button: appButton(t.openApp, appUrl),
          };
          const status = await deliver(db, telegram, message, now);
          track(message, status, person);
          if (status) await rememberConnection(db, person.id, status);
        }
      }
    }

    if (cycle.status === "closed" && group) {
      const results = await roomResults(db, cycle.id);
      const date = cycle.orderDate!.split("-").reverse().join(".");
      // The closing time is part of the key: a reopened collection gets a new summary.
      const summaryKey = `summary:${cycle.id}:${cycle.closesAt.toISOString()}`;
      const [published] = await db.select().from(s.notifications).where(eq(s.notifications.key, summaryKey));
      if (results.length && isDue(cycle.closesAt, now, SUMMARY_GRACE)) {
        await toGroup(cycle, summaryKey, group.t.summary(date, results, false), false);
      }
      // An administrator may correct answers after closing; the chat must not keep outdated totals.
      const corrected = published && published.status !== "retry" ? await lastCorrection(db, cycle) : null;
      if (corrected && corrected > published!.updatedAt && isDue(corrected, now, SUMMARY_GRACE)) {
        await toGroup(cycle, `correction:${cycle.id}:${corrected.toISOString()}`, group.t.summary(date, results, true), false);
      }
      const ordered = results.flatMap(({ number, answer }) => (answer?.water ? [{ number, water: answer.water }] : []));
      if (ordered.length && !cycle.isDeliveryCancelled && cycle.deliveryDate === today && cycle.deliveryReminderAt
        && isDue(officeInstant(today, cycle.deliveryReminderAt), now, DELIVERY_GRACE)) {
        await toGroup(cycle, `delivery:${cycle.id}`, group.t.delivery(cycle.deliveryTime, ordered), false);
      }
    }
  }

  if (failed.key) {
    const admins = await db.select().from(s.employees).where(and(eq(s.employees.role, "admin"), eq(s.employees.isActive, true)));
    for (const admin of admins) {
      const text = botMessages[admin.locale].failures([...failed.names], failed.group);
      await deliver(db, telegram, { key: `failure:${failed.key}:${admin.id}`, cycleId: failed.cycleId, chatId: admin.telegramId, text }, now);
    }
  }
  return counts;
}
