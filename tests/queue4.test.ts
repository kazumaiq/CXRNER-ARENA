import { describe, expect, it } from "vitest";
import {
  evaluatePairRules,
  evaluateSettlementEligibility,
  getMatchmakingStage,
  type PairRuleCandidate,
} from "../worker/rules";

const baseMs = Date.parse("2026-12-30T10:00:00.000Z");

function cand(overrides: Partial<PairRuleCandidate> & { id: string; user_id: string }): PairRuleCandidate {
  return {
    game_mode: "quick_battle",
    genre: "hip-hop",
    mmr_snapshot: 1000,
    xp_snapshot: 100,
    is_sandbox: 0,
    joined_at: new Date(baseMs).toISOString(),
    ...overrides,
  };
}

describe("ENGAGEMENT 4.0 matchmaking rules (15/30/60s)", () => {
  it("transitions stages exactly at 14/15, 29/30, and 59/60 seconds", () => {
    expect(getMatchmakingStage(14).id).toBe("initial");
    expect(getMatchmakingStage(15).id).toBe("mmr_expanded");
    expect(getMatchmakingStage(29).id).toBe("mmr_expanded");
    expect(getMatchmakingStage(30).id).toBe("genre_relaxed");
    expect(getMatchmakingStage(59).id).toBe("genre_relaxed");
    expect(getMatchmakingStage(60).id).toBe("open_any");
  });

  it("matches different genres immediately in Quick Battle when free genre is default", () => {
    const a = cand({ id: "q1", user_id: "u1", genre: "hip-hop" });
    const b = cand({ id: "q2", user_id: "u2", genre: "electronic" });
    const res = evaluatePairRules(a, b, {
      maxInitialMmrGap: 250,
      recentOpponentPairs: new Set(),
      enforceGenreFilter: false,
      nowMs: baseMs + 1000,
    });
    expect(res.allowed).toBe(true);
    if (res.allowed) expect(res.stage).toBe("initial");
  });

  it("relaxes explicit genre filter exactly at 30 seconds", () => {
    const a = cand({ id: "q1", user_id: "u1", genre: "trap" });
    const b = cand({ id: "q2", user_id: "u2", genre: "jazz" });
    const at29 = evaluatePairRules(a, b, {
      maxInitialMmrGap: 250,
      recentOpponentPairs: new Set(),
      enforceGenreFilter: true,
      nowMs: baseMs + 29_000,
    });
    expect(at29).toEqual({ allowed: false, reason: "genre_mismatch" });

    const at30 = evaluatePairRules(a, b, {
      maxInitialMmrGap: 250,
      recentOpponentPairs: new Set(),
      enforceGenreFilter: true,
      nowMs: baseMs + 30_000,
    });
    expect(at30.allowed).toBe(true);
  });

  it("expands ranked MMR window at 15s and opens fully at 60s", () => {
    const a = cand({ id: "q1", user_id: "u1", game_mode: "ranked_battle", mmr_snapshot: 1000 });
    const b = cand({ id: "q2", user_id: "u2", game_mode: "ranked_battle", mmr_snapshot: 1450 });
    const at14 = evaluatePairRules(a, b, { maxInitialMmrGap: 250, recentOpponentPairs: new Set(), nowMs: baseMs + 14_000 });
    expect(at14).toEqual({ allowed: false, reason: "mmr_gap" });

    const at15 = evaluatePairRules(a, b, { maxInitialMmrGap: 250, recentOpponentPairs: new Set(), nowMs: baseMs + 15_000 });
    expect(at15.allowed).toBe(true);

    const c = cand({ id: "q3", user_id: "u3", game_mode: "ranked_battle", mmr_snapshot: 2400 });
    const at59 = evaluatePairRules(a, c, { maxInitialMmrGap: 250, recentOpponentPairs: new Set(), nowMs: baseMs + 59_000 });
    expect(at59).toEqual({ allowed: false, reason: "mmr_gap" });

    const at60 = evaluatePairRules(a, c, { maxInitialMmrGap: 250, recentOpponentPairs: new Set(), nowMs: baseMs + 60_000 });
    expect(at60.allowed).toBe(true);
  });

  it("never allows self-match, mode mixing, sandbox mixing, or blocked pairs", () => {
    const a = cand({ id: "q1", user_id: "u1" });
    expect(evaluatePairRules(a, cand({ id: "q2", user_id: "u1" }), { maxInitialMmrGap: 250, recentOpponentPairs: new Set() })).toEqual({ allowed: false, reason: "same_user" });
    expect(evaluatePairRules(a, cand({ id: "q2", user_id: "u2", game_mode: "ranked_battle" }), { maxInitialMmrGap: 250, recentOpponentPairs: new Set() })).toEqual({ allowed: false, reason: "mode_mismatch" });
    expect(evaluatePairRules(a, cand({ id: "q2", user_id: "u2", is_sandbox: 1 }), { maxInitialMmrGap: 250, recentOpponentPairs: new Set() })).toEqual({ allowed: false, reason: "sandbox_mismatch" });
    expect(evaluatePairRules(a, cand({ id: "q2", user_id: "u2" }), { maxInitialMmrGap: 250, recentOpponentPairs: new Set(), blockedPairs: new Set(["u1:u2"]) })).toEqual({ allowed: false, reason: "blocked" });
  });

  it("enforces zero-turnout, 24h repeat, and friend_battle settlement rules", () => {
    expect(evaluateSettlementEligibility({ gameMode: "quick_battle", totalVotes: 0, repeatOfficialPairIn24h: false, isSandbox: false, settings: { seasonsEnabled: true } })).toMatchObject({
      countStats: false, awardMmr: false, awardXp: false, awardSp: false, zeroTurnout: true,
    });
    expect(evaluateSettlementEligibility({ gameMode: "quick_battle", totalVotes: 5, repeatOfficialPairIn24h: true, isSandbox: false, settings: { seasonsEnabled: true } })).toMatchObject({
      countStats: false, awardMmr: false, awardXp: false, awardSp: false, repeat24h: true,
    });
    expect(evaluateSettlementEligibility({ gameMode: "friend_battle", totalVotes: 3, repeatOfficialPairIn24h: false, isSandbox: false, settings: { seasonsEnabled: true } })).toMatchObject({
      countStats: true, awardMmr: false, awardXp: true, awardSp: true,
    });
    expect(evaluateSettlementEligibility({ gameMode: "quick_battle", totalVotes: 3, repeatOfficialPairIn24h: false, isSandbox: false, settings: { seasonsEnabled: false } })).toMatchObject({
      countStats: true, awardMmr: true, awardXp: true, awardSp: false,
    });
  });
});
