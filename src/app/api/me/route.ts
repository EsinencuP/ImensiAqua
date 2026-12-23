import { preferencesPatch } from "@/lib/contracts";
import { handle, parseBody } from "@/server/http";
import { syncCycles } from "@/server/schedule";
import { getState, updatePreferences } from "@/server/ordering";

export function GET(request: Request) {
  return handle(request, async ({ db, employee }) => {
    const now = new Date();
    await syncCycles(db, now);
    return getState(db, employee, now);
  });
}

export function PATCH(request: Request) {
  return handle(request, async ({ db, employee }) => {
    await updatePreferences(db, employee, await parseBody(request, preferencesPatch));
    return { ok: true };
  });
}
