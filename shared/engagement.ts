/**
 * Shared constants, ranks, flags, and types for CXRNER ARENA ENGAGEMENT UPDATE 4.0.
 */

export type RankTierId =
  | "rookie"
  | "underground"
  | "rising"
  | "pro"
  | "elite"
  | "master"
  | "apex"
  | "legend";

export interface RankTier4 {
  id: RankTierId;
  label: string;
  minMmr: number;
  color: string;
  emblem: string;
}

export const RANK_TIERS_4: RankTier4[] = [
  { id: "rookie", label: "ROOKIE", minMmr: 0, color: "#9BA3B8", emblem: "◇" },
  { id: "underground", label: "UNDERGROUND", minMmr: 900, color: "#7C8CFF", emblem: "◈" },
  { id: "rising", label: "RISING", minMmr: 1050, color: "#38D9C0", emblem: "△" },
  { id: "pro", label: "PRO", minMmr: 1200, color: "#B7FF2A", emblem: "▲" },
  { id: "elite", label: "ELITE", minMmr: 1350, color: "#F5B942", emblem: "◆" },
  { id: "master", label: "MASTER", minMmr: 1500, color: "#FF784F", emblem: "✦" },
  { id: "apex", label: "APEX", minMmr: 1650, color: "#E066FF", emblem: "✧" },
  { id: "legend", label: "LEGEND", minMmr: 1850, color: "#FF4D8D", emblem: "♛" },
];

export function getRankTier4(mmr: number): RankTier4 {
  const safe = Number.isFinite(mmr) ? mmr : 1000;
  let current = RANK_TIERS_4[0]!;
  for (const tier of RANK_TIERS_4) {
    if (safe >= tier.minMmr) current = tier;
  }
  return current;
}

export function getNextRankTier4(mmr: number): RankTier4 | null {
  const safe = Number.isFinite(mmr) ? mmr : 1000;
  for (const tier of RANK_TIERS_4) {
    if (safe < tier.minMmr) return tier;
  }
  return null;
}

export type ListenerTitle = {
  minVotes: number;
  label: string;
  color: string;
};

export const LISTENER_TITLES: ListenerTitle[] = [
  { minVotes: 0, label: "Гость сцены", color: "#9BA3B8" },
  { minVotes: 3, label: "Слушатель", color: "#38D9C0" },
  { minVotes: 10, label: "Критик", color: "#B7FF2A" },
  { minVotes: 25, label: "Скаут сцены", color: "#F5B942" },
  { minVotes: 50, label: "Хранитель вкуса", color: "#E066FF" },
  { minVotes: 100, label: "Оракул Арены", color: "#FF4D8D" },
];

export function getListenerTitle(votes: number): ListenerTitle {
  let current = LISTENER_TITLES[0]!;
  for (const item of LISTENER_TITLES) {
    if (votes >= item.minVotes) current = item;
  }
  return current;
}

export type LeaderboardBoardKey =
  | "mmr"
  | "season_sp"
  | "xp"
  | "wins"
  | "streak"
  | "listeners"
  | "forecasts"
  | "weekly";

export const LEADERBOARD_BOARDS: Array<{ key: LeaderboardBoardKey; label: string; unit: string }> = [
  { key: "mmr", label: "MMR", unit: "MMR" },
  { key: "season_sp", label: "Сезон SP", unit: "SP" },
  { key: "xp", label: "Опыт XP", unit: "XP" },
  { key: "wins", label: "Победы", unit: "побед" },
  { key: "streak", label: "Серия", unit: "подряд" },
  { key: "listeners", label: "Слушатели", unit: "голосов" },
  { key: "forecasts", label: "Прогнозы", unit: "%" },
  { key: "weekly", label: "За неделю", unit: "XP" },
];

export type MatchmakingStageId = "initial" | "mmr_expanded" | "genre_relaxed" | "open_any";

export interface MatchmakingStageInfo {
  id: MatchmakingStageId;
  label: string;
  hint: string;
  expandMmr: boolean;
  relaxGenre: boolean;
  openAny: boolean;
}

export interface EngagementSettings {
  seasonsEnabled: boolean;
  arenaNightEnabled: boolean;
  forecastsEnabled: boolean;
  massBroadcastEnabled: boolean;
  freeGenreDefault: boolean;
  rankedCooldownHours: number;
  rankedMinMatches: number;
  spWin: number;
  spParticipate: number;
  spQuest: number;
  spVote: number;
  mmrExpandSec: number;
  genreRelaxSec: number;
  openMatchSec: number;
  genesisStatus: "draft" | "published" | "archived";
  genesisColor: string;
  genesisPrizes: Array<{ place: number; label: string }>;
}

export const DEFAULT_ENGAGEMENT_SETTINGS: EngagementSettings = {
  seasonsEnabled: false,
  arenaNightEnabled: false,
  forecastsEnabled: false,
  massBroadcastEnabled: false,
  freeGenreDefault: true,
  rankedCooldownHours: 24,
  rankedMinMatches: 3,
  spWin: 30,
  spParticipate: 10,
  spQuest: 5,
  spVote: 1,
  mmrExpandSec: 15,
  genreRelaxSec: 30,
  openMatchSec: 60,
  genesisStatus: "draft",
  genesisColor: "#B7FF2A",
  genesisPrizes: [
    { place: 1, label: "Персональная обложка и продвижение" },
    { place: 2, label: "Промопост от CXRNER MUSIC" },
    { place: 3, label: "Цифровой титул" },
    { place: 10, label: "TOP 10 в истории сезона" },
  ],
};

export const GENESIS_BOUNDS_UTC = {
  id: "season_genesis",
  title: "GENESIS",
  startsAt: "2026-12-31T18:00:00.000Z", // 1 Jan 2027 00:00 Asia/Bishkek
  endsAt: "2027-01-14T18:00:00.000Z",   // 15 Jan 2027 00:00 Asia/Bishkek (exclusive)
};
