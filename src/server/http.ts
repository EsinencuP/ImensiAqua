import "server-only";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { AppError } from "./errors";
import { verifyInitData } from "./init-data";
import { ensureFirstAdmin } from "./admin";
import { findEmployee, type Employee } from "./ordering";

export function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return token;
}

/** Authenticates the request with Telegram init data and maps errors to JSON responses. */
export async function handle(
  request: Request, action: (context: { db: Db; employee: Employee }) => Promise<unknown>,
): Promise<Response> {
  try {
    const [scheme, initData] = (request.headers.get("authorization") ?? "").split(" ", 2);
    const user = scheme === "tma" && initData ? verifyInitData(initData, botToken(), new Date()) : null;
    if (!user) throw new AppError("unauthorized");
    const db = await getDb();
    await ensureFirstAdmin(db, user, process.env.INITIAL_ADMIN_TELEGRAM_ID);
    const result = await action({ db, employee: await findEmployee(db, user.id) });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const known = error instanceof AppError ? error : new AppError("internal");
    if (known !== error) console.error("Request failed", error);
    return Response.json(known.body, { status: known.status, headers: { "Cache-Control": "no-store" } });
  }
}

export async function parseBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new AppError("invalid");
  return parsed.data;
}

export function parseUuid(value: string): string {
  if (!z.uuid().safeParse(value).success) throw new AppError("invalid");
  return value;
}
