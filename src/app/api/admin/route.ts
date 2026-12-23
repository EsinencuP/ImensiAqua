import { adminCommand } from "@/lib/contracts";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { botToken, handleAdmin, parseBody } from "@/server/http";
import { announceAssignments } from "@/server/notify";
import { syncCycles } from "@/server/schedule";
import { createTelegram } from "@/server/telegram";

export function GET(request: Request) {
  return handleAdmin(request, async ({ db, employee }) => {
    const now = new Date();
    await syncCycles(db, now);
    return getAdminState(db, employee, now);
  });
}

export function POST(request: Request) {
  return handleAdmin(request, async ({ db, employee }) =>
    runAdminCommand(db, employee, await parseBody(request, adminCommand), new Date(), {
      onAssigned: (assignments) => announceAssignments(db, createTelegram(botToken()), new URL("/", request.url).href, assignments),
    }));
}
