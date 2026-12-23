import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { AppError } from "./errors";
import type { Employee } from "./ordering";

const DAY_MS = 86_400_000;
const LINK_DAYS = 3;
const SESSION_DAYS = 90;
/** The __Host- prefix makes browsers require HTTPS and forbid other hosts from setting the cookie. */
const COOKIE = "__Host-imensiaqua";

const newToken = () => randomBytes(32).toString("base64url");
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const cookie = (value: string, maxAge: number) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Strict`;

export const sessionCookie = (session: string) => cookie(session, SESSION_DAYS * 86_400);
export const expiredCookie = cookie("", 0);

export function readSession(request: Request): string | null {
  const pairs = (request.headers.get("cookie") ?? "").split("; ").map((pair) => pair.split("="));
  return pairs.find(([name]) => name === COOKIE)?.[1] || null;
}

/** Returns the secret of a link that works once. */
export async function createAccess(db: Db, admin: Employee, label: string, now: Date): Promise<string> {
  if (admin.role !== "admin") throw new AppError("forbidden");
  const token = newToken();
  await db.transaction(async (tx) => {
    const [access] = await tx.insert(s.webAccess).values({
      label, createdBy: admin.id, tokenHash: hash(token), expiresAt: new Date(+now + LINK_DAYS * DAY_MS),
    }).returning();
    await tx.insert(s.auditLog).values({ actorId: admin.id, action: "createAccess", entityId: access!.id, after: { label } });
  });
  return token;
}

/** Swaps an unused link for a session secret. The single update lets only one of two parallel attempts win. */
export async function openSession(db: Db, linkToken: string, now: Date): Promise<string | null> {
  const session = newToken();
  const [access] = await db.update(s.webAccess)
    .set({ tokenHash: hash(session), isUsed: true, expiresAt: new Date(+now + SESSION_DAYS * DAY_MS) })
    .where(and(eq(s.webAccess.tokenHash, hash(linkToken)), eq(s.webAccess.isUsed, false), gt(s.webAccess.expiresAt, now)))
    .returning({ id: s.webAccess.id });
  return access ? session : null;
}

/** A session acts for the administrator who created it and stops working together with them. */
export async function findWebAdmin(db: Db, session: string, now: Date): Promise<{ employee: Employee; webLabel: string }> {
  const [row] = await db.select({ employee: s.employees, webLabel: s.webAccess.label }).from(s.webAccess)
    .innerJoin(s.employees, eq(s.employees.id, s.webAccess.createdBy))
    .where(and(
      eq(s.webAccess.tokenHash, hash(session)), eq(s.webAccess.isUsed, true), gt(s.webAccess.expiresAt, now),
      eq(s.employees.isActive, true), eq(s.employees.role, "admin"),
    ));
  if (!row) throw new AppError("unauthorized");
  return row;
}

export async function endSession(db: Db, session: string): Promise<void> {
  await db.delete(s.webAccess).where(and(eq(s.webAccess.tokenHash, hash(session)), eq(s.webAccess.isUsed, true)));
}
