export type UserRole = "listener" | "artist" | "judge" | "host" | "admin";

export type EventMode =
  | "tournament"
  | "blind_listening"
  | "king_of_arena"
  | "producer_challenge";

export type EventStatus = "draft" | "submissions_open" | "upcoming" | "live" | "ended";

export type MatchStatus =
  | "scheduled"
  | "listening"
  | "voting"
  | "closed"
  | "tie"
  | "revealed";

export type StageScene =
  | "waiting"
  | "duel"
  | "voting"
  | "reveal"
  | "bracket"
  | "finale";

export type SubmissionStatus =
  | "draft"
  | "submitted"
  | "reviewing"
  | "needs_revision"
  | "accepted"
  | "rejected";

export type TournamentStage =
  | "blind_listening"
  | "technical_review"
  | "second_demo"
  | "final";

export type RankId =
  | "Rookie"
  | "Underground"
  | "Rising"
  | "Pro"
  | "Elite"
  | "Legend";

export const RANKS: ReadonlyArray<{ id: RankId; minXp: number; label: string }> = [
  { id: "Rookie", minXp: 0, label: "Rookie" },
  { id: "Underground", minXp: 150, label: "Underground" },
  { id: "Rising", minXp: 400, label: "Rising" },
  { id: "Pro", minXp: 850, label: "Pro" },
  { id: "Elite", minXp: 1500, label: "Elite" },
  { id: "Legend", minXp: 2500, label: "Legend" },
];

export function computeRank(xp: number): {
  current: RankId;
  next: RankId | null;
  minXp: number;
  nextXp: number | null;
  progress: number;
  remaining: number;
} {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    const r = RANKS[i];
    if (r && xp >= r.minXp) idx = i;
  }
  const cur = RANKS[idx] ?? RANKS[0]!;
  const nxt = RANKS[idx + 1] ?? null;
  if (!nxt) {
    return { current: cur.id, next: null, minXp: cur.minXp, nextXp: null, progress: 1, remaining: 0 };
  }
  const span = Math.max(1, nxt.minXp - cur.minXp);
  const progress = Math.min(1, Math.max(0, (xp - cur.minXp) / span));
  return {
    current: cur.id,
    next: nxt.id,
    minXp: cur.minXp,
    nextXp: nxt.minXp,
    progress,
    remaining: Math.max(0, nxt.minXp - xp),
  };
}

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  draft: "Черновик",
  submitted: "Отправлена",
  reviewing: "На проверке",
  needs_revision: "На правках",
  accepted: "Принята",
  rejected: "Отклонена",
};

export const STAGE_LABELS: Record<TournamentStage, string> = {
  blind_listening: "Blind Listening",
  technical_review: "Technical Review",
  second_demo: "Second Demo",
  final: "Final",
};

export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  scheduled: "Скоро",
  listening: "Прослушивание",
  voting: "Голосование",
  closed: "Закрыто",
  tie: "Ничья",
  revealed: "Итог раскрыт",
};

export interface AuthUser {
  id: string;
  telegramId: string;
  displayName: string;
  username: string | null;
  role: UserRole;
  trustedJudgeKey: string | null;
  avatarUrl: string | null;
  xp: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak: number;
  mmr: number;
  peakMmr: number;
  division: ReturnType<typeof computeDivision>;
  coins: number;
  rank: ReturnType<typeof computeRank>;
  collabOpen: boolean;
  genres: string[];
  rolesList: string[];
  bio: string;
  contactHandle?: string | null;
  refCode: string;
  equippedFrame: string;
  equippedBanner: string;
  equippedVinyl: string;
  equippedTitle: string;
  graphicsQuality: GraphicsQuality;
  onboardingDone: boolean;
  notifySubmission: boolean;
  notifyMatchStart: boolean;
  notifyMatchResult: boolean;
  notifyQueue: boolean;
  notifyEndingSoon: boolean;
  notifySocial: boolean;
  notifyChallenges: boolean;
  reducedMotion: boolean;
  isDevSession: boolean;
}

export type GameMode =
  | "quick_battle"
  | "ranked_battle"
  | "blind_listening"
  | "king_of_arena"
  | "producer_challenge"
  | "friend_battle"
  | "tournament"
  | "special_event";

export type GraphicsQuality = "high" | "medium" | "low";
export type VotingDurationHours = 1 | 6 | 12 | 24 | 48;
export type ReactionType = "fire" | "diamond" | "bolt" | "headphones" | "crown";
export type PosterKind =
  | "vs_square"
  | "vs_story"
  | "vs_banner"
  | "vote_me"
  | "winner"
  | "results"
  | "rank_up"
  | "king"
  | "bracket";
export type PosterTemplate = "nebula_chrome" | "obsidian_gold" | "cyber_pulse";

export const GAME_MODE_LABELS: Record<GameMode, string> = {
  quick_battle: "Quick Battle",
  ranked_battle: "Ranked Battle",
  blind_listening: "Blind Listening",
  king_of_arena: "King of the Arena",
  producer_challenge: "Producer Challenge",
  friend_battle: "Friend Battle",
  tournament: "Турнир",
  special_event: "Спецсобытие",
};

export const GAME_MODE_SHORT_RU: Record<GameMode, string> = {
  quick_battle: "Быстрая дуэль",
  ranked_battle: "Рейтинг MMR",
  blind_listening: "Слепая дуэль",
  king_of_arena: "Трон Арены",
  producer_challenge: "Челлендж",
  friend_battle: "Вызов другу",
  tournament: "Турнир",
  special_event: "Спецэфир",
};

export type MmrDivisionId = "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond" | "Apex";

export const DIVISIONS: ReadonlyArray<{ id: MmrDivisionId; minMmr: number; color: string }> = [
  { id: "Bronze", minMmr: 0, color: "#C7927A" },
  { id: "Silver", minMmr: 950, color: "#CBD5E8" },
  { id: "Gold", minMmr: 1100, color: "#F5CE75" },
  { id: "Platinum", minMmr: 1250, color: "#6ADFFF" },
  { id: "Diamond", minMmr: 1450, color: "#C18AFF" },
  { id: "Apex", minMmr: 1700, color: "#FF5E9C" },
];

export function computeDivision(mmr: number): {
  current: MmrDivisionId;
  next: MmrDivisionId | null;
  color: string;
  minMmr: number;
  nextMmr: number | null;
  progress: number;
  remaining: number;
} {
  let idx = 0;
  for (let i = 0; i < DIVISIONS.length; i++) {
    if (mmr >= DIVISIONS[i]!.minMmr) idx = i;
  }
  const cur = DIVISIONS[idx] ?? DIVISIONS[0]!;
  const nxt = DIVISIONS[idx + 1] ?? null;
  if (!nxt) {
    return { current: cur.id, next: null, color: cur.color, minMmr: cur.minMmr, nextMmr: null, progress: 1, remaining: 0 };
  }
  const span = Math.max(1, nxt.minMmr - cur.minMmr);
  return {
    current: cur.id,
    next: nxt.id,
    color: cur.color,
    minMmr: cur.minMmr,
    nextMmr: nxt.minMmr,
    progress: Math.min(1, Math.max(0, (mmr - cur.minMmr) / span)),
    remaining: Math.max(0, nxt.minMmr - mmr),
  };
}

export interface TrackPreviewDTO {
  side: "A" | "B";
  previewUrl: string;
  durationSec: number;
  peaks: number[];
  bpmHint: number | null;
}

export interface RevealedArtistDTO {
  submissionId: string;
  userId?: string | null;
  artistName: string;
  trackTitle: string;
  genre: string;
  coverUrl: string;
  avatarUrl: string | null;
  equippedFrame?: string;
}

export interface ScoreBreakdownDTO {
  audienceA: number;
  audienceB: number;
  audiencePctA: number;
  audiencePctB: number;
  audiencePointsA: number;
  audiencePointsB: number;
  judgePointsA: number;
  judgePointsB: number;
  totalA: number;
  totalB: number;
  judgesVoted: Array<{
    judgeName: string;
    side: "A" | "B";
  }>;
  judgesTotal: number;
  maxPoints: number;
}

export interface MatchReactionsDTO {
  A: Record<string, number>;
  B: Record<string, number>;
  myReactions: string[]; // `${side}:${reaction}`
}

export interface MatchSnapshotDTO {
  finish?: {
    admin: boolean;
    participant: boolean;
    state: "idle" | "sent" | "received";
    requestId: string | null;
  } | null;
  matchId: string;
  eventId: string;
  eventTitle: string;
  eventMode: EventMode;
  gameMode: GameMode;
  isBlind: boolean;
  isAuto: boolean;
  isSandbox: boolean;
  durationHours: number;
  mmrStake: number;
  mmrDeltaA: number | null;
  mmrDeltaB: number | null;
  userAId: string | null;
  userBId: string | null;
  stage: TournamentStage;
  roundNumber: number;
  roundLabel: string;
  pairNumber: number;
  totalPairsInRound: number;
  status: MatchStatus;
  scene: StageScene;
  votingRound: number;
  votingClosesAt: string | null;
  listenThresholdSec: number;
  publicLivePercentages: boolean;
  isRehearsal: boolean;
  winnerSide: "A" | "B" | "TIE" | null;
  winReason: string | null;
  nextMatchId: string | null;
  nextMatchSlot: "A" | "B" | null;
  sideA: TrackPreviewDTO | null;
  sideB: TrackPreviewDTO | null;
  /** Strictly null until status === 'revealed' when isBlind (except for host/admin view) */
  revealA: RevealedArtistDTO | null;
  revealB: RevealedArtistDTO | null;
  /** Hidden from listeners until reveal unless publicLivePercentages === true */
  scores: ScoreBreakdownDTO | null;
  liveAudiencePct: { a: number; b: number; total: number } | null;
  userListen: { aSec: number; bSec: number; requiredA: number; requiredB: number; canVote: boolean };
  userVote: { side: "A" | "B"; votingRound: number } | null;
  reactions: MatchReactionsDTO;
  posterSquareId: string | null;
  posterStoryId: string | null;
  stageAudio: { playing: boolean; side: "A" | "B"; positionSec: number; updatedAtMs: number };
  goldenSaved: { side: "A" | "B"; judgeName: string } | null;
  stateVersion: number;
  serverTimeMs: number;
  presenceCount: number;
  hasFullControl?: boolean;
}

export interface LiveStudioContractV1 {
  schemaVersion: "1.0";
  eventId: string;
  stateVersion: number;
  serverTimeMs: number;
  scene: StageScene;
  activeMatchId: string | null;
  pairLabel: string | null;
  status: MatchStatus | null;
  votingClosesAt: string | null;
  qrUrl: string;
  stageAudio: { playing: boolean; side: "A" | "B"; positionSec: number };
  winnerSide: "A" | "B" | "TIE" | null;
  revealedNames: { a: string | null; b: string | null };
  isRehearsal: boolean;
}

export interface EventSummaryDTO {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  mode: EventMode;
  gameMode: GameMode;
  isSpecial: boolean;
  isPaused: boolean;
  defaultDurationHours: number;
  status: EventStatus;
  startsAt: string | null;
  submissionsDeadlineAt: string | null;
  maxSlots: number;
  stages: TournamentStage[];
  activeMatchId: string | null;
  activePairLabel: string | null;
  totalMatches: number;
  revealedMatches: number;
  presenceCount: number;
  rules: string | null;
  prize: string | null;
  theme: string | null;
}

export interface SubmissionDTO {
  id: string;
  eventId: string;
  userId: string;
  artistName: string;
  contact: string | null;
  genre: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  track1Title: string;
  track1Status: "empty" | "uploaded" | "clean" | "error";
  track1DurationSec: number;
  track1StartSec: number;
  track1EndSec: number;
  track1CleanError: string | null;
  track2Title: string | null;
  track2Status: "empty" | "uploaded" | "clean" | "error";
  track2DurationSec: number;
  track2StartSec: number;
  track2EndSec: number;
  track2CleanError: string | null;
  rightsConfirmed: boolean;
  broadcastConfirmed: boolean;
  status: SubmissionStatus;
  moderationReason: string | null;
  createdAt: string;
  updatedAt: string;
  history: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    actorName: string;
    createdAt: string;
  }>;
}

export interface ArtistTrackDTO {
  id: string;
  userId: string;
  artistName: string;
  title: string;
  genre: string;
  bpm: number | null;
  coverUrl: string | null;
  previewUrl: string | null;
  durationSec: number;
  startSec: number;
  endSec: number;
  peaks: number[];
  cleanStatus: "empty" | "uploaded" | "clean" | "error";
  moderationStatus: "draft" | "pending" | "approved" | "rejected";
  moderationReason: string | null;
  isPublicDemo: boolean;
  playsCount: number;
  winsCount: number;
  battlesCount: number;
  createdAt: string;
}

export interface QueueEntryDTO {
  id: string;
  userId: string;
  trackId: string;
  trackTitle: string;
  genre: string;
  gameMode: GameMode;
  durationHours: number;
  status: "searching" | "matched" | "cancelled" | "expired";
  matchedMatchId: string | null;
  joinedAt: string;
  waitingAhead?: number;
}

export interface FriendChallengeDTO {
  id: string;
  code: string;
  challengerUserId: string;
  challengerName: string;
  challengerAvatar: string | null;
  challengerTrackTitle: string;
  challengerGenre: string;
  targetUserId: string | null;
  durationHours: number;
  isBlind: boolean;
  message: string;
  status: "open" | "accepted" | "expired" | "cancelled";
  matchId: string | null;
  shareUrl: string;
  expiresAt: string;
}

export interface PosterDTO {
  id: string;
  kind: PosterKind;
  template: PosterTemplate;
  format: string;
  matchId: string | null;
  eventId: string | null;
  userId: string | null;
  side: string | null;
  svgUrl: string;
  pngUrl: string;
  shareUrl: string;
  createdAt: string;
}

export interface QuestDTO {
  id: string;
  scope: "daily" | "weekly" | "seasonal";
  code: string;
  title: string;
  description: string;
  actionType: string;
  targetCount: number;
  progress: number;
  rewardXp: number;
  rewardCoins: number;
  completed: boolean;
  claimed: boolean;
  periodKey?: string;
}

export interface CosmeticDTO {
  id: string;
  category: "frame" | "banner" | "vinyl" | "title" | "badge";
  code: string;
  title: string;
  description: string;
  rarity: "common" | "rare" | "epic" | "legendary";
  costCoins: number;
  previewMeta: Record<string, unknown>;
  owned: boolean;
  equipped: boolean;
}

export interface NotificationDTO {
  id: string;
  kind: string;
  title: string;
  body: string;
  actionUrl: string | null;
  posterId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface ActivityFeedDTO {
  id: string;
  kind: string;
  actorUserId: string | null;
  actorName: string | null;
  actorAvatar: string | null;
  targetUserId: string | null;
  targetName: string | null;
  matchId: string | null;
  eventId: string | null;
  title: string;
  subtitle: string;
  createdAt: string;
}

export interface DeepLinkTarget {
  route: string | null;
  refCode: string | null;
  targetKind: "match" | "challenge" | "user" | "event" | "king" | "arena";
  targetId: string | null;
}

export function parseStartParam(raw: string | null | undefined): DeepLinkTarget {
  if (!raw) return { route: null, refCode: null, targetKind: "arena", targetId: null };
  const s = raw.trim();
  const refMatch = s.match(/_r_([a-zA-Z0-9_-]{3,24})$/);
  const refCode = refMatch ? refMatch[1]! : null;
  const base = refMatch ? s.slice(0, refMatch.index) : s;

  if (base.startsWith("m_")) {
    const id = base.slice(2);
    return { route: `/match/${id}`, refCode, targetKind: "match", targetId: id };
  }
  if (base.startsWith("c_")) {
    const code = base.slice(2);
    return { route: `/challenge-invite/${code}`, refCode, targetKind: "challenge", targetId: code };
  }
  if (base.startsWith("u_")) {
    const id = base.slice(2);
    return { route: `/u/${id}`, refCode, targetKind: "user", targetId: id };
  }
  if (base.startsWith("t_")) {
    const id = base.slice(2);
    return { route: `/bracket/${id}`, refCode, targetKind: "event", targetId: id };
  }
  if (base.startsWith("k_")) {
    return { route: "/king", refCode, targetKind: "king", targetId: base.slice(2) };
  }
  if (base.startsWith("ref_")) {
    return { route: null, refCode: base.slice(4), targetKind: "arena", targetId: null };
  }
  return { route: null, refCode, targetKind: "arena", targetId: null };
}

export const JUDGE_PRESET_NAMES = ["kazumaiq", "Rxynor", "Narvent"] as const;

