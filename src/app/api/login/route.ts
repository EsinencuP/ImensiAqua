import { getDb } from "@/db";
import { loginRequest } from "@/lib/contracts";
import { parseBody, respond } from "@/server/http";
import { endSession, expiredCookie, openSession, readClient, readSession, sessionCookie } from "@/server/panel";

const reply = (cookie: string) => Response.json({ ok: true }, { headers: { "Set-Cookie": cookie, "Cache-Control": "no-store" } });

/** Opens the panel on the website with the shared password. */
export function POST(request: Request) {
  return respond(async () => {
    const { password } = await parseBody(request, loginRequest);
    return reply(sessionCookie(await openSession(await getDb(), password, readClient(request), new Date())));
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
