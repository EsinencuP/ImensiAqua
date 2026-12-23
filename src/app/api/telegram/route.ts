import { getDb } from "@/db";
import { answerUpdate, isFromTelegram } from "@/server/bot";
import { botToken } from "@/server/http";
import { createTelegram } from "@/server/telegram";

/** Telegram delivers bot updates here. `npm run bot:setup` registers the address. */
export async function POST(request: Request) {
  if (!isFromTelegram(request, botToken())) return new Response(null, { status: 401 });
  const answer = await answerUpdate(await request.json().catch(() => null), {
    getDb,
    appUrl: new URL("/", request.url).href,
    firstAdminId: process.env.INITIAL_ADMIN_TELEGRAM_ID,
    telegram: createTelegram(botToken()),
  });
  return answer ? Response.json(answer) : new Response(null, { status: 200 });
}
