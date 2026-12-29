import { expect, it } from "vitest";
import { formatLocalDate, formatBishkek, formatCountdownSmart } from "../src/lib/time";
import { formatVotingDuration } from "../worker/time";

it("presents one instant in the device zone and preserves the host clock", () => {
  const instant = "2026-12-29T21:30:00.000Z";
  const local = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, "0");
  expect(formatLocalDate(instant)).toContain(`${pad(local.getHours())}:${pad(local.getMinutes())}`);
  expect(formatLocalDate(instant, "America/New_York")).toContain("16:30");
  expect(formatBishkek(instant)).toContain("03:30");
  expect(formatLocalDate(null)).toBe("Уточняется");
  expect(formatCountdownSmart(null)).toBe("—");
});

it("formats voting windows without wall-clock times for Telegram", () => {
  expect(formatVotingDuration(24)).toBe("24 ч");
  expect(formatVotingDuration(1.5)).toBe("1 ч 30 мин");
  expect(formatVotingDuration(0.05)).toBe("3 мин");
});
