import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import type { Reminder } from "@/lib/contracts";

export const localeEnum = pgEnum("locale", ["ru", "ro"]);
export const roleEnum = pgEnum("role", ["employee", "admin"]);
export const assignmentKindEnum = pgEnum("assignment_kind", ["primary", "backup", "member"]);
export const cycleStatusEnum = pgEnum("cycle_status", ["planned", "open", "closed", "archived", "cancelled"]);
/** "withdrawn" means the room is back to "no answer"; it is never the same as "no water needed". */
export const responseStatusEnum = pgEnum("response_status", ["submitted", "withdrawn"]);
/** "sending" that never changes means an interrupted send with an unknown outcome; it is not repeated. */
export const notificationStatusEnum = pgEnum("notification_status", ["sending", "sent", "retry", "failed", "unknown"]);
export const responseSourceEnum = pgEnum("response_source", ["mini_app", "admin", "recurring"]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const rooms = pgTable("rooms", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: text("number").notNull().unique(),
  floor: text("floor"),
  department: text("department"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const employees = pgTable("employees", {
  id: uuid("id").primaryKey().defaultRandom(),
  telegramId: bigint("telegram_id", { mode: "number" }).notNull().unique(),
  displayName: text("display_name").notNull(),
  role: roleEnum("role").notNull().default("employee"),
  locale: localeEnum("locale").notNull().default("ru"),
  preferredRoomId: uuid("preferred_room_id").references(() => rooms.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  /** The person has started the bot, so it may write to them. */
  botConnected: boolean("bot_connected").notNull().default(false),
  createdAt: createdAt(),
});

export const roomAssignments = pgTable("room_assignments", {
  employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
  roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  kind: assignmentKindEnum("kind").notNull().default("member"),
}, (t) => [
  primaryKey({ columns: [t.employeeId, t.roomId] }),
  index("room_assignments_room_idx").on(t.roomId),
  uniqueIndex("room_assignments_one_primary").on(t.roomId).where(sql`${t.kind} = 'primary'`),
]);

/** Weekly template set by the administrator. Times are office wall-clock times, HH:MM. */
export const scheduleSlots = pgTable("schedule_slots", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** ISO weekday: 1 is Monday. One collection per day keeps cycles from overlapping. */
  weekday: integer("weekday").notNull().unique(),
  opensAt: text("opens_at").notNull(),
  closesAt: text("closes_at").notNull(),
  reminders: jsonb("reminders").$type<Reminder[]>().notNull(),
  deliveryWeekday: integer("delivery_weekday").notNull(),
  deliveryTime: text("delivery_time"),
  deliveryReminderAt: text("delivery_reminder_at"),
  createdAt: createdAt(),
}, (t) => [
  check("schedule_slots_weekdays", sql`${t.weekday} between 1 and 7 and ${t.deliveryWeekday} between 1 and 7`),
  check("schedule_slots_closes_after_opens", sql`${t.closesAt} > ${t.opensAt}`),
]);

export const cycles = pgTable("cycles", {
  id: uuid("id").primaryKey().defaultRandom(),
  status: cycleStatusEnum("status").notNull().default("planned"),
  opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
  closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
  deliveryDate: date("delivery_date"),
  /** Office date of a scheduled collection; null for one opened outside the schedule. */
  orderDate: date("order_date").unique(),
  // Copied from the template, so later edits do not rewrite finished collections.
  deliveryTime: text("delivery_time"),
  deliveryReminderAt: text("delivery_reminder_at"),
  reminders: jsonb("reminders").$type<Reminder[]>().notNull().default([]),
  /** Set by an administrator when the supplier will not come; the office chat gets no delivery reminder. */
  isDeliveryCancelled: boolean("is_delivery_cancelled").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  check("cycles_closes_after_opens", sql`${t.closesAt} > ${t.opensAt}`),
  uniqueIndex("cycles_single_open").on(t.status).where(sql`${t.status} = 'open'`),
  index("cycles_opens_at_idx").on(t.opensAt),
]);

/** Rooms expected to answer, fixed when the cycle opens so later directory changes do not rewrite history. */
export const cycleRooms = pgTable("cycle_rooms", {
  cycleId: uuid("cycle_id").notNull().references(() => cycles.id),
  roomId: uuid("room_id").notNull().references(() => rooms.id),
  excludedReason: text("excluded_reason"),
}, (t) => [primaryKey({ columns: [t.cycleId, t.roomId] })]);

export const responses = pgTable("responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  cycleId: uuid("cycle_id").notNull(),
  roomId: uuid("room_id").notNull(),
  status: responseStatusEnum("status").notNull(),
  water: integer("water").notNull(),
  /** No longer counted: every full bottle is exchanged for an empty one. Kept for answers saved earlier. */
  empties: integer("empties").notNull().default(0),
  version: integer("version").notNull().default(1),
  /** Null when changed in the panel on the website. */
  updatedBy: uuid("updated_by").references(() => employees.id),
  source: responseSourceEnum("source").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({ columns: [t.cycleId, t.roomId], foreignColumns: [cycleRooms.cycleId, cycleRooms.roomId] }),
  uniqueIndex("responses_cycle_room").on(t.cycleId, t.roomId),
  index("responses_room_idx").on(t.roomId),
  check("responses_non_negative", sql`${t.water} >= 0 and ${t.empties} >= 0`),
]);

/** Append-only history: one row for every saved version of a response. */
export const responseVersions = pgTable("response_versions", {
  responseId: uuid("response_id").notNull().references(() => responses.id),
  version: integer("version").notNull(),
  status: responseStatusEnum("status").notNull(),
  water: integer("water").notNull(),
  empties: integer("empties").notNull().default(0),
  changedBy: uuid("changed_by").references(() => employees.id),
  source: responseSourceEnum("source").notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.responseId, t.version] })]);

/** Single row. Limits are proposed defaults until the office confirms them. */
export const officeSettings = pgTable("office_settings", {
  id: integer("id").primaryKey().default(1),
  maxWater: integer("max_water").notNull().default(20),
  /** No longer used, see responses.empties. */
  maxEmpties: integer("max_empties").notNull().default(40),
  groupChatId: bigint("group_chat_id", { mode: "number" }),
  groupTitle: text("group_title"),
  groupLocale: localeEnum("group_locale").notNull().default("ru"),
  botUsername: text("bot_username"),
  lastTickAt: timestamp("last_tick_at", { withTimezone: true }),
  /** scrypt, "salt:hash". Null keeps the panel on the website closed. */
  panelPasswordHash: text("panel_password_hash"),
  /** Attempts of all clients together, see loginAttempts below for a single one. */
  loginAttempts: integer("login_attempts").notNull().default(0),
  loginWindowAt: timestamp("login_window_at", { withTimezone: true }),
}, (t) => [check("office_settings_single_row", sql`${t.id} = 1`)]);

/** One row per message. The unique key is claimed before sending, which prevents duplicates. */
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  cycleId: uuid("cycle_id").references(() => cycles.id, { onDelete: "cascade" }),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  status: notificationStatusEnum("status").notNull(),
  attempts: integer("attempts").notNull().default(1),
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("notifications_cycle_idx").on(t.cycleId)]);

/** People who came without access. The administrator adds them as employees without asking for their Telegram ID. */
export const newcomers = pgTable("newcomers", {
  telegramId: bigint("telegram_id", { mode: "number" }).primaryKey(),
  displayName: text("display_name").notNull(),
  username: text("username"),
  locale: localeEnum("locale").notNull(),
  /** False when they only opened the app: the bot cannot write to them yet. */
  hasStarted: boolean("has_started").notNull().default(false),
  isHidden: boolean("is_hidden").notNull().default(false),
  createdAt: createdAt(),
});

/** Browsers signed in to the panel on the website. Only hashes of their secrets are stored. */
export const panelSessions = pgTable("panel_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Recent sign-in attempts per client address. Only a hash of the address is kept, and only for a short time. */
export const loginAttempts = pgTable("login_attempts", {
  client: text("client").primaryKey(),
  attempts: integer("attempts").notNull(),
  windowAt: timestamp("window_at", { withTimezone: true }).notNull(),
});

/** Unused since the panel has a shared password; drop it in the next release. */
export const webAccess = pgTable("web_access", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  createdBy: uuid("created_by").notNull().references(() => employees.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  isUsed: boolean("is_used").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Append-only record of administrator actions. */
export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Null for actions made in the panel on the website. */
  actorId: uuid("actor_id").references(() => employees.id),
  action: text("action").notNull(),
  entityId: uuid("entity_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  /** Unused, drop together with web_access. */
  webAccess: text("web_access"),
  createdAt: createdAt(),
}, (t) => [index("audit_log_created_idx").on(t.createdAt)]);
