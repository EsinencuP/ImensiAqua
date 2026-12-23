import { getDb } from "@/db";
import { loginRequest } from "@/lib/contracts";
import { AppError } from "@/server/errors";
import { parseBody, respond } from "@/server/http";
import { endSession, expiredCookie, openSession, readSession, sessionCookie } from "@/server/web-access";

const reply = (cookie: string) => Response.json({ ok: true }, { headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" } });

/** Exchanges a one-time link for a browser session. */
export function POST(request: Request) {
  return respond(async () => {
    const { token } = await parseBody(request, loginRequest);
    const session = await openSession(await getDb(), token, new Date());
    if (!session) throw new AppError("unauthorized");
    return reply(sessionCookie(session));
  });
}

/** Signs out and forgets the session. */
export function DELETE(request: Request) {
  return respond(async () => {
    const session = readSession(request);
    if (session) await endSession(await getDb(), session);
    return reply(expiredCookie);
  });
}
