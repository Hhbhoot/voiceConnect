import { describe, it, expect } from "vitest";
import { formatDay, formatDuration, getInitials } from "./format";

describe("formatDuration", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDuration(7)).toBe("0:07");
    expect(formatDuration(750)).toBe("12:30");
    expect(formatDuration(3750)).toBe("1:02:30");
  });

  it("handles missing and invalid values", () => {
    expect(formatDuration(NaN)).toBe("0:00");
    expect(formatDuration(-5)).toBe("0:00");
  });
});

describe("formatDay", () => {
  const now = new Date(2026, 5, 10, 0, 30);

  it("uses calendar days, not 24 hours", () => {
    const lateYesterday = new Date(2026, 5, 9, 23, 50).toISOString();
    expect(formatDay(now.toISOString(), now)).toBe("Today");
    expect(formatDay(lateYesterday, now)).toBe("Yesterday");
  });

  it("includes the year only for other years", () => {
    expect(formatDay(new Date(2025, 2, 1).toISOString(), now)).toMatch(/2025/);
    expect(formatDay(new Date(2026, 2, 1).toISOString(), now)).not.toMatch(
      /2026/,
    );
  });
});

describe("getInitials", () => {
  it("uses the first two words", () => {
    expect(getInitials("Aisha Khan")).toBe("AK");
    expect(getInitials("tom_becker")).toBe("TB");
    expect(getInitials("hitesh")).toBe("H");
    expect(getInitials("  ")).toBe("?");
  });
});
