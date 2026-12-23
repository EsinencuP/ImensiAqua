import { botToken } from "@/server/http";
import { createInitData } from "@/server/init-data";

/** Signs a demo user in outside Telegram. Exists only under `next dev`. */
export function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const id = Number(new URL(request.url).searchParams.get("user") ?? 1001);
  if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 400 });
  return Response.json({ initData: createInitData({ id }, botToken(), new Date()) });
}
