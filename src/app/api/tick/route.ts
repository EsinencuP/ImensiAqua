import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { botToken } from "@/server/http";
import { runTick } from "@/server/notify";
import { createTelegram } from "@/server/telegram";
import { tickSecret } from "@/server/webhook-secret";

export const maxDuration = 60;

/** Called by the scheduler (functions/tick). Opens and closes collections and sends what is due. */
export async function POST(request: Request) {
  const token = botToken();
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${tickSecret(token)}`);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return new Response(null, { status: 401 });
  try {
    return Response.json(await runTick(await getDb(), new Date(), createTelegram(token), new URL("/", request.url).href));
  } catch (error) {
    console.error("Scheduled run failed", error);
    return Response.json({ error: "internal" }, { status: 500 });
  }
}
