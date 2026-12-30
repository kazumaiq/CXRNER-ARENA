import { finishAccess, canRespond, type FinishCommand, type FinishRequest } from "./finish";
import { dispatchGameNotification } from "./notifications";
import { DurableObject } from "cloudflare:workers";
import type {
  GameMode,
  MatchReactionsDTO,
  MatchSnapshotDTO,
  MatchStatus,
  RevealedArtistDTO,
  ScoreBreakdownDTO,
  StageScene,
  TournamentStage,
  TrackPreviewDTO,
  UserRole,
  EventMode,
} from "../shared/types";
import { awardXpAndCoins } from "./auth";
import { newId } from "./crypto";
import {
  activateReferralIfEligible,
  finalizeMatchProgression,
  grantAchievement,
  recordQuestProgress,
} from "./progression";
import { notifyMatchResult, notifyMatchStart } from "./telegram-bot";
import { addSecondsIso, nowUtcIso } from "./time";

interface WsAttachment {
  userId: string | null;
  telegramId: string | null;
  role: UserRole | "stage";
  trustedJudgeKey: string | null;
  displayName: string;
  matchId: string | null;
  isRehearsal: boolean;
}

type RoomMeta = {
  event_id: string;
  is_rehearsal: number;
  active_match_id: string | null;
  state_version: number;
  scene: StageScene;
  stage_playing: number;
  stage_side: "A" | "B";
  stage_position_sec: number;
  stage_updated_at_ms: number;
  rehearsal_status: MatchStatus | null;
  rehearsal_voting_closes_at: string | null;
  rehearsal_voting_round: number;
  rehearsal_public_pct: number;
  rehearsal_winner_side: "A" | "B" | "TIE" | null;
  rehearsal_win_reason: string | null;
  rehearsal_sim_a: number;
  rehearsal_sim_b: number;
};

interface MatchDbRow {
  id: string;
  event_id: string;
  event_title: string;
  event_mode: EventMode;
  game_mode?: GameMode;
  is_blind?: number;
  is_auto?: number;
  is_sandbox?: number;
  duration_hours?: number;
  mmr_stake?: number;
  mmr_delta_a?: number | null;
  mmr_delta_b?: number | null;
  tie_rule?: string | null;
  track_a_id?: string | null;
  track_b_id?: string | null;
  user_a_id?: string | null;
  user_b_id?: string | null;
  poster_square_id?: string | null;
  poster_story_id?: string | null;
  stage: TournamentStage;
  round_number: number;
  round_label: string;
  pair_number: number;
  status: MatchStatus;
  scene: StageScene;
  voting_round: number;
  voting_closes_at: string | null;
  listen_threshold_sec: number;
  public_live_percentages: number;
  sub_a_id: string | null;
  track_a_num: number;
  sub_b_id: string | null;
  track_b_num: number;
  preview_a_token: string;
  preview_b_token: string;
  winner_side: "A" | "B" | "TIE" | null;
  winner_sub_id: string | null;
  win_reason: string | null;
  score_json: string | null;
  next_match_id: string | null;
  next_match_slot: "A" | "B" | null;
}

interface SubDbRow {
  id: string;
  user_id: string;
  artist_name: string;
  genre: string;
  cover_key: string | null;
  avatar_key: string | null;
  track1_title: string;
  track1_peaks_json: string;
  track1_duration_sec: number;
  track1_status: string;
  track2_title: string | null;
  track2_peaks_json: string;
  track2_duration_sec: number;
  track2_status: string;
}

interface TrackDbRow {
  id: string;
  user_id: string;
  artist_name: string;
  title: string;
  genre: string;
  cover_key: string | null;
  peaks_json: string;
  duration_sec: number;
  clean_status: string;
}

export interface RoomActor {
  userId: string;
  telegramId: string;
  role: UserRole;
  trustedJudgeKey: string | null;
  displayName: string;
}

export class LiveRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          event_id TEXT NOT NULL,
          is_rehearsal INTEGER NOT NULL DEFAULT 0,
          active_match_id TEXT,
          state_version INTEGER NOT NULL DEFAULT 1,
          scene TEXT NOT NULL DEFAULT 'waiting',
          stage_playing INTEGER NOT NULL DEFAULT 0,
          stage_side TEXT NOT NULL DEFAULT 'A',
          stage_position_sec REAL NOT NULL DEFAULT 0,
          stage_updated_at_ms INTEGER NOT NULL DEFAULT 0,
          rehearsal_status TEXT,
          rehearsal_voting_closes_at TEXT,
          rehearsal_voting_round INTEGER NOT NULL DEFAULT 1,
          rehearsal_public_pct INTEGER NOT NULL DEFAULT 0,
          rehearsal_winner_side TEXT,
          rehearsal_win_reason TEXT,
          rehearsal_sim_a INTEGER NOT NULL DEFAULT 0,
          rehearsal_sim_b INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS room_finish (
          match_id TEXT NOT NULL,
          voting_round INTEGER NOT NULL,
          sender TEXT NOT NULL,
          request_id TEXT NOT NULL,
          PRIMARY KEY (match_id,voting_round)
        );
        CREATE TABLE IF NOT EXISTS room_votes (
          match_id TEXT NOT NULL,
          voting_round INTEGER NOT NULL,
          telegram_id TEXT NOT NULL,
          voter_kind TEXT NOT NULL,
          judge_name TEXT,
          side TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (match_id, voting_round, telegram_id, voter_kind)
        );
        CREATE TABLE IF NOT EXISTS room_listen (
          match_id TEXT NOT NULL,
          telegram_id TEXT NOT NULL,
          a_ms REAL NOT NULL DEFAULT 0,
          b_ms REAL NOT NULL DEFAULT 0,
          last_ping_ms INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (match_id, telegram_id)
        );
        CREATE TABLE IF NOT EXISTS room_idempotency (
          key TEXT PRIMARY KEY,
          result_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    });
  }

  private ensureMeta(eventId: string, isRehearsal: boolean): RoomMeta {
    const existing = this.ctx.storage.sql
      .exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1")
      .toArray()[0];
    if (existing) {
      if (existing.event_id !== eventId || (existing.is_rehearsal === 1) !== isRehearsal) {
        this.ctx.storage.sql.exec(
          "UPDATE room_meta SET event_id = ?, is_rehearsal = ? WHERE id = 1",
          eventId,
          isRehearsal ? 1 : 0
        );
        return this.ctx.storage.sql.exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1").one();
      }
      return existing;
    }
    this.ctx.storage.sql.exec(
      `INSERT INTO room_meta (id, event_id, is_rehearsal, state_version, scene, stage_updated_at_ms)
       VALUES (1, ?, ?, 1, 'waiting', ?)`,
      eventId,
      isRehearsal ? 1 : 0,
      Date.now()
    );
    return this.ctx.storage.sql.exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1").one();
  }

  private bumpVersion(): number {
    this.ctx.storage.sql.exec("UPDATE room_meta SET state_version = state_version + 1 WHERE id = 1");
    return this.ctx.storage.sql
      .exec<{ state_version: number }>("SELECT state_version FROM room_meta WHERE id = 1")
      .one().state_version;
  }

  private getPresenceCount(): number {
    return this.ctx.getWebSockets().length;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const eventId = url.searchParams.get("eventId") || "default";
    const isRehearsal = url.searchParams.get("rehearsal") === "1";
    const role = (url.searchParams.get("role") || "listener") as UserRole | "stage";
    const userId = url.searchParams.get("userId");
    const telegramId = url.searchParams.get("telegramId");
    const trustedJudgeKey = url.searchParams.get("trustedJudgeKey");
    const displayName = url.searchParams.get("displayName") || "Гость";
    const matchId = url.searchParams.get("matchId");

    this.ensureMeta(eventId, isRehearsal);

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server, [role]);

    const attachment: WsAttachment = {
      userId: userId || null,
      telegramId: telegramId || null,
      role,
      trustedJudgeKey: trustedJudgeKey || null,
      displayName,
      matchId: matchId || null,
      isRehearsal,
    };
    server.serializeAttachment(attachment);

    // Send initial role-filtered snapshot immediately
    try {
      const snap = await this.buildSnapshot(eventId, matchId, isRehearsal, attachment);
      if (snap) {
        server.send(JSON.stringify({ type: "snapshot", data: snap }));
      }
      await this.broadcastPresence(eventId, isRehearsal);
    } catch (err) {
      console.error(JSON.stringify({ event: "ws_init_error", error: err instanceof Error ? err.message : String(err) }));
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    try {
      const data = JSON.parse(message) as { type?: string; matchId?: string };
      if (data.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", serverTimeMs: Date.now() }));
        return;
      }
      if (data.type === "sync") {
        const meta = this.ctx.storage.sql.exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1").toArray()[0];
        if (!meta) return;
        const att = (ws.deserializeAttachment() as WsAttachment | null) ?? null;
        if (data.matchId && att) {
          att.matchId = data.matchId;
          ws.serializeAttachment(att);
        }
        const snap = await this.buildSnapshot(
          meta.event_id,
          data.matchId ?? att?.matchId ?? meta.active_match_id,
          meta.is_rehearsal === 1,
          att
        );
        if (snap) {
          ws.send(JSON.stringify({ type: "snapshot", data: snap }));
        }
      }
    } catch {
      ws.send(JSON.stringify({ type: "error", error: "invalid_ws_message" }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
    const meta = this.ctx.storage.sql.exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1").toArray()[0];
    if (meta) {
      await this.broadcastPresence(meta.event_id, meta.is_rehearsal === 1);
    }
  }

  async webSocketError(): Promise<void> {
    // WebSocket cleanup handled by runtime
  }

  private async broadcastPresence(eventId: string, isRehearsal: boolean): Promise<void> {
    const count = this.getPresenceCount();
    const payload = JSON.stringify({ type: "presence", eventId, isRehearsal, presenceCount: count, serverTimeMs: Date.now() });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // Ignore stale socket
      }
    }
  }

  private async broadcastSnapshot(eventId: string, matchId: string | null, isRehearsal: boolean): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const att = (ws.deserializeAttachment() as WsAttachment | null) ?? null;
        const targetMatchId = matchId ?? att?.matchId ?? null;
        const snap = await this.buildSnapshot(eventId, targetMatchId, isRehearsal, att);
        if (snap) {
          ws.send(JSON.stringify({ type: "snapshot", data: snap }));
        }
      } catch {
        // Ignore failed socket send
      }
    }
  }

  private async loadMatchRow(eventId: string, matchId: string | null): Promise<MatchDbRow | null> {
    if (matchId) {
      const row = await this.env.DB.prepare(
        `SELECT m.*, e.title AS event_title, e.mode AS event_mode
         FROM matches m
         JOIN events e ON e.id = m.event_id
         WHERE m.id = ? AND m.event_id = ?`
      )
        .bind(matchId, eventId)
        .first<MatchDbRow>();
      if (row) return row;
    }
    const ev = await this.env.DB.prepare("SELECT active_match_id FROM events WHERE id = ?")
      .bind(eventId)
      .first<{ active_match_id: string | null }>();
    if (ev?.active_match_id) {
      const active = await this.env.DB.prepare(
        `SELECT m.*, e.title AS event_title, e.mode AS event_mode
         FROM matches m
         JOIN events e ON e.id = m.event_id
         WHERE m.id = ?`
      )
        .bind(ev.active_match_id)
        .first<MatchDbRow>();
      if (active) return active;
    }
    return this.env.DB.prepare(
      `SELECT m.*, e.title AS event_title, e.mode AS event_mode
       FROM matches m
       JOIN events e ON e.id = m.event_id
       WHERE m.event_id = ?
       ORDER BY CASE m.status WHEN 'voting' THEN 0 WHEN 'listening' THEN 1 WHEN 'closed' THEN 2 WHEN 'tie' THEN 3 WHEN 'scheduled' THEN 4 ELSE 5 END, m.round_number, m.pair_number
       LIMIT 1`
    )
      .bind(eventId)
      .first<MatchDbRow>();
  }

  private computeScoresFromDO(
    matchId: string,
    votingRound: number,
    isRehearsal: boolean,
    simA = 0,
    simB = 0
  ): ScoreBreakdownDTO {
    const votes = this.ctx.storage.sql
      .exec<{ voter_kind: string; judge_name: string | null; side: "A" | "B" }>(
        "SELECT voter_kind, judge_name, side FROM room_votes WHERE match_id = ? AND voting_round = ?",
        matchId,
        votingRound
      )
      .toArray();

    let audienceA = isRehearsal ? simA : 0;
    let audienceB = isRehearsal ? simB : 0;
    let judgePointsA = 0;
    let judgePointsB = 0;
    const judgesVoted: Array<{ judgeName: string; side: "A" | "B" }> = [];

    for (const v of votes) {
      if (v.voter_kind === "audience") {
        if (v.side === "A") audienceA++;
        else audienceB++;
      } else if (v.voter_kind === "judge") {
        if (v.side === "A") judgePointsA++;
        else judgePointsB++;
        judgesVoted.push({ judgeName: v.judge_name || "Судья", side: v.side });
      }
    }

    const totalAudience = audienceA + audienceB;
    const audiencePctA = totalAudience > 0 ? Math.round((audienceA / totalAudience) * 100) : 0;
    const audiencePctB = totalAudience > 0 ? 100 - audiencePctA : 0;

    // Audience majority = 2 pts; tie or 0 audience votes = unallocated (0 pts to both)
    let audiencePointsA = 0;
    let audiencePointsB = 0;
    if (audienceA > audienceB) audiencePointsA = 2;
    else if (audienceB > audienceA) audiencePointsB = 2;

    return {
      audienceA,
      audienceB,
      audiencePctA,
      audiencePctB,
      audiencePointsA,
      audiencePointsB,
      judgePointsA,
      judgePointsB,
      totalA: judgePointsA + audiencePointsA,
      totalB: judgePointsB + audiencePointsB,
      judgesVoted,
      judgesTotal: 3,
      maxPoints: 5,
    };
  }

  private async syncVotesFromD1IfNeeded(matchId: string, votingRound: number): Promise<void> {
    const count = this.ctx.storage.sql
      .exec<{ c: number }>(
        "SELECT COUNT(*) AS c FROM room_votes WHERE match_id = ? AND voting_round = ?",
        matchId,
        votingRound
      )
      .one().c;
    if (count > 0) return;

    const rows = await this.env.DB.prepare(
      `SELECT telegram_id, voter_kind, judge_name, side, created_at
       FROM match_votes WHERE match_id = ? AND voting_round = ?`
    )
      .bind(matchId, votingRound)
      .all<{ telegram_id: string; voter_kind: string; judge_name: string | null; side: string; created_at: string }>();

    for (const r of rows.results) {
      this.ctx.storage.sql.exec(
        `INSERT OR IGNORE INTO room_votes (match_id, voting_round, telegram_id, voter_kind, judge_name, side, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        matchId,
        votingRound,
        r.telegram_id,
        r.voter_kind,
        r.judge_name,
        r.side,
        r.created_at
      );
    }
  }

  private async loadReactions(matchId: string, userId: string | null): Promise<MatchReactionsDTO> {
    const out: MatchReactionsDTO = { A: {}, B: {}, myReactions: [] };
    try {
      const rows = await this.env.DB.prepare(
        `SELECT side, reaction, COUNT(*) AS cnt FROM match_reactions WHERE match_id = ? GROUP BY side, reaction`
      )
        .bind(matchId)
        .all<{ side: "A" | "B"; reaction: string; cnt: number }>();
      for (const r of rows.results) {
        out[r.side][r.reaction] = r.cnt;
      }
      if (userId) {
        const mine = await this.env.DB.prepare(
          `SELECT side, reaction FROM match_reactions WHERE match_id = ? AND user_id = ?`
        )
          .bind(matchId, userId)
          .all<{ side: "A" | "B"; reaction: string }>();
        out.myReactions = mine.results.map((r) => `${r.side}:${r.reaction}`);
      }
    } catch {
      // Non-fatal if reactions table empty
    }
    return out;
  }

  async broadcastReaction(matchId: string, reactions: { A: Record<string, number>; B: Record<string, number> }): Promise<void> {
    const payload = JSON.stringify({ type: "reactions", matchId, reactions, serverTimeMs: Date.now() });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        // ignore stale socket
      }
    }
  }

  async scheduleMatchDeadline(matchId: string, eventId: string, votingClosesAt: string): Promise<void> {
    this.ensureMeta(eventId, false);
    this.ctx.storage.sql.exec("UPDATE room_meta SET active_match_id = ?, scene = 'voting' WHERE id = 1", matchId);
    const ms = Date.parse(votingClosesAt);
    if (Number.isFinite(ms) && ms > Date.now() - 5000) {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, ms));
    }
  }

  async scheduleMatchmakingSweep(delayMs: number): Promise<{ scheduledAt: number }> {
    await this.ctx.storage.put("mm_sweep_enabled", 1);
    const target = Date.now() + Math.max(1000, Math.min(300_000, Math.round(delayMs)));
    const existing = await this.ctx.storage.getAlarm();
    // Keep the earlier alarm so we never delay an imminent 15/30/60s boundary
    if (existing === null || target < existing) {
      await this.ctx.storage.setAlarm(target);
      return { scheduledAt: target };
    }
    return { scheduledAt: existing };
  }

  private buildTrackPreview(
    matchId: string,
    side: "A" | "B",
    token: string,
    sub: SubDbRow | null,
    trackNum: number,
    trk: TrackDbRow | null = null
  ): TrackPreviewDTO | null {
    if (!sub && !trk) return null;
    const rawPeaks = trk ? trk.peaks_json : trackNum === 2 ? sub!.track2_peaks_json : sub!.track1_peaks_json;
    const duration = trk ? trk.duration_sec : trackNum === 2 ? sub!.track2_duration_sec : sub!.track1_duration_sec;
    let peaks: number[] = [];
    try {
      peaks = JSON.parse(rawPeaks) as number[];
    } catch {
      peaks = [];
    }
    return {
      side,
      previewUrl: `/media/preview/${matchId}/${side}?v=${encodeURIComponent(token)}`,
      durationSec: duration || 12,
      peaks: peaks.length > 0 ? peaks : Array.from({ length: 48 }, (_, i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 0.4))),
      bpmHint: null,
    };
  }

  private async buildRevealDTO(
    sub: SubDbRow | null,
    trackNum: number,
    trk: TrackDbRow | null = null
  ): Promise<RevealedArtistDTO | null> {
    if (!sub && !trk) return null;
    const uid = trk?.user_id || sub?.user_id || null;
    let userMeta: { avatar_url: string | null; equipped_frame: string | null } | null = null;
    if (uid) {
      userMeta = await this.env.DB.prepare("SELECT avatar_url, equipped_frame FROM users WHERE id = ?")
        .bind(uid)
        .first<{ avatar_url: string | null; equipped_frame: string | null }>();
    }
    if (trk) {
      const coverPath = trk.cover_key ? `/media/cover/${trk.cover_key.replace(/^covers\//, "")}` : "";
      return {
        submissionId: trk.id,
        userId: trk.user_id,
        artistName: trk.artist_name,
        trackTitle: trk.title,
        genre: trk.genre,
        coverUrl: coverPath,
        avatarUrl: userMeta?.avatar_url || null,
        equippedFrame: userMeta?.equipped_frame || "default",
      };
    }
    const coverPath = sub!.cover_key ? `/media/cover/${sub!.cover_key.replace(/^covers\//, "")}` : "";
    const avatarPath = sub!.avatar_key ? `/media/cover/${sub!.avatar_key}` : userMeta?.avatar_url || null;
    return {
      submissionId: sub!.id,
      userId: sub!.user_id,
      artistName: sub!.artist_name,
      trackTitle: trackNum === 2 ? sub!.track2_title || sub!.track1_title : sub!.track1_title,
      genre: sub!.genre,
      coverUrl: coverPath,
      avatarUrl: avatarPath,
      equippedFrame: userMeta?.equipped_frame || "default",
    };
  }

  async getSnapshot(
    eventId: string,
    matchId: string | null,
    isRehearsal: boolean,
    actor: RoomActor | null
  ): Promise<MatchSnapshotDTO | null> {
    const att: WsAttachment | null = actor
      ? {
          userId: actor.userId,
          telegramId: actor.telegramId,
          role: actor.role,
          trustedJudgeKey: actor.trustedJudgeKey,
          displayName: actor.displayName,
          matchId,
          isRehearsal,
        }
      : null;
    return this.buildSnapshot(eventId, matchId, isRehearsal, att);
  }

  private async buildSnapshot(
    eventId: string,
    requestedMatchId: string | null,
    isRehearsal: boolean,
    att: WsAttachment | null
  ): Promise<MatchSnapshotDTO | null> {
    const meta = this.ensureMeta(eventId, isRehearsal);
    const targetMatchId = requestedMatchId ?? meta.active_match_id;
    const match = await this.loadMatchRow(eventId, targetMatchId);
    if (!match) return null;

    const effectiveStatus: MatchStatus = isRehearsal
      ? (meta.rehearsal_status ?? "listening")
      : match.status;
    const effectiveRound = isRehearsal ? meta.rehearsal_voting_round : match.voting_round;
    const effectiveClosesAt = isRehearsal ? meta.rehearsal_voting_closes_at : match.voting_closes_at;
    const effectivePublicPct = isRehearsal ? meta.rehearsal_public_pct === 1 : match.public_live_percentages === 1;
    const effectiveWinner = isRehearsal ? meta.rehearsal_winner_side : match.winner_side;
    const effectiveWinReason = isRehearsal ? meta.rehearsal_win_reason : match.win_reason;
    const effectiveScene: StageScene = isRehearsal ? meta.scene : (meta.active_match_id === match.id ? meta.scene : match.scene);

    if (!isRehearsal) {
      await this.syncVotesFromD1IfNeeded(match.id, effectiveRound);
    }

    const [subA, subB, trkA, trkB, roundCountRow, goldenRow, reactions] = await Promise.all([
      match.sub_a_id
        ? this.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(match.sub_a_id).first<SubDbRow>()
        : Promise.resolve(null),
      match.sub_b_id
        ? this.env.DB.prepare("SELECT * FROM submissions WHERE id = ?").bind(match.sub_b_id).first<SubDbRow>()
        : Promise.resolve(null),
      match.track_a_id
        ? this.env.DB.prepare("SELECT * FROM artist_tracks WHERE id = ?").bind(match.track_a_id).first<TrackDbRow>()
        : Promise.resolve(null),
      match.track_b_id
        ? this.env.DB.prepare("SELECT * FROM artist_tracks WHERE id = ?").bind(match.track_b_id).first<TrackDbRow>()
        : Promise.resolve(null),
      this.env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE event_id = ? AND round_number = ?")
        .bind(eventId, match.round_number)
        .first<{ c: number }>(),
      this.env.DB.prepare("SELECT saved_sub_id, judge_name FROM golden_saves WHERE match_id = ? LIMIT 1")
        .bind(match.id)
        .first<{ saved_sub_id: string; judge_name: string }>(),
      this.loadReactions(match.id, att?.userId ?? null),
    ]);

    const isPrivileged = att?.role === "host" || att?.role === "admin";
    const isRevealed = effectiveStatus === "revealed";
    const isBlind = match.is_auto === 1 ? match.is_blind === 1 : true;
    const canRevealIdentity = !isBlind || isRevealed || isPrivileged;

    const sideA = this.buildTrackPreview(match.id, "A", match.preview_a_token, subA, match.track_a_num, trkA);
    const sideB = this.buildTrackPreview(match.id, "B", match.preview_b_token, subB, match.track_b_num, trkB);

    // STRICT ANONYMITY: Never expose artist names, covers, userIds, submissionIds or profile links before reveal on blind matches.
    const revealA = canRevealIdentity ? await this.buildRevealDTO(subA, match.track_a_num, trkA) : null;
    const revealB = canRevealIdentity ? await this.buildRevealDTO(subB, match.track_b_num, trkB) : null;

    let scores: ScoreBreakdownDTO | null = null;
    const liveScores = this.computeScoresFromDO(
      match.id,
      effectiveRound,
      isRehearsal,
      meta.rehearsal_sim_a,
      meta.rehearsal_sim_b
    );

    if (isRevealed || isPrivileged) {
      if (isRevealed && !isRehearsal && match.score_json) {
        try {
          scores = JSON.parse(match.score_json) as ScoreBreakdownDTO;
        } catch {
          scores = liveScores;
        }
      } else {
        scores = liveScores;
      }
    }

    const totalAudience = liveScores.audienceA + liveScores.audienceB;
    const liveAudiencePct =
      effectivePublicPct || isRevealed || isPrivileged
        ? { a: liveScores.audiencePctA, b: liveScores.audiencePctB, total: totalAudience }
        : null;

    const reqA = Math.min(match.listen_threshold_sec, Math.max(2, Math.floor((sideA?.durationSec ?? 12) - 0.5)));
    const reqB = Math.min(match.listen_threshold_sec, Math.max(2, Math.floor((sideB?.durationSec ?? 12) - 0.5)));

    let aSec = 0;
    let bSec = 0;
    let userVote: { side: "A" | "B"; votingRound: number } | null = null;

    if (att?.telegramId) {
      const listenRow = this.ctx.storage.sql
        .exec<{ a_ms: number; b_ms: number }>(
          "SELECT a_ms, b_ms FROM room_listen WHERE match_id = ? AND telegram_id = ?",
          match.id,
          att.telegramId
        )
        .toArray()[0];
      if (listenRow) {
        aSec = Number((listenRow.a_ms / 1000).toFixed(1));
        bSec = Number((listenRow.b_ms / 1000).toFixed(1));
      }
      const voteRow = this.ctx.storage.sql
        .exec<{ side: "A" | "B"; voting_round: number }>(
          `SELECT side, voting_round FROM room_votes
           WHERE match_id = ? AND voting_round = ? AND telegram_id = ?
           LIMIT 1`,
          match.id,
          effectiveRound,
          att.telegramId
        )
        .toArray()[0];
      if (voteRow) {
        userVote = { side: voteRow.side, votingRound: voteRow.voting_round };
      }
    }

    const goldenSaved =
      isRevealed && goldenRow
        ? {
            side: goldenRow.saved_sub_id === match.sub_a_id ? ("A" as const) : ("B" as const),
            judgeName: goldenRow.judge_name,
          }
        : null;

    const userAIdRaw = match.user_a_id || trkA?.user_id || subA?.user_id || null;
    const userBIdRaw = match.user_b_id || trkB?.user_id || subB?.user_id || null;

    return {
      matchId: match.id,
      eventId: match.event_id,
      eventTitle: match.event_title,
      eventMode: match.event_mode,
      gameMode: (match.game_mode || (match.event_mode === "king_of_arena" ? "king_of_arena" : match.event_mode === "blind_listening" ? "blind_listening" : "tournament")) as GameMode,
      isBlind,
      isAuto: match.is_auto === 1,
      isSandbox: match.is_sandbox === 1,
      durationHours: Number(match.duration_hours ?? 24),
      mmrStake: Number(match.mmr_stake ?? 0),
      mmrDeltaA: isRevealed || isPrivileged ? (match.mmr_delta_a ?? null) : null,
      mmrDeltaB: isRevealed || isPrivileged ? (match.mmr_delta_b ?? null) : null,
      userAId: canRevealIdentity ? userAIdRaw : null,
      userBId: canRevealIdentity ? userBIdRaw : null,
      stage: match.stage,
      roundNumber: match.round_number,
      roundLabel: match.round_label,
      pairNumber: match.pair_number,
      totalPairsInRound: roundCountRow?.c ?? 1,
      status: effectiveStatus,
      scene: effectiveScene,
      votingRound: effectiveRound,
      votingClosesAt: effectiveClosesAt,
      listenThresholdSec: match.listen_threshold_sec,
      publicLivePercentages: effectivePublicPct,
      isRehearsal,
      winnerSide: isRevealed || isPrivileged ? effectiveWinner : null,
      winReason: isRevealed || isPrivileged ? effectiveWinReason : null,
      nextMatchId: match.next_match_id,
      nextMatchSlot: match.next_match_slot,
      sideA,
      sideB,
      revealA,
      revealB,
      scores,
      liveAudiencePct,
      userListen: {
        aSec,
        bSec,
        requiredA: reqA,
        requiredB: reqB,
        canVote: aSec >= reqA && bSec >= reqB,
      },
      userVote,
      reactions,
      posterSquareId: match.poster_square_id ?? null,
      posterStoryId: match.poster_story_id ?? null,
      stageAudio: {
        playing: meta.stage_playing === 1,
        side: meta.stage_side,
        positionSec: meta.stage_position_sec,
        updatedAtMs: meta.stage_updated_at_ms,
      },
      goldenSaved,
      stateVersion: meta.state_version,
      serverTimeMs: Date.now(),
      presenceCount: this.getPresenceCount(),
      finish: isRehearsal ? null : this.finishInfo(match, att),
      hasFullControl: isPrivileged,
    };
  }

  private async getSideDurations(match: MatchDbRow): Promise<{ durA: number; durB: number }> {
    let durA = 12;
    let durB = 12;
    if (match.track_a_id) {
      const t = await this.env.DB.prepare("SELECT duration_sec FROM artist_tracks WHERE id = ?").bind(match.track_a_id).first<{ duration_sec: number }>();
      if (t?.duration_sec) durA = t.duration_sec;
    } else if (match.sub_a_id) {
      const s = await this.env.DB.prepare("SELECT track1_duration_sec, track2_duration_sec FROM submissions WHERE id = ?")
        .bind(match.sub_a_id)
        .first<{ track1_duration_sec: number; track2_duration_sec: number }>();
      const d = match.track_a_num === 2 ? s?.track2_duration_sec : s?.track1_duration_sec;
      if (d) durA = d;
    }
    if (match.track_b_id) {
      const t = await this.env.DB.prepare("SELECT duration_sec FROM artist_tracks WHERE id = ?").bind(match.track_b_id).first<{ duration_sec: number }>();
      if (t?.duration_sec) durB = t.duration_sec;
    } else if (match.sub_b_id) {
      const s = await this.env.DB.prepare("SELECT track1_duration_sec, track2_duration_sec FROM submissions WHERE id = ?")
        .bind(match.sub_b_id)
        .first<{ track1_duration_sec: number; track2_duration_sec: number }>();
      const d = match.track_b_num === 2 ? s?.track2_duration_sec : s?.track1_duration_sec;
      if (d) durB = d;
    }
    return { durA, durB };
  }

  /**
   * Server-verified listening progress ping.
   * Caps credited ms to real server wall-clock elapsed time since the previous ping
   * so seeking, pausing, or client-side clock spoofing cannot satisfy the threshold instantly.
   */
  async recordListenPing(
    eventId: string,
    matchId: string,
    isRehearsal: boolean,
    actor: RoomActor,
    side: "A" | "B",
    clientElapsedMs: number
  ): Promise<{ aSec: number; bSec: number; requiredA: number; requiredB: number; canVote: boolean }> {
    this.ensureMeta(eventId, isRehearsal);
    const now = Date.now();
    const row = this.ctx.storage.sql
      .exec<{ a_ms: number; b_ms: number; last_ping_ms: number }>(
        "SELECT a_ms, b_ms, last_ping_ms FROM room_listen WHERE match_id = ? AND telegram_id = ?",
        matchId,
        actor.telegramId
      )
      .toArray()[0];

    const wallDelta = row ? Math.max(0, Math.min(2500, now - row.last_ping_ms)) : 1200;
    const boundedClient = Math.max(0, Math.min(2500, clientElapsedMs));
    // Credit the smaller of reported play delta and real elapsed wall-clock delta
    const creditMs = Math.min(boundedClient, Math.max(1000, wallDelta + 250));

    const prevA = row?.a_ms ?? 0;
    const prevB = row?.b_ms ?? 0;
    const nextA = side === "A" ? prevA + creditMs : prevA;
    const nextB = side === "B" ? prevB + creditMs : prevB;

    this.ctx.storage.sql.exec(
      `INSERT INTO room_listen (match_id, telegram_id, a_ms, b_ms, last_ping_ms)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(match_id, telegram_id) DO UPDATE SET a_ms = excluded.a_ms, b_ms = excluded.b_ms, last_ping_ms = excluded.last_ping_ms`,
      matchId,
      actor.telegramId,
      nextA,
      nextB,
      now
    );

    const match = await this.loadMatchRow(eventId, matchId);
    const threshold = match?.listen_threshold_sec ?? 8;
    const { durA, durB } = match ? await this.getSideDurations(match) : { durA: 12, durB: 12 };
    const requiredA = Math.min(threshold, Math.max(2, Math.floor((durA || 12) - 0.5)));
    const requiredB = Math.min(threshold, Math.max(2, Math.floor((durB || 12) - 0.5)));

    const aSec = Number((nextA / 1000).toFixed(1));
    const bSec = Number((nextB / 1000).toFixed(1));
    return {
      aSec,
      bSec,
      requiredA,
      requiredB,
      canVote: aSec >= requiredA && bSec >= requiredB,
    };
  }

  async castVote(
    eventId: string,
    matchId: string,
    isRehearsal: boolean,
    actor: RoomActor,
    side: "A" | "B",
    voterKind: "audience" | "judge",
    ipHash?: string | null
  ): Promise<{ ok: true; snapshot: MatchSnapshotDTO | null } | { ok: false; status: number; error: string; message: string }> {
    const meta = this.ensureMeta(eventId, isRehearsal);
    const match = await this.loadMatchRow(eventId, matchId);
    if (!match) {
      return { ok: false, status: 404, error: "match_not_found", message: "Пара не найдена" };
    }

    const effectiveStatus = isRehearsal ? (meta.rehearsal_status ?? "listening") : match.status;
    const effectiveRound = isRehearsal ? meta.rehearsal_voting_round : match.voting_round;
    const effectiveClosesAt = isRehearsal ? meta.rehearsal_voting_closes_at : match.voting_closes_at;

    if (effectiveStatus !== "voting") {
      return { ok: false, status: 409, error: "voting_closed", message: "Голосование закрыто" };
    }
    if (effectiveClosesAt && Date.parse(effectiveClosesAt) <= Date.now()) {
      return { ok: false, status: 409, error: "voting_deadline_passed", message: "Время голосования вышло" };
    }

    // Prohibition of self-voting on real matches
    if (!isRehearsal && match.is_sandbox !== 1) {
      let isParticipant = match.user_a_id === actor.userId || match.user_b_id === actor.userId;
      if (!isParticipant && (match.sub_a_id || match.sub_b_id)) {
        const ownSub = await this.env.DB.prepare(
          "SELECT id FROM submissions WHERE (id = ? OR id = ?) AND user_id = ? LIMIT 1"
        )
          .bind(match.sub_a_id || "", match.sub_b_id || "", actor.userId)
          .first<{ id: string }>();
        if (ownSub) isParticipant = true;
      }
      if (isParticipant) {
        return { ok: false, status: 403, error: "self_vote_forbidden", message: "Нельзя голосовать в собственном баттле" };
      }
    }

    if (voterKind === "judge") {
      const trusted = (actor.role === "judge" && Boolean(actor.trustedJudgeKey)) || actor.role === "admin";
      if (!trusted) {
        return { ok: false, status: 403, error: "forbidden_judge", message: "Недостаточно прав судьи" };
      }
    } else {
      // Verify server-tracked listening requirement for audience
      const listenRow = this.ctx.storage.sql
        .exec<{ a_ms: number; b_ms: number }>(
          "SELECT a_ms, b_ms FROM room_listen WHERE match_id = ? AND telegram_id = ?",
          match.id,
          actor.telegramId
        )
        .toArray()[0];

      const { durA, durB } = await this.getSideDurations(match);
      const reqA = Math.min(match.listen_threshold_sec, Math.max(2, Math.floor((durA || 12) - 0.5)));
      const reqB = Math.min(match.listen_threshold_sec, Math.max(2, Math.floor((durB || 12) - 0.5)));
      const aSec = (listenRow?.a_ms ?? 0) / 1000;
      const bSec = (listenRow?.b_ms ?? 0) / 1000;
      if (aSec < reqA || bSec < reqB) {
        const missingA = Math.max(0, Math.ceil(reqA - aSec));
        const missingB = Math.max(0, Math.ceil(reqB - bSec));
        const msg =
          missingA > 0
            ? `Ещё ${missingA} с стороны A`
            : `Ещё ${missingB} с стороны B`;
        return { ok: false, status: 400, error: "listen_threshold_not_met", message: msg };
      }
    }

    const now = nowUtcIso();
    // Anti-cheat: IP burst check
    if (!isRehearsal && ipHash) {
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const burstRow = await this.env.DB.prepare(
        `SELECT COUNT(*) AS c FROM vote_audit_flags WHERE match_id = ? AND ip_hash = ? AND created_at >= ?`
      )
        .bind(match.id, ipHash, minuteAgo)
        .first<{ c: number }>();
      if ((burstRow?.c ?? 0) >= 15) {
        return { ok: false, status: 429, error: "suspicious_burst", message: "Слишком много голосов с одного адреса" };
      }
      const recentVotes = this.ctx.storage.sql
        .exec<{ c: number }>(
          "SELECT COUNT(*) AS c FROM room_votes WHERE match_id = ? AND created_at >= ?",
          match.id,
          minuteAgo
        )
        .one().c;
      if (recentVotes >= 10) {
        await this.env.DB.prepare(
          `INSERT INTO vote_audit_flags (id, match_id, voter_telegram_id, voter_user_id, ip_hash, severity, reason_code, details, created_at)
           VALUES (?, ?, ?, ?, ?, 'medium', 'rapid_vote_burst', ?, ?)`
        )
          .bind(newId("flg"), match.id, actor.telegramId, actor.userId, ipHash, `${recentVotes} голосов за минуту`, now)
          .run();
      }
    }

    // A finish could have arrived while awaiting anti-abuse checks.
    if (!isRehearsal && match.is_auto && (this.closing.has(match.id) || this.published(match) ||
        (effectiveClosesAt && Date.parse(effectiveClosesAt) <= Date.now()))) {
      return { ok:false, status:409, error:"voting_closed", message:"Голосование закрыто" };
    }

    // Atomic deduplication via SQLite PRIMARY KEY inside serialized DO
    const existingVote = this.ctx.storage.sql
      .exec<{ side: string }>(
        `SELECT side FROM room_votes
         WHERE match_id = ? AND voting_round = ? AND telegram_id = ? AND voter_kind = ?`,
        match.id,
        effectiveRound,
        actor.telegramId,
        voterKind
      )
      .toArray()[0];

    if (existingVote) {
      return { ok: false, status: 409, error: "already_voted", message: "Голос уже принят" };
    }

    const judgeName = voterKind === "judge" ? actor.displayName : null;
    this.ctx.storage.sql.exec(
      `INSERT INTO room_votes (match_id, voting_round, telegram_id, voter_kind, judge_name, side, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      match.id,
      effectiveRound,
      actor.telegramId,
      voterKind,
      judgeName,
      side,
      now
    );

    if (!isRehearsal) {
      await this.env.DB.prepare(
        `INSERT INTO match_votes (id, match_id, voting_round, telegram_id, voter_kind, judge_name, side, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(newId("vote"), match.id, effectiveRound, actor.telegramId, voterKind, judgeName, side, now)
        .run();

      if (match.is_sandbox !== 1) {
        // Award participation XP/Coins idempotently
        await awardXpAndCoins(
          this.env,
          actor.userId,
          voterKind === "judge" ? 30 : 15,
          voterKind === "judge" ? 20 : 10,
          voterKind === "judge" ? "Оценка жюри" : "Голос в дуэли CXRNER ARENA",
          `vote:${match.id}:r${effectiveRound}:${actor.userId}:${voterKind}`
        );
        this.ctx.waitUntil(
          Promise.all([
            recordQuestProgress(this.env, actor.userId, "vote", 1),
            grantAchievement(this.env, actor.userId, "ach_first_vote"),
            activateReferralIfEligible(this.env, actor.userId, ipHash),
          ])
        );
      }
    }

    this.bumpVersion();
    await this.broadcastSnapshot(eventId, match.id, isRehearsal);
    const snap = await this.buildSnapshot(eventId, match.id, isRehearsal, {
      userId: actor.userId,
      telegramId: actor.telegramId,
      role: actor.role,
      trustedJudgeKey: actor.trustedJudgeKey,
      displayName: actor.displayName,
      matchId: match.id,
      isRehearsal,
    });
    return { ok: true, snapshot: snap };
  }

  async hostAction(
    eventId: string,
    isRehearsal: boolean,
    actor: RoomActor,
    payload: {
      action:
        | "select_match"
        | "set_scene"
        | "start_voting"
        | "close_voting"
        | "revote"
        | "publish"
        | "toggle_public_pct"
        | "stage_audio"
        | "override_winner"
        | "simulate_votes"
        | "reset_rehearsal";
      matchId?: string;
      scene?: StageScene;
      durationSec?: number;
      publicLivePercentages?: boolean;
      playing?: boolean;
      side?: "A" | "B";
      positionSec?: number;
      winnerSide?: "A" | "B";
      reason?: string;
      confirmed?: boolean;
      simAddA?: number;
      simAddB?: number;
    }
  ): Promise<{ ok: true; snapshot: MatchSnapshotDTO | null } | { ok: false; status: number; error: string; message: string }> {
    const meta = this.ensureMeta(eventId, isRehearsal);
    const targetMatchId = payload.matchId ?? meta.active_match_id;
    const match = await this.loadMatchRow(eventId, targetMatchId);

    if (payload.action === "reset_rehearsal") {
      if (!isRehearsal) {
        return { ok: false, status: 400, error: "not_rehearsal", message: "Сброс доступен только в репетиции" };
      }
      this.ctx.storage.sql.exec("DELETE FROM room_votes");
      this.ctx.storage.sql.exec("DELETE FROM room_listen");
      this.ctx.storage.sql.exec("DELETE FROM room_idempotency");
      this.ctx.storage.sql.exec(
        `UPDATE room_meta
         SET scene = 'waiting', stage_playing = 0, stage_position_sec = 0,
             rehearsal_status = 'listening', rehearsal_voting_closes_at = NULL,
             rehearsal_voting_round = 1, rehearsal_public_pct = 0,
             rehearsal_winner_side = NULL, rehearsal_win_reason = NULL,
             rehearsal_sim_a = 0, rehearsal_sim_b = 0,
             state_version = state_version + 1
         WHERE id = 1`
      );
      await this.broadcastSnapshot(eventId, targetMatchId, true);
      const snap = await this.getSnapshot(eventId, targetMatchId, true, actor);
      return { ok: true, snapshot: snap };
    }

    if (!match) {
      return { ok: false, status: 404, error: "match_not_found", message: "Пара не найдена" };
    }

    const now = nowUtcIso();

    switch (payload.action) {
      case "select_match": {
        this.ctx.storage.sql.exec(
          "UPDATE room_meta SET active_match_id = ?, scene = 'duel', stage_playing = 0, stage_position_sec = 0 WHERE id = 1",
          match.id
        );
        if (isRehearsal) {
          this.ctx.storage.sql.exec(
            "UPDATE room_meta SET rehearsal_status = 'listening', rehearsal_winner_side = NULL, rehearsal_win_reason = NULL WHERE id = 1"
          );
        } else {
          await this.env.DB.prepare("UPDATE events SET active_match_id = ?, status = 'live', updated_at = ? WHERE id = ?")
            .bind(match.id, now, eventId)
            .run();
          if (match.status === "scheduled") {
            await this.env.DB.prepare("UPDATE matches SET status = 'listening', scene = 'duel', updated_at = ? WHERE id = ?")
              .bind(now, match.id)
              .run();
          }
        }
        break;
      }

      case "set_scene": {
        const scene = payload.scene ?? "duel";
        this.ctx.storage.sql.exec("UPDATE room_meta SET scene = ?, active_match_id = ? WHERE id = 1", scene, match.id);
        if (!isRehearsal) {
          await this.env.DB.prepare("UPDATE matches SET scene = ?, updated_at = ? WHERE id = ?")
            .bind(scene, now, match.id)
            .run();
        }
        break;
      }

      case "start_voting": {
        const duration = Math.max(15, Math.min(3600, payload.durationSec ?? 180));
        const closesAt = addSecondsIso(duration);
        this.ctx.storage.sql.exec(
          "UPDATE room_meta SET active_match_id = ?, scene = 'voting' WHERE id = 1",
          match.id
        );
        if (isRehearsal) {
          this.ctx.storage.sql.exec(
            "UPDATE room_meta SET rehearsal_status = 'voting', rehearsal_voting_closes_at = ?, rehearsal_winner_side = NULL WHERE id = 1",
            closesAt
          );
        } else {
          await this.env.DB.prepare(
            "UPDATE matches SET status = 'voting', scene = 'voting', voting_closes_at = ?, updated_at = ? WHERE id = ?"
          )
            .bind(closesAt, now, match.id)
            .run();
          await this.env.DB.prepare("UPDATE events SET active_match_id = ?, status = 'live', updated_at = ? WHERE id = ?")
            .bind(match.id, now, eventId)
            .run();
          await this.logAudit(eventId, match.id, actor, "start_voting", null, { durationSec: duration, closesAt });
          this.ctx.waitUntil(notifyMatchStart(this.env, match.id, match.sub_a_id, match.sub_b_id, closesAt));
        }
        // Durable Object alarm automatically closes voting at deadline
        await this.ctx.storage.setAlarm(Date.parse(closesAt));
        break;
      }

      case "close_voting": {
        if (isRehearsal) {
          this.ctx.storage.sql.exec(
            "UPDATE room_meta SET rehearsal_status = 'closed', rehearsal_voting_closes_at = NULL WHERE id = 1"
          );
        } else {
          await this.env.DB.prepare(
            "UPDATE matches SET status = 'closed', voting_closes_at = NULL, updated_at = ? WHERE id = ?"
          )
            .bind(now, match.id)
            .run();
          await this.logAudit(eventId, match.id, actor, "close_voting", null, {});
        }
        await this.ctx.storage.deleteAlarm();
        break;
      }

      case "revote": {
        const nextRound = (isRehearsal ? meta.rehearsal_voting_round : match.voting_round) + 1;
        const duration = Math.max(15, Math.min(1800, payload.durationSec ?? 90));
        const closesAt = addSecondsIso(duration);
        this.ctx.storage.sql.exec("UPDATE room_meta SET scene = 'voting' WHERE id = 1");
        if (isRehearsal) {
          this.ctx.storage.sql.exec(
            `UPDATE room_meta SET rehearsal_voting_round = ?, rehearsal_status = 'voting',
             rehearsal_voting_closes_at = ?, rehearsal_winner_side = NULL, rehearsal_win_reason = NULL,
             rehearsal_sim_a = 0, rehearsal_sim_b = 0 WHERE id = 1`,
            nextRound,
            closesAt
          );
        } else {
          await this.env.DB.prepare(
            `UPDATE matches SET voting_round = ?, status = 'voting', scene = 'voting',
             voting_closes_at = ?, winner_side = NULL, winner_sub_id = NULL, win_reason = NULL, updated_at = ?
             WHERE id = ?`
          )
            .bind(nextRound, closesAt, now, match.id)
            .run();
          await this.logAudit(eventId, match.id, actor, "revote", payload.reason ?? "Переголосование при ничьей", { votingRound: nextRound });
        }
        await this.ctx.storage.setAlarm(Date.parse(closesAt));
        break;
      }

      case "toggle_public_pct": {
        const val = payload.publicLivePercentages ? 1 : 0;
        if (isRehearsal) {
          this.ctx.storage.sql.exec("UPDATE room_meta SET rehearsal_public_pct = ? WHERE id = 1", val);
        } else {
          await this.env.DB.prepare("UPDATE matches SET public_live_percentages = ?, updated_at = ? WHERE id = ?")
            .bind(val, now, match.id)
            .run();
        }
        break;
      }

      case "stage_audio": {
        this.ctx.storage.sql.exec(
          `UPDATE room_meta SET stage_playing = ?, stage_side = ?, stage_position_sec = ?, stage_updated_at_ms = ?
           WHERE id = 1`,
          payload.playing ? 1 : 0,
          payload.side ?? meta.stage_side,
          payload.positionSec ?? meta.stage_position_sec,
          Date.now()
        );
        break;
      }

      case "simulate_votes": {
        if (!isRehearsal) {
          return { ok: false, status: 403, error: "rehearsal_only", message: "Симуляция доступна только в репетиции" };
        }
        const addA = Math.max(0, Math.min(500, payload.simAddA ?? 5));
        const addB = Math.max(0, Math.min(500, payload.simAddB ?? 7));
        this.ctx.storage.sql.exec(
          "UPDATE room_meta SET rehearsal_sim_a = rehearsal_sim_a + ?, rehearsal_sim_b = rehearsal_sim_b + ? WHERE id = 1",
          addA,
          addB
        );
        break;
      }

      case "override_winner": {
        if (!payload.confirmed || !payload.winnerSide || !payload.reason?.trim()) {
          return {
            ok: false,
            status: 400,
            error: "override_requires_confirmation_and_reason",
            message: "Укажите победителя, подтверждение и причину",
          };
        }
        return this.publishMatchInternal(eventId, match, isRehearsal, actor, payload.winnerSide, payload.reason.trim(), true);
      }

      case "publish": {
        return this.publishMatchInternal(eventId, match, isRehearsal, actor, payload.winnerSide ?? null, payload.reason?.trim() ?? null, false);
      }
    }

    this.bumpVersion();
    await this.broadcastSnapshot(eventId, match.id, isRehearsal);
    const snap = await this.getSnapshot(eventId, match.id, isRehearsal, actor);
    return { ok: true, snapshot: snap };
  }

  private closing = new Set<string>();

  private pendingFinish(match: MatchDbRow) {
    return this.ctx.storage.sql.exec<FinishRequest>(
      "SELECT sender, request_id FROM room_finish WHERE match_id = ? AND voting_round = ?",
      match.id, match.voting_round
    ).toArray()[0];
  }

  private finishInfo(match: MatchDbRow, viewer: WsAttachment | null): MatchSnapshotDTO["finish"] {
    const access = finishAccess(match, viewer);
    if (!access) return null;
    const pending = access.opponent ? this.pendingFinish(match) : undefined;
    return {
      admin: access.admin, participant: !!access.opponent,
      requestId: pending?.request_id ?? null,
      state: !pending ? "idle" : pending.sender === viewer?.userId ? "sent" : "received",
    };
  }

  async earlyFinish(eventId: string, matchId: string, actor: RoomActor, command: FinishCommand) {
    const conflict = { ok: false, status: 409, error: "finish_changed", message: "Состояние дуэли изменилось. Обновляем данные." } as const;
    const denied = { ok: false, status: 403, error: "finish_denied", message: "Недостаточно прав для этого действия" } as const;
    const match = await this.loadMatchRow(eventId, matchId);
    if (!match || match.id !== matchId || match.voting_round !== command.round ||
        match.status !== "voting" || this.closing.has(matchId) || this.published(match)) return conflict;
    const access = finishAccess(match, actor);
    if (!access) return denied;
    const admin = command.action === "admin";
    if (admin && !access.admin) return denied;
    if (!admin) {
      if (!access.opponent) return denied;
      if (!canRespond(this.pendingFinish(match), actor.userId, access.opponent, command)) return conflict;
    }
    // Do not yield between checking a request and changing it or locking the result.
    if (admin || command.action === "accept") {
      if (!command.confirmed) return conflict;
      return this.publishMatchInternal(eventId, match, false, actor, null,
        admin ? "Досрочно по решению администратора" : "Досрочно по согласию обоих артистов", false);
    }

    const requestId = command.requestId || newId("finish");
    if (command.action === "request") {
      this.ctx.storage.sql.exec(
        "INSERT INTO room_finish (match_id,voting_round,sender,request_id) VALUES (?,?,?,?)",
        match.id, match.voting_round, actor.userId, requestId
      );
    } else {
      this.ctx.storage.sql.exec("DELETE FROM room_finish WHERE match_id=? AND request_id=?", match.id, requestId);
    }
    this.bumpVersion();
    const asking = command.action === "request";
    this.ctx.waitUntil(dispatchGameNotification(this.env, {
      userId: access.opponent!, kind: "finish_request",
      title: asking ? "Завершить дуэль досрочно?" :
        command.action === "withdraw" ? "Соперник отозвал предложение" : "Соперник отклонил предложение",
      body: asking ? "Соперник предлагает подвести итог по текущим голосам. Пока ты не согласишься, голосование продолжается."
        : "Голосование продолжается до конца таймера.",
      actionUrl: "/match/" + match.id, actionLabel: asking ? "Ответить" : "Открыть дуэль",
      dedupKey: "finish:" + requestId + ":" + command.action,
    }));
    await this.logAudit(eventId, matchId, actor, "finish_" + command.action, null, { requestId, round: command.round });
    this.ctx.waitUntil(this.broadcastSnapshot(eventId, match.id, false));
    return { ok: true, snapshot: await this.getSnapshot(eventId, match.id, false, actor) } as const;
  }

  private published(match: MatchDbRow) {
    return !!this.ctx.storage.sql.exec("SELECT key FROM room_idempotency WHERE key=?",
      `closed:${match.id}:r${match.voting_round}`).toArray()[0];
  }

  private async publishMatchInternal(...args: Parameters<LiveRoomDO["commitResult"]>) {
    const [,match,rehearsal,actor,,,override] = args;
    if (rehearsal || !match.is_auto || override) return this.commitResult(...args);
    if (this.closing.has(match.id)) {
      return { ok: false, status: 409, error: "closing", message: "Подводим итоги дуэли" } as const;
    }
    if (this.published(match)) return { ok:true, snapshot: await this.getSnapshot(match.event_id, match.id, false, actor) } as const;
    this.closing.add(match.id);
    try { return await this.commitResult(...args); }
    finally { this.closing.delete(match.id); }
  }

  private async commitResult(
    eventId: string,
    match: MatchDbRow,
    isRehearsal: boolean,
    actor: RoomActor,
    explicitWinner: "A" | "B" | null,
    reason: string | null,
    isManualOverride: boolean
  ): Promise<{ ok: true; snapshot: MatchSnapshotDTO | null } | { ok: false; status: number; error: string; message: string }> {
    const meta = this.ensureMeta(eventId, isRehearsal);
    const effectiveRound = isRehearsal ? meta.rehearsal_voting_round : match.voting_round;
    const idempKey = `publish:${match.id}:r${effectiveRound}`;

    // Idempotent duplicate publish guard (unless explicit manual override)
    if (!isManualOverride && !isRehearsal && match.status === "revealed") {
      const snap = await this.getSnapshot(eventId, match.id, false, actor);
      return { ok: true, snapshot: snap };
    }
    if (!isManualOverride && isRehearsal && meta.rehearsal_status === "revealed") {
      const snap = await this.getSnapshot(eventId, match.id, true, actor);
      return { ok: true, snapshot: snap };
    }

    if (!isRehearsal) {
      await this.syncVotesFromD1IfNeeded(match.id, effectiveRound);
    }

    const score = this.computeScoresFromDO(
      match.id,
      effectiveRound,
      isRehearsal,
      meta.rehearsal_sim_a,
      meta.rehearsal_sim_b
    );

    let winnerSide: "A" | "B" | "TIE";
    let finalReason = reason;

    if (explicitWinner) {
      if (isManualOverride && !reason) {
        return { ok: false, status: 400, error: "reason_required", message: "Укажите причину решения" };
      }
      winnerSide = explicitWinner;
      finalReason = reason || (score.totalA === score.totalB ? "Мотивированное решение ведущего при ничьей" : "Решение ведущего");
    } else if (match.is_auto === 1) {
      // Autonomous 24/7 matches decide strictly by audience majority (plus judge votes if any)
      const autoScoreA = score.audienceA + score.judgePointsA * 100;
      const autoScoreB = score.audienceB + score.judgePointsB * 100;
      if (autoScoreA > autoScoreB) {
        winnerSide = "A";
        finalReason = finalReason || "Победа по итогам голосования аудитории";
      } else if (autoScoreB > autoScoreA) {
        winnerSide = "B";
        finalReason = finalReason || "Победа по итогам голосования аудитории";
      } else if (match.tie_rule === "champion_keeps" || match.game_mode === "king_of_arena") {
        winnerSide = "A";
        finalReason = "Ничья — трон остаётся у действующего чемпиона";
      } else {
        winnerSide = "TIE";
        finalReason = "Ничья по итогам голосования";
      }
    } else if (score.totalA > score.totalB) {
      winnerSide = "A";
      finalReason = finalReason || "Победа по итогам голосования";
    } else if (score.totalB > score.totalA) {
      winnerSide = "B";
      finalReason = finalReason || "Победа по итогам голосования";
    } else {
      // Tie rules differ by event mode
      if (match.event_mode === "king_of_arena") {
        winnerSide = "A"; // Champion (Side A) retains the throne on a tie
        finalReason = "Ничья — трон остаётся у действующего чемпиона";
      } else if (match.event_mode === "blind_listening") {
        winnerSide = "TIE";
        finalReason = "Ничья по итогам слепой дуэли";
      } else {
        // Tournament tie — mark tie and ask host for revote or motivated decision
        if (isRehearsal) {
          this.ctx.storage.sql.exec("UPDATE room_meta SET rehearsal_status = 'tie', rehearsal_winner_side = 'TIE' WHERE id = 1");
        } else {
          await this.env.DB.prepare(
            "UPDATE matches SET status = 'tie', winner_side = 'TIE', win_reason = ?, score_json = ?, updated_at = ? WHERE id = ?"
          )
            .bind("Итоговая ничья — выберите переголосование или решение ведущего", JSON.stringify(score), nowUtcIso(), match.id)
            .run();
        }
        this.bumpVersion();
        await this.broadcastSnapshot(eventId, match.id, isRehearsal);
        const snap = await this.getSnapshot(eventId, match.id, isRehearsal, actor);
        return { ok: true, snapshot: snap };
      }
    }

    if (match.is_auto && reason?.startsWith("Досрочно") && finalReason !== reason) {
      finalReason = reason + ". " + finalReason;
    }
    if (isRehearsal) {
      this.ctx.storage.sql.exec(
        `UPDATE room_meta SET scene = 'reveal', rehearsal_status = 'revealed',
         rehearsal_winner_side = ?, rehearsal_win_reason = ?, rehearsal_voting_closes_at = NULL WHERE id = 1`,
        winnerSide,
        finalReason
      );
      this.bumpVersion();
      await this.broadcastSnapshot(eventId, match.id, true);
      const snap = await this.getSnapshot(eventId, match.id, true, actor);
      return { ok: true, snapshot: snap };
    }

    const now = nowUtcIso();
    const winnerSubId = winnerSide === "A" ? match.sub_a_id : winnerSide === "B" ? match.sub_b_id : null;

    const committed = await this.env.DB.prepare(
      `UPDATE matches
       SET status = 'revealed', scene = 'reveal', winner_side = ?, winner_sub_id = ?,
           win_reason = ?, score_json = ?, voting_closes_at = NULL, published_at = ?, updated_at = ?
       WHERE id = ? AND voting_round = ? AND (status <> 'revealed' OR ? = 1)`
    )
      .bind(winnerSide, winnerSubId, finalReason, JSON.stringify(score), now, now, match.id, effectiveRound, isManualOverride ? 1 : 0)
      .run();
    if (!committed.meta.changes) return { ok:true, snapshot:await this.getSnapshot(eventId, match.id, false, actor) };
    if (match.is_auto) {
      this.ctx.storage.sql.exec("INSERT OR IGNORE INTO room_idempotency VALUES (?, ?, ?)",
        `closed:${match.id}:r${effectiveRound}`, "{}", now);
      this.ctx.storage.sql.exec("DELETE FROM room_finish WHERE match_id=?", match.id);
      await this.ctx.storage.deleteAlarm();
    }

    // Advance winner to next bracket match idempotently
    if (winnerSide !== "TIE" && match.next_match_id && match.next_match_slot) {
      const winnerUserId = winnerSide === "A" ? match.user_a_id : match.user_b_id;
      const col = match.next_match_slot === "A" ? "sub_a_id" : "sub_b_id";
      const userCol = match.next_match_slot === "A" ? "user_a_id" : "user_b_id";
      if (winnerSubId) {
        await this.env.DB.prepare(`UPDATE matches SET ${col} = ?, ${userCol} = COALESCE(?, ${userCol}), updated_at = ? WHERE id = ?`)
          .bind(winnerSubId, winnerUserId ?? null, now, match.next_match_id)
          .run();
      }
    }

    // Update King of the Arena throne if applicable
    if (match.game_mode === "king_of_arena" || match.event_mode === "king_of_arena") {
      if (match.is_sandbox !== 1) {
        await this.updateKingThroneOnPublish(eventId, match, winnerSide, now);
      }
    }

    // Idempotent progression (XP, Coins, MMR, streaks, achievements, quests, posters, feed, notifications)
    const alreadyProcessed = this.ctx.storage.sql
      .exec<{ key: string }>("SELECT key FROM room_idempotency WHERE key = ?", idempKey)
      .toArray()[0];

    if (!alreadyProcessed && match.is_sandbox !== 1) {
      if (match.is_auto === 1 || (match.user_a_id && match.user_b_id) || (match.sub_a_id && match.sub_b_id)) {
        await finalizeMatchProgression(this.env, match.id, winnerSide, { isSandbox: match.is_sandbox === 1 });
      } else if (winnerSubId) {
        const winSub = await this.env.DB.prepare("SELECT user_id, artist_name FROM submissions WHERE id = ?")
          .bind(winnerSubId)
          .first<{ user_id: string; artist_name: string }>();
        if (winSub) {
          await this.env.DB.prepare("UPDATE users SET wins = wins + 1, updated_at = ? WHERE id = ?")
            .bind(now, winSub.user_id)
            .run();
          await awardXpAndCoins(this.env, winSub.user_id, 120, 80, "Победа в паре CXRNER ARENA", `win:${match.id}:${winnerSubId}`);
          await grantAchievement(this.env, winSub.user_id, "ach_first_win");
        }
      }
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO room_idempotency (key, result_json, created_at) VALUES (?, ?, ?)",
        idempKey,
        JSON.stringify({ winnerSide, winnerSubId }),
        now
      );
    }

    await this.logAudit(
      eventId,
      match.id,
      actor,
      isManualOverride ? "override_winner" : "publish_result",
      finalReason,
      { winnerSide, totalA: score.totalA, totalB: score.totalB }
    );

    this.ctx.storage.sql.exec("UPDATE room_meta SET active_match_id = ?, scene = 'reveal' WHERE id = 1", match.id);
    this.bumpVersion();
    await this.broadcastSnapshot(eventId, match.id, false);
    if (match.is_auto !== 1) {
      this.ctx.waitUntil(
        notifyMatchResult(
          this.env,
          match.id,
          match.sub_a_id,
          match.sub_b_id,
          winnerSide === "TIE"
            ? "Итоги твоей пары опубликованы: ничья."
            : `Итоги твоей пары опубликованы! Победила сторона ${winnerSide}.`
        )
      );
    }

    const snap = await this.getSnapshot(eventId, match.id, false, actor);
    return { ok: true, snapshot: snap };
  }

  private async updateKingThroneOnPublish(
    eventId: string,
    match: MatchDbRow,
    winnerSide: "A" | "B" | "TIE",
    now: string
  ): Promise<void> {
    const throne = await this.env.DB.prepare("SELECT * FROM king_throne WHERE event_id = ?")
      .bind(eventId)
      .first<{ champion_name: string; defenses: number }>();

    const subB = match.sub_b_id
      ? await this.env.DB.prepare("SELECT id, user_id, artist_name, track1_title, cover_key FROM submissions WHERE id = ?")
          .bind(match.sub_b_id)
          .first<{ id: string; user_id: string; artist_name: string; track1_title: string; cover_key: string | null }>()
      : null;
    const trkB = match.track_b_id
      ? await this.env.DB.prepare("SELECT id, user_id, artist_name, title, cover_key FROM artist_tracks WHERE id = ?")
          .bind(match.track_b_id)
          .first<{ id: string; user_id: string; artist_name: string; title: string; cover_key: string | null }>()
      : null;

    const chalName = trkB?.artist_name || subB?.artist_name || "Претендент";
    if (winnerSide === "B" && (trkB || subB)) {
      await this.env.DB.prepare(
        `UPDATE king_throne
         SET champion_sub_id = ?, champion_track_id = ?, champion_user_id = ?,
             champion_name = ?, champion_track = ?, champion_cover_key = ?,
             defenses = 0, reign_started_at = ?, updated_at = ?
         WHERE event_id = ?`
      )
        .bind(
          subB?.id ?? null,
          trkB?.id ?? null,
          trkB?.user_id ?? subB?.user_id ?? null,
          chalName,
          trkB?.title ?? subB?.track1_title ?? "",
          trkB?.cover_key ?? subB?.cover_key ?? null,
          now,
          now,
          eventId
        )
        .run();
      await this.env.DB.prepare(
        `INSERT INTO king_history (id, event_id, champion_name, challenger_name, result, defenses_after, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
        .bind(newId("kh"), eventId, throne?.champion_name ?? "Чемпион", chalName, `Новый чемпион: ${chalName}`, now)
        .run();
    } else if (throne) {
      const nextDef = throne.defenses + 1;
      await this.env.DB.prepare("UPDATE king_throne SET defenses = ?, updated_at = ? WHERE event_id = ?")
        .bind(nextDef, now, eventId)
        .run();
      await this.env.DB.prepare(
        `INSERT INTO king_history (id, event_id, champion_name, challenger_name, result, defenses_after, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(newId("kh"), eventId, throne.champion_name, chalName, "Трон защищён", nextDef, now)
        .run();
    }
  }

  private async logAudit(
    eventId: string,
    matchId: string,
    actor: RoomActor,
    action: string,
    reason: string | null,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.env.DB.prepare(
      `INSERT INTO audit_logs (id, event_id, match_id, actor_user_id, actor_name, action, reason, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(newId("aud"), eventId, matchId, actor.userId, actor.displayName, action, reason, JSON.stringify(payload), nowUtcIso())
      .run();
  }

  async alarm(): Promise<void> {
    const isMmSweep = await this.ctx.storage.get<number>("mm_sweep_enabled");
    if (isMmSweep) {
      const { computeNextMatchmakingDelayMs, runMatchmakingSweep } = await import("./matchmaker");
      await runMatchmakingSweep(this.env);
      const nextDelay = await computeNextMatchmakingDelayMs(this.env);
      if (nextDelay !== null) {
        await this.ctx.storage.setAlarm(Date.now() + nextDelay);
      } else {
        await this.ctx.storage.delete("mm_sweep_enabled");
      }
      return;
    }

    const meta = this.ctx.storage.sql.exec<RoomMeta>("SELECT * FROM room_meta WHERE id = 1").toArray()[0];
    if (!meta || !meta.active_match_id) return;

    const match = await this.loadMatchRow(meta.event_id, meta.active_match_id);
    if (!match) return;

    const systemActor: RoomActor = {
      userId: "system_alarm",
      telegramId: "0",
      role: "admin",
      trustedJudgeKey: null,
      displayName: "Таймер сервера",
    };

    if (meta.is_rehearsal === 1) {
      if (meta.rehearsal_status === "voting") {
        this.ctx.storage.sql.exec("UPDATE room_meta SET rehearsal_status = 'closed', rehearsal_voting_closes_at = NULL WHERE id = 1");
        this.bumpVersion();
        await this.broadcastSnapshot(meta.event_id, match.id, true);
      }
      return;
    }

    if (match.status === "voting") {
      if (match.is_auto === 1 || match.event_mode === "blind_listening" || match.event_mode === "king_of_arena") {
        // Autonomous matches & modes auto-publish on deadline
        await this.publishMatchInternal(meta.event_id, match, false, systemActor, null, "Автоматическое раскрытие по дедлайну", false);
      } else {
        await this.env.DB.prepare(
          "UPDATE matches SET status = 'closed', voting_closes_at = NULL, updated_at = ? WHERE id = ?"
        )
          .bind(nowUtcIso(), match.id)
          .run();
        this.bumpVersion();
        await this.broadcastSnapshot(meta.event_id, match.id, false);
      }
    }
  }
}
