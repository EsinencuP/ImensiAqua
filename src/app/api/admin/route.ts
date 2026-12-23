import { adminCommand } from "@/lib/contracts";
import { getAdminState, runAdminCommand } from "@/server/admin";
import { handle, parseBody } from "@/server/http";
import { syncCycles } from "@/server/schedule";

export function GET(request: Request) {
  return handle(request, async ({ db, employee }) => {
    const now = new Date();
    await syncCycles(db, now);
    return getAdminState(db, employee, now);
  });
}

export function POST(request: Request) {
  return handle(request, async ({ db, employee }) =>
    runAdminCommand(db, employee, await parseBody(request, adminCommand), new Date()));
}
