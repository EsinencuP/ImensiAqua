import { responseCommand } from "@/lib/contracts";
import { handle, parseBody, parseUuid } from "@/server/http";
import { saveResponse } from "@/server/ordering";

type Context = { params: Promise<{ cycleId: string; roomId: string }> };

export function PUT(request: Request, { params }: Context) {
  return handle(request, async ({ db, employee }) => {
    const { cycleId, roomId } = await params;
    const target = { cycleId: parseUuid(cycleId), roomId: parseUuid(roomId) };
    return saveResponse(db, employee, target, await parseBody(request, responseCommand), () => new Date());
  });
}
