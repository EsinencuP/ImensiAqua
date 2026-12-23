import { z } from "zod";

export const locales = ["ru", "ro"] as const;
export type Locale = (typeof locales)[number];

const count = z.number().int().min(0).max(1000);
const expectedVersion = z.number().int().min(0);

export const responseCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit"), water: count, expectedVersion }),
  z.object({ action: z.literal("withdraw"), expectedVersion }),
]);
export type ResponseCommand = z.infer<typeof responseCommand>;

export const preferencesPatch = z
  .object({ locale: z.enum(locales), preferredRoomId: z.uuid() })
  .partial()
  .refine((value) => Object.keys(value).length > 0);
export type PreferencesPatch = z.infer<typeof preferencesPatch>;

export type RoomResponse = {
  /** "none" is "no answer yet", which is not the same as "no water needed". */
  state: "none" | "submitted";
  water: number;
  /** 0 when nothing was ever saved for this cycle and room. */
  version: number;
};

export type RoomView = {
  id: string;
  number: string;
  /** False when the room is not part of the current cycle. */
  expected: boolean;
  response: RoomResponse;
  previous: { water: number } | null;
};

export type AppState = {
  serverNow: string;
  isAdmin: boolean;
  locale: Locale;
  preferredRoomId: string | null;
  limits: { water: number };
  cycle: { id: string; isOpen: boolean; closesAt: string; deliveryDate: string | null; deliveryTime: string | null; isDeliveryCancelled: boolean } | null;
  nextOpensAt: string | null;
  rooms: RoomView[];
};

export type ErrorCode =
  | "unauthorized" | "unknown_user" | "forbidden" | "invalid" | "closed" | "conflict"
  | "duplicate" | "self_lockout" | "telegram_only" | "room_disabled" | "rate_limited" | "internal";
export type ErrorBody = { error: ErrorCode; telegramId?: number; isDisabled?: boolean; current?: RoomResponse };

// Administration

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekday = z.number().int().min(1).max(7);
const optionalText = z.string().trim().max(80).transform((value) => value || null).nullable();

export const audiences = ["primary", "backup", "group"] as const;
export type Audience = (typeof audiences)[number];
const reminder = z.object({ audience: z.enum(audiences), time: clockTime });
export type Reminder = z.infer<typeof reminder>;

type SlotTimes = { opensAt: string; closesAt: string; reminders: Reminder[]; deliveryReminderAt: string | null };
export type SlotProblem = "closes_before_opens" | "reminder_outside" | "reminder_not_quarter";

/** The background job runs this often, so reminders can only be set to these minutes. */
export const TICK_MINUTES = 15;
const isOnTick = (time: string) => Number(time.slice(3)) % TICK_MINUTES === 0;

/** Shared by the form and the server. HH:MM strings compare in time order. */
export function findSlotProblem({ opensAt, closesAt, reminders, deliveryReminderAt }: SlotTimes): SlotProblem | null {
  if (closesAt <= opensAt) return "closes_before_opens";
  if (reminders.some(({ time }) => time <= opensAt || time >= closesAt)) return "reminder_outside";
  return [...reminders.map(({ time }) => time), deliveryReminderAt ?? "00:00"].every(isOnTick) ? null : "reminder_not_quarter";
}

const slotFields = z.object({
  weekday, opensAt: clockTime, closesAt: clockTime, reminders: z.array(reminder).max(10),
  deliveryWeekday: weekday, deliveryTime: clockTime.nullable(), deliveryReminderAt: clockTime.nullable(),
});
const roomFields = z.object({
  number: z.string().trim().min(1).max(20), floor: optionalText, department: optionalText, isActive: z.boolean(),
  primaryId: z.uuid().nullable(), backupIds: z.array(z.uuid()).max(20),
});
const personFields = z.object({
  telegramId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), displayName: z.string().trim().min(1).max(80),
  role: z.enum(["employee", "admin"]), locale: z.enum(locales), isActive: z.boolean(),
});
/** Puts a person in a room, creating the room when it is new. */
const placementFields = z.object({ number: z.string().trim().min(1).max(20), kind: z.enum(["primary", "backup"]) });
export type Placement = z.infer<typeof placementFields>;
const limitFields = z.object({ water: z.number().int().min(1).max(1000) });
const id = z.uuid().nullable();

export const MIN_PASSWORD = 8;
export const adminCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("saveSlot"), id, slot: slotFields.refine((slot) => findSlotProblem(slot) === null) }),
  z.object({ action: z.literal("deleteSlot"), id: z.uuid() }),
  z.object({ action: z.literal("saveRoom"), id, room: roomFields }),
  z.object({ action: z.literal("savePerson"), id, person: personFields, placement: placementFields.nullable() }),
  z.object({ action: z.literal("saveLimits"), limits: limitFields }),
  z.object({ action: z.literal("reopenCycle") }),
  z.object({ action: z.literal("answerForRoom"), roomId: z.uuid(), water: count, expectedVersion }),
  z.object({ action: z.literal("skipCycle"), id: z.uuid(), skip: z.boolean() }),
  z.object({ action: z.literal("setDelivery"), id: z.uuid(), cancelled: z.boolean() }),
  z.object({ action: z.literal("saveGroupLocale"), locale: z.enum(locales) }),
  z.object({ action: z.literal("hideNewcomer"), telegramId: z.number().int() }),
  z.object({ action: z.literal("setPanelPassword"), password: z.string().min(MIN_PASSWORD).max(100).nullable() }),
]);
export const loginRequest = z.object({ password: z.string().min(1).max(100) });
export type Newcomer = { telegramId: number; displayName: string; username: string | null; locale: Locale };
export type AdminCommand = z.infer<typeof adminCommand>;
export type Slot = z.infer<typeof slotFields>;
export type Room = z.infer<typeof roomFields>;
export type Person = z.infer<typeof personFields>;

type CycleView = { opensAt: string; closesAt: string; deliveryDate: string | null; deliveryTime: string | null };
export type CollectionRoom = { id: string; number: string; response: RoomResponse; /** Null when answered in the panel. */ answeredBy: string | null };
export type AdminState = {
  serverNow: string;
  me: { id: string | null; locale: Locale };
  slots: (Slot & { id: string })[];
  rooms: (Room & { id: string })[];
  people: (Person & { id: string; botConnected: boolean })[];
  limits: { water: number };
  /** The open collection or the latest closed one, with the answers of its rooms. */
  current: (CycleView & {
    id: string; orderDate: string | null; isOpen: boolean; canReopen: boolean; isDeliveryCancelled: boolean; rooms: CollectionRoom[];
  }) | null;
  next: CycleView | null;
  upcoming: { id: string; orderDate: string; isSkipped: boolean }[];
  newcomers: Newcomer[];
  /** Null in the panel on the website: its password is managed only in Telegram. */
  panel: { isReady: boolean; sessions: number } | null;
  notifications: { isRunning: boolean; botUsername: string | null; group: { title: string; locale: Locale } | null };
};
