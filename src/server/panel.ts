import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { AppError } from "./errors";
import type { Actor } from "./ordering";

const SESSION_DAYS = 90;
const MAX_ATTEMPTS = 10;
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

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password.normalize(), salt, 32)).toString("hex")}`;
}

async function isPassword(password: string, stored: string): Promise<boolean> {
  const [salt = "", hash = ""] = stored.split(":");
  return timingSafeEqual(await derive(password.normalize(), Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}

/** Checks the shared password and returns a new session secret. Only its hash is stored. */
export async function openSession(db: Db, password: string, now: Date): Promise<string> {
  // The attempt is counted before the check, so parallel guesses cannot get past the limit.
  const at = sql`${now.toISOString()}::timestamptz`;
  const isRecent = sql`${s.officeSettings.loginWindowAt} > ${new Date(+now - WINDOW_MS).toISOString()}::timestamptz`;
  const [office] = await db.insert(s.officeSettings).values({ id: 1, loginAttempts: 1, loginWindowAt: now }).onConflictDoUpdate({
    target: s.officeSettings.id,
    set: {
      loginAttempts: sql`case when ${isRecent} then ${s.officeSettings.loginAttempts} + 1 else 1 end`,
      loginWindowAt: sql`case when ${isRecent} then ${s.officeSettings.loginWindowAt} else ${at} end`,
    },
  }).returning();
  if (office!.loginAttempts > MAX_ATTEMPTS) throw new AppError("rate_limited");
  const stored = office!.panelPasswordHash;
  if (!stored || !(await isPassword(password, stored))) throw new AppError("unauthorized");

  const session = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    // The password may have been changed while it was being checked.
    const [same] = await tx.update(s.officeSettings).set({ loginAttempts: 0 })
      .where(eq(s.officeSettings.panelPasswordHash, stored)).returning({ id: s.officeSettings.id });
    if (!same) throw new AppError("unauthorized");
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
