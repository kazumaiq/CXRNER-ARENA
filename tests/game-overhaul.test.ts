import { describe, expect, it } from "vitest";
import { encodeQrMatrix } from "../shared/qr";
import { computeDivision, parseStartParam } from "../shared/types";
import { scoreQueuePair, type QueueRow } from "../worker/matchmaker";
import { computeEloDelta } from "../worker/progression";

describe("CXRNER ARENA Game Overhaul 3.0", () => {
  it("computes symmetric ELO deltas correctly", () => {
    const even = computeEloDelta(1000, 1000, 1, 32);
    expect(even.deltaA).toBe(16);
    expect(even.deltaB).toBe(-16);

    const draw = computeEloDelta(1200, 1200, 0.5, 32);
    expect(draw.deltaA).toBe(0);
    expect(draw.deltaB).toBe(0);

    const upset = computeEloDelta(900, 1300, 1, 32);
    expect(upset.deltaA).toBeGreaterThan(25);
    expect(upset.deltaB).toBeLessThan(-25);
  });

  it("maps MMR into expected divisions with bounded progress", () => {
    expect(computeDivision(800).current).toBe("Bronze");
    expect(computeDivision(1000).current).toBe("Silver");
    expect(computeDivision(1150).current).toBe("Gold");
    expect(computeDivision(1300).current).toBe("Platinum");
    expect(computeDivision(1500).current).toBe("Diamond");
    const apex = computeDivision(1900);
    expect(apex.current).toBe("Apex");
    expect(apex.next).toBeNull();
    expect(apex.progress).toBe(1);
  });

  it("scores matchmaking pairs favoring same genre and close MMR, forbidding self-match", () => {
    const base: QueueRow = {
      id: "q1",
      user_id: "u1",
      track_id: "t1",
      game_mode: "ranked_battle",
      genre: "Phonk",
      duration_hours: 24,
      mmr_snapshot: 1100,
      xp_snapshot: 500,
      status: "searching",
      is_sandbox: 0,
      joined_at: new Date().toISOString(),
    };

    expect(scoreQueuePair(base, { ...base, id: "q2" }, 200, new Set())).toBeNull();
    expect(scoreQueuePair(base, { ...base, id: "q2", user_id: "u2", is_sandbox: 1 }, 200, new Set())).toBeNull();
    expect(scoreQueuePair(base, { ...base, id: "q2", user_id: "u2", mmr_snapshot: 1600 }, 200, new Set())).toBeNull();

    const sameGenre = scoreQueuePair(base, { ...base, id: "q2", user_id: "u2", mmr_snapshot: 1120, genre: "Phonk" }, 200, new Set());
    const diffGenre = scoreQueuePair(base, { ...base, id: "q3", user_id: "u3", mmr_snapshot: 1120, genre: "Pop" }, 200, new Set());
    expect(sameGenre).not.toBeNull();
    expect(diffGenre).not.toBeNull();
    expect(sameGenre!).toBeGreaterThan(diffGenre!);
  });

  it("parses Telegram startapp deep links accurately", () => {
    expect(parseStartParam("m_abc123")).toEqual({ route: "/match/abc123", refCode: null, targetKind: "match", targetId: "abc123" });
    expect(parseStartParam("c_XYZ789")).toEqual({ route: "/challenge-invite/XYZ789", refCode: null, targetKind: "challenge", targetId: "XYZ789" });
    expect(parseStartParam("u_usr_1")).toEqual({ route: "/u/usr_1", refCode: null, targetKind: "user", targetId: "usr_1" });
    expect(parseStartParam("t_evt_9")).toEqual({ route: "/bracket/evt_9", refCode: null, targetKind: "event", targetId: "evt_9" });
    expect(parseStartParam("k_arena")).toEqual({ route: "/king", refCode: null, targetKind: "king", targetId: "arena" });
    expect(parseStartParam("m_abc123_r_cx_1234abcd")).toEqual({ route: "/match/abc123", refCode: "cx_1234abcd", targetKind: "match", targetId: "abc123" });
    expect(parseStartParam("")).toEqual({ route: null, refCode: null, targetKind: "arena", targetId: null });
  });

  it("generates deterministic square QR matrix for poster URLs", () => {
    const mat = encodeQrMatrix("https://t.me/cxrner_arenabot?startapp=m_test123");
    expect(mat.length).toBeGreaterThanOrEqual(21);
    expect(mat[0]?.length).toBe(mat.length);
    // Finder pattern top-left dark pixel
    expect(mat[0]?.[0]).toBe(true);
    expect(mat[6]?.[6]).toBe(true);
  });
});
