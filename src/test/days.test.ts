import { describe, expect, it } from "vitest";
import { dayBounds, daysLabel, tidyDays } from "@/lib/days";

describe("a range of days", () => {
  const today = "2026-12-23";
  it("swaps days typed the wrong way round", () => expect(tidyDays("2026-12-09", "2026-12-03", today)).toEqual({ from: "2026-12-03", to: "2026-12-09" }));
  it("stops at today", () => expect(tidyDays("2026-12-20", "2026-12-30", today)).toEqual({ from: "2026-12-20", to: today }));
  it("refuses what isn't a real day", () => {
    for (const v of ["", null, "0002-12-01", "2026-02-31", "hello"]) expect(tidyDays(v, v, today)).toBeNull();
    expect(tidyDays("2027-01-01", "2027-01-02", today)).toBeNull();
  });
  it("covers the whole of the last day", () => {
    const b = dayBounds({ from: "2026-12-03", to: "2026-12-09" });
    expect(b.from).toBe(new Date(2026, 11, 3).toISOString());
    expect(b.to).toBe(new Date(2026, 11, 10).toISOString());
  });
  it("reads naturally", () => {
    const now = new Date(2026, 11, 23);
    expect(daysLabel({ from: "2026-12-03", to: "2026-12-09" }, now)).toBe("3 to 9 December");
    expect(daysLabel({ from: "2026-11-28", to: "2026-12-04" }, now)).toBe("28 November to 4 December");
    expect(daysLabel({ from: "2025-12-28", to: "2026-01-04" }, now)).toBe("28 December 2025 to 4 January 2026");
  });
});
