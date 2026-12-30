import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGAGEMENT_SETTINGS,
  GENESIS_BOUNDS_UTC,
  LEADERBOARD_BOARDS,
  RANK_TIERS_4,
  getListenerTitle,
  getNextRankTier4,
  getRankTier4,
} from "../shared/engagement";

describe("ENGAGEMENT 4.0 shared configuration", () => {
  it("keeps risky features OFF and GENESIS as draft by default", () => {
    expect(DEFAULT_ENGAGEMENT_SETTINGS.seasonsEnabled).toBe(false);
    expect(DEFAULT_ENGAGEMENT_SETTINGS.arenaNightEnabled).toBe(false);
    expect(DEFAULT_ENGAGEMENT_SETTINGS.forecastsEnabled).toBe(false);
    expect(DEFAULT_ENGAGEMENT_SETTINGS.massBroadcastEnabled).toBe(false);
    expect(DEFAULT_ENGAGEMENT_SETTINGS.freeGenreDefault).toBe(true);
    expect(DEFAULT_ENGAGEMENT_SETTINGS.genesisStatus).toBe("draft");
    expect(GENESIS_BOUNDS_UTC.startsAt).toBe("2026-12-31T18:00:00.000Z");
    expect(GENESIS_BOUNDS_UTC.endsAt).toBe("2027-01-14T18:00:00.000Z");
  });

  it("defines 8 distinct ranks and 8 separate leaderboards", () => {
    expect(RANK_TIERS_4).toHaveLength(8);
    expect(new Set(RANK_TIERS_4.map((r) => r.id)).size).toBe(8);
    expect(LEADERBOARD_BOARDS).toHaveLength(8);
    expect(new Set(LEADERBOARD_BOARDS.map((b) => b.key)).size).toBe(8);
  });

  it("maps MMR accurately to 8 rank tiers and next tier", () => {
    expect(getRankTier4(0).id).toBe("rookie");
    expect(getRankTier4(1000).id).toBe("underground");
    expect(getRankTier4(1250).id).toBe("pro");
    expect(getRankTier4(1900).id).toBe("legend");
    expect(getNextRankTier4(1000)?.id).toBe("rising");
    expect(getNextRankTier4(1900)).toBeNull();
  });

  it("maps vote counts to listener titles", () => {
    expect(getListenerTitle(0).label).toBe("Гость сцены");
    expect(getListenerTitle(3).label).toBe("Слушатель");
    expect(getListenerTitle(25).label).toBe("Скаут сцены");
    expect(getListenerTitle(100).label).toBe("Оракул Арены");
  });
});
