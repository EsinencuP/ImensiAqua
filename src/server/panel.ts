import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { AppError } from "./errors";
import type { Actor } from "./ordering";

const SESSION_DAYS = 90;
const MAX_ATTEMPTS = 10;
/** Stops guessing from many addresses at once. */
const MAX_COMMON_ATTEMPTS = 300;
const WINDOW_MS = 15 * 60_000;
/** The __Host- prefix makes browsers require HTTPS and forbid other hosts from setting the cookie. */
const COOKIE = "__Host-imensiaqua";

/** The admin panel on the website. It belongs to the office, not to a person. */
export const PANEL: Actor = { id: null, telegramId: null, role: "admin", locale: "ru" };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const cookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Strict`;
export const sessionCookie = (session: string) => cookie(session, SESSION_DAYS * 86_400);
export const expiredCookie = cookie("", 0);

export function readSession(request: Request): string | null {
  const pairs = (request.headers.get("cookie") ?? "").split("; ").map((pair) => pair.split("="));
  return pairs.find(([name]) => name === COOKIE)?.[1] || null;
}

const derive = promisify<string, Buffer, number, Buffer>(scrypt);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password.normalize(), salt, 32)).toString("hex")}`;
}

async function isPassword(password: string, stored: string): Promise<boolean> {
  const [salt = "", hash = ""] = stored.split(":");
  return timingSafeEqual(await derive(password.normalize(), Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}

/** One IPv6 user owns a whole /64 network, however its addresses are written. */
function networkOf(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1]!;
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    groups.push(...Array<string>(Math.max(0, 8 - groups.length - end.length)).fill("0"), ...end);
  }
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/** The address the hosting reports; clients cannot set it. */
export function readClient(request: Request): string {
  return hashToken(networkOf(request.headers.get("x-real-ip") ?? "unknown"));
}

/**
 * Counts an attempt before the password is checked, so parallel guesses cannot get past the limit.
 * One client is stopped early and no longer adds to the common counter, so it cannot lock out everyone else.
 */
async function countAttempt(db: Db, client: string, now: Date): Promise<string | null> {
  const start = new Date(+now - WINDOW_MS);
  const next = (attempts: AnyPgColumn, windowAt: AnyPgColumn) => {
    const isRecent = sql`${windowAt} > ${start.toISOString()}::timestamptz`;
    return {
      attempts: sql`case when ${isRecent} then ${attempts} + 1 else 1 end`,
      windowAt: sql`case when ${isRecent} then ${windowAt} else ${now.toISOString()}::timestamptz end`,
    };
  };
  await db.delete(s.loginAttempts).where(lte(s.loginAttempts.windowAt, start));
  const [own] = await db.insert(s.loginAttempts).values({ client, attempts: 1, windowAt: now })
    .onConflictDoUpdate({ target: s.loginAttempts.client, set: next(s.loginAttempts.attempts, s.loginAttempts.windowAt) }).returning();
  if (own!.attempts > MAX_ATTEMPTS) throw new AppError("rate_limited");

  const common = next(s.officeSettings.loginAttempts, s.officeSettings.loginWindowAt);
  const [office] = await db.insert(s.officeSettings).values({ id: 1, loginAttempts: 1, loginWindowAt: now })
    .onConflictDoUpdate({ target: s.officeSettings.id, set: { loginAttempts: common.attempts, loginWindowAt: common.windowAt } }).returning();
  if (office!.loginAttempts > MAX_COMMON_ATTEMPTS) throw new AppError("rate_limited");
  return office!.panelPasswordHash;
}

/** Closes the panel until an administrator sets a password again, or replaces the password. Signs everyone out. */
export async function setPassword(tx: Db, password: string | null): Promise<void> {
  const values = { panelPasswordHash: password && await hashPassword(password), loginAttempts: 0 };
  await tx.insert(s.officeSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: s.officeSettings.id, set: values });
  await tx.delete(s.panelSessions);
  await tx.delete(s.loginAttempts);
}

/** Checks the shared password and returns a new session secret. Only its hash is stored. */
export async function openSession(db: Db, password: string, client: string, now: Date): Promise<string> {
  const stored = await countAttempt(db, client, now);
  if (!stored || !(await isPassword(password, stored))) throw new AppError("unauthorized");

  const session = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    // The password may have been changed while it was being checked.
    const [same] = await tx.select({ id: s.officeSettings.id }).from(s.officeSettings)
      .where(eq(s.officeSettings.panelPasswordHash, stored)).for("update");
    if (!same) throw new AppError("unauthorized");
    await tx.delete(s.loginAttempts).where(eq(s.loginAttempts.client, client));
    await tx.insert(s.panelSessions).values({ tokenHash: hashToken(session), expiresAt: new Date(+now + SESSION_DAYS * 86_400_000) });
  });
  return session;
}

export async function assertSession(db: Db, session: string, now: Date): Promise<void> {
  const [row] = await db.select({ expiresAt: s.panelSessions.expiresAt }).from(s.panelSessions)
    .where(and(eq(s.panelSessions.tokenHash, hashToken(session)), gt(s.panelSessions.expiresAt, now)));
  if (!row) throw new AppError("unauthorized");
}

export async function endSession(db: Db, session: string): Promise<void> {
  await db.delete(s.panelSessions).where(eq(s.panelSessions.tokenHash, hashToken(session)));
}
