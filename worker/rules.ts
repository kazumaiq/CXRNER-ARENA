import type { EngagementSettings, MatchmakingStageInfo } from "../shared/engagement";

export function getMatchmakingStage(
  waitSeconds: number,
  thresholds: { mmrExpandSec?: number; genreRelaxSec?: number; openMatchSec?: number } = {}
): MatchmakingStageInfo {
  const mmrExpandSec = thresholds.mmrExpandSec ?? 15;
  const genreRelaxSec = thresholds.genreRelaxSec ?? 30;
  const openMatchSec = thresholds.openMatchSec ?? 60;
  const safe = Math.max(0, waitSeconds);

  if (safe >= openMatchSec) {
    return {
      id: "open_any",
      label: "Свободный поиск",
      hint: "Допускается любой доступный соперник этого режима",
      expandMmr: true,
      relaxGenre: true,
      openAny: true,
    };
  }
  if (safe >= genreRelaxSec) {
    return {
      id: "genre_relaxed",
      label: "Без фильтра жанра",
      hint: "Фильтр жанра снят, ищем любого подходящего соперника",
      expandMmr: true,
      relaxGenre: true,
      openAny: false,
    };
  }
  if (safe >= mmrExpandSec) {
    return {
      id: "mmr_expanded",
      label: "Широкий диапазон MMR",
      hint: "Диапазон рейтинга расширен для быстрого подбора",
      expandMmr: true,
      relaxGenre: false,
      openAny: false,
    };
  }
  return {
    id: "initial",
    label: "Подбор лучшей пары",
    hint: "Ищем наиболее близкого по уровню соперника",
    expandMmr: false,
    relaxGenre: false,
    openAny: false,
  };
}

export interface PairRuleCandidate {
  id: string;
  user_id: string;
  game_mode: string;
  genre: string;
  mmr_snapshot: number;
  xp_snapshot: number;
  is_sandbox: number;
  joined_at: string;
}

export interface PairRuleOptions {
  maxInitialMmrGap: number;
  recentOpponentPairs: Set<string>;
  blockedPairs?: Set<string>;
  enforceGenreFilter?: boolean;
  nowMs?: number;
  mmrExpandSec?: number;
  genreRelaxSec?: number;
  openMatchSec?: number;
}

export type PairRuleResult =
  | { allowed: true; score: number; stage: MatchmakingStageInfo["id"]; waitSec: number }
  | { allowed: false; reason: "same_user" | "mode_mismatch" | "sandbox_mismatch" | "blocked" | "mmr_gap" | "genre_mismatch" | "recent_rematch" };

export function evaluatePairRules(
  a: PairRuleCandidate,
  b: PairRuleCandidate,
  opts: PairRuleOptions
): PairRuleResult {
  if (a.user_id === b.user_id) return { allowed: false, reason: "same_user" };
  if (a.game_mode !== b.game_mode) return { allowed: false, reason: "mode_mismatch" };
  if (a.is_sandbox !== b.is_sandbox) return { allowed: false, reason: "sandbox_mismatch" };

  const pairKey = [a.user_id, b.user_id].sort().join(":");
  if (opts.blockedPairs?.has(pairKey)) return { allowed: false, reason: "blocked" };

  const nowMs = opts.nowMs ?? Date.now();
  const waitASec = Math.max(0, (nowMs - Date.parse(a.joined_at)) / 1000);
  const waitBSec = Math.max(0, (nowMs - Date.parse(b.joined_at)) / 1000);
  const maxWaitSec = Math.max(waitASec, waitBSec);
  const stage = getMatchmakingStage(maxWaitSec, {
    mmrExpandSec: opts.mmrExpandSec,
    genreRelaxSec: opts.genreRelaxSec,
    openMatchSec: opts.openMatchSec,
  });

  // Genre filter only applies when explicitly enabled and before 30s
  const genreMatch = (a.genre || "").trim().toLowerCase() === (b.genre || "").trim().toLowerCase();
  if (opts.enforceGenreFilter && !stage.relaxGenre && !genreMatch && (a.genre || "").trim() && (b.genre || "").trim()) {
    return { allowed: false, reason: "genre_mismatch" };
  }

  // MMR gap constraint applies to ranked_battle, expanding at 15s and relaxing fully at 60s
  const mmrGap = Math.abs((a.mmr_snapshot ?? 1000) - (b.mmr_snapshot ?? 1000));
  if (a.game_mode === "ranked_battle" && !stage.openAny) {
    const allowedGap = stage.expandMmr
      ? Math.max(opts.maxInitialMmrGap * 2, opts.maxInitialMmrGap + 400 + Math.floor(maxWaitSec / 10) * 60)
      : opts.maxInitialMmrGap;
    if (mmrGap > allowedGap) {
      return { allowed: false, reason: "mmr_gap" };
    }
  }

  // Scoring — prefer genre match, close MMR/XP, longer wait, avoid recent rematch
  let score = 1000;
  if (genreMatch) score += 220;
  score += Math.max(0, 300 - mmrGap * 0.6);
  const xpGap = Math.abs((a.xp_snapshot ?? 0) - (b.xp_snapshot ?? 0));
  score += Math.max(0, 120 - xpGap * 0.08);
  score += Math.min(250, ((waitASec + waitBSec) / 60) * 4);
  if (opts.recentOpponentPairs.has(pairKey)) {
    score -= stage.openAny ? 120 : 450;
  }

  return { allowed: true, score, stage: stage.id, waitSec: Math.round(maxWaitSec) };
}

export interface SettlementEligibility {
  countStats: boolean;
  awardMmr: boolean;
  awardXp: boolean;
  awardSp: boolean;
  zeroTurnout: boolean;
  repeat24h: boolean;
  reason: string | null;
}

export function evaluateSettlementEligibility(input: {
  gameMode: string;
  totalVotes: number;
  repeatOfficialPairIn24h: boolean;
  isSandbox: boolean;
  settings: Pick<EngagementSettings, "seasonsEnabled">;
}): SettlementEligibility {
  if (input.isSandbox) {
    return {
      countStats: false,
      awardMmr: false,
      awardXp: false,
      awardSp: false,
      zeroTurnout: input.totalVotes === 0,
      repeat24h: false,
      reason: "sandbox",
    };
  }
  const zeroTurnout = input.totalVotes <= 0;
  const repeat24h = input.repeatOfficialPairIn24h;
  const isFriend = input.gameMode === "friend_battle";

  if (zeroTurnout) {
    return {
      countStats: false,
      awardMmr: false,
      awardXp: false,
      awardSp: false,
      zeroTurnout: true,
      repeat24h,
      reason: "zero_turnout",
    };
  }
  if (repeat24h) {
    return {
      countStats: false,
      awardMmr: false,
      awardXp: false,
      awardSp: false,
      zeroTurnout: false,
      repeat24h: true,
      reason: "repeat_24h",
    };
  }

  return {
    countStats: true,
    awardMmr: !isFriend,
    awardXp: true,
    awardSp: input.settings.seasonsEnabled,
    zeroTurnout: false,
    repeat24h: false,
    reason: null,
  };
}
