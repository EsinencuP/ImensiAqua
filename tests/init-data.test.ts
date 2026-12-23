import { describe, expect, it } from "vitest";
import { createInitData, verifyInitData } from "@/server/init-data";

const TOKEN = "1:test";
const NOW = new Date("2026-12-24T10:00:00Z");
const later = (seconds: number) => new Date(+NOW + seconds * 1000);

describe("verifyInitData", () => {
  const data = createInitData({ id: 42, first_name: "Ион & Ана" }, TOKEN, NOW);

  it("accepts data signed with the bot token", () => {
    expect(verifyInitData(data, TOKEN, later(60))).toEqual({ id: 42, first_name: "Ион & Ана" });
  });
  it("rejects another bot's signature", () => {
    expect(verifyInitData(data, "2:other", NOW)).toBeNull();
  });
  it("rejects a changed user", () => {
    const params = new URLSearchParams(data);
    params.set("user", JSON.stringify({ id: 43 }));
    expect(verifyInitData(params.toString(), TOKEN, NOW)).toBeNull();
  });
  it("rejects stale and future data", () => {
    expect(verifyInitData(data, TOKEN, later(24 * 3600 + 1))).toBeNull();
    expect(verifyInitData(data, TOKEN, later(-120))).toBeNull();
  });
  it("rejects missing or malformed hashes", () => {
    expect(verifyInitData("", TOKEN, NOW)).toBeNull();
    expect(verifyInitData("user=%7B%7D&hash=zz", TOKEN, NOW)).toBeNull();
  });
});
