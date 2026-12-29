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
  coins: number;
  rank: ReturnType<typeof computeRank>;
  collabOpen: boolean;
  genres: string[];
  rolesList: string[];
  bio: string;
  contactHandle?: string | null;
  notifySubmission: boolean;
  notifyMatchStart: boolean;
  notifyMatchResult: boolean;
  reducedMotion: boolean;
  isDevSession: boolean;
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
  artistName: string;
  trackTitle: string;
  genre: string;
  coverUrl: string;
  avatarUrl: string | null;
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

export interface MatchSnapshotDTO {
  matchId: string;
  eventId: string;
  eventTitle: string;
  eventMode: EventMode;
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
  /** Strictly null until status === 'revealed' (except for host/admin view) */
  revealA: RevealedArtistDTO | null;
  revealB: RevealedArtistDTO | null;
  /** Hidden from listeners until reveal unless publicLivePercentages === true */
  scores: ScoreBreakdownDTO | null;
  liveAudiencePct: { a: number; b: number; total: number } | null;
  userListen: { aSec: number; bSec: number; requiredA: number; requiredB: number; canVote: boolean };
  userVote: { side: "A" | "B"; votingRound: number } | null;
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

export const JUDGE_PRESET_NAMES = ["kazumaiq", "Rxynor", "Narvent"] as const;
