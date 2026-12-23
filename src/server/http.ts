import "server-only";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { AppError } from "./errors";
import { verifyInitData, type TelegramUser } from "./init-data";
import { ensureFirstAdmin } from "./admin";
import { registerNewcomer } from "./newcomers";
import { findEmployee, type Employee } from "./ordering";
import { createTelegram } from "./telegram";
import { findWebAdmin, readSession } from "./web-access";

export function botToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set");
  return token;
}

const NO_STORE = { "Cache-Control": "no-store" };

/** Runs an action and maps errors to JSON responses. */
export async function respond(action: () => Promise<Response>): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    const known = error instanceof AppError ? error : new AppError("internal");
    if (known !== error) console.error("Request failed", error);
    return Response.json(known.body, { status: known.status, headers: NO_STORE });
  }
}

type Context = {
  db: Db;
  employee: Employee;
  /** Name of the browser access, null for a request from Telegram. */
  webLabel: string | null;
};

/** Someone who opened the app without access appears in the panel, just like after pressing Start. */
async function recognize(db: Db, user: TelegramUser, request: Request): Promise<Employee> {
  try {
    return await findEmployee(db, user.id);
  } catch (error) {
    if (error instanceof AppError && error.code === "unknown_user") {
      await registerNewcomer(db, user, false, createTelegram(botToken()), new URL("/", request.url).href)
        .catch((problem: unknown) => console.error("Could not register a newcomer", problem));
    }
    throw error;
  }
}

/** Authenticates with Telegram init data, or with a browser session where `allowWeb` is set. */
export function handle(
  request: Request, action: (context: Context) => Promise<unknown>, { allowWeb = false } = {},
): Promise<Response> {
  return respond(async () => {
    const [scheme, initData] = (request.headers.get("authorization") ?? "").split(" ", 2);
    const user = scheme === "tma" && initData ? verifyInitData(initData, botToken(), new Date()) : null;
    const session = !user && allowWeb ? readSession(request) : null;
    if (!user && !session) throw new AppError("unauthorized");
    const db = await getDb();
    let context: Context;
    if (user) {
      await ensureFirstAdmin(db, user, process.env.INITIAL_ADMIN_TELEGRAM_ID);
      context = { db, employee: await recognize(db, user, request), webLabel: null };
    } else {
      context = { db, ...await findWebAdmin(db, session!, new Date()) };
    }
    return Response.json(await action(context), { headers: NO_STORE });
  });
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
