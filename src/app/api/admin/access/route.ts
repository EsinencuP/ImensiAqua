import { accessRequest } from "@/lib/contracts";
import { getAdminState } from "@/server/admin";
import { handle, parseBody } from "@/server/http";
import { createAccess } from "@/server/web-access";

/** Creates a one-time sign-in link. Works only from Telegram, so a browser session cannot extend itself. */
export function POST(request: Request) {
  return handle(request, async ({ db, employee }) => {
    const now = new Date();
    const token = await createAccess(db, employee, (await parseBody(request, accessRequest)).label, now);
    // The token stays after "#", which browsers do not send to servers or link previews.
    return { url: `${new URL("/login", request.url).href}#${token}`, state: await getAdminState(db, employee, now) };
  });
}
