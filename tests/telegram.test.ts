import { afterEach, describe, expect, it, vi } from "vitest";
import { createTelegram } from "@/server/telegram";

const send = (answer: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  return createTelegram("1:test").send(5, "text");
};
const json = (body: object) => async () => Response.json(body);
afterEach(() => vi.unstubAllGlobals());

describe("send", () => {
  it("tells a refusal, a temporary error and an unknown outcome apart", async () => {
    expect(await send(json({ ok: true, result: {} }))).toEqual({ status: "sent" });
    expect(await send(json({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" })))
      .toEqual({ status: "failed", error: "403 Forbidden: bot was blocked by the user" });
    expect(await send(json({ ok: false, error_code: 429, description: "Too Many Requests" }))).toMatchObject({ status: "retry" });
    expect(await send(() => Promise.reject(new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } })))).toMatchObject({ status: "retry" });
    expect(await send(() => Promise.reject(new DOMException("timed out", "TimeoutError")))).toEqual({ status: "unknown", error: "TimeoutError" });
  });
});
