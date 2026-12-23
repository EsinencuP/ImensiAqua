import { expect, it } from "vitest";
import { addDays, isoWeekday, officeDate, officeInstant } from "@/lib/office-time";

it("keeps 18:00 in Chisinau across winter and summer time", () => {
  expect(officeInstant("2026-12-24", "18:00").toISOString()).toBe("2026-12-24T16:00:00.000Z");
  expect(officeInstant("2027-07-01", "18:00").toISOString()).toBe("2027-07-01T15:00:00.000Z");
});

it("handles the days when clocks change", () => {
  expect(officeInstant("2027-03-28", "09:00").toISOString()).toBe("2027-03-28T06:00:00.000Z");
  expect(officeInstant("2027-03-28", "01:00").toISOString()).toBe("2027-03-27T23:00:00.000Z");
  expect(officeInstant("2027-10-31", "09:00").toISOString()).toBe("2027-10-31T07:00:00.000Z");
});

it("uses the office calendar day around midnight", () => {
  expect(officeDate(new Date("2026-12-23T22:30:00Z"))).toBe("2026-12-24");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(isoWeekday("2026-12-24")).toBe(4);
  expect(isoWeekday("2026-12-27")).toBe(7);
});
