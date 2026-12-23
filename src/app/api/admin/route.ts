import { adminCommand } from "@/lib/contracts";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { botToken, handle, parseBody } from "@/server/http";
import { announceAssignments } from "@/server/notify";
import { syncCycles } from "@/server/schedule";
import { createTelegram } from "@/server/telegram";

export function GET(request: Request) {
  return handle(request, async ({ db, employee, webLabel }) => {
    const now = new Date();
    await syncCycles(db, now);
    return getAdminState(db, employee, now, webLabel);
  }, { allowWeb: true });
}

export function POST(request: Request) {
  return handle(request, async ({ db, employee, webLabel }) =>
    runAdminCommand(db, employee, await parseBody(request, adminCommand), new Date(), {
      webLabel,
      onAssigned: (assignments) => announceAssignments(db, createTelegram(botToken()), new URL("/", request.url).href, assignments),
    }), { allowWeb: true });
}
