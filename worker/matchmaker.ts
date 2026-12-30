import { GAME_MODE_LABELS, type GameMode } from "../shared/types";
import { newId, randomToken } from "./crypto";
import { getEngagementSettings, incrementQueueStat, recordEngagementEvent } from "./engagement";
import { dispatchGameNotification, recordActivity } from "./notifications";
import { generatePoster } from "./posters";
import { getActiveSeason, getGameSettings, grantAchievement, recordQuestProgress } from "./progression";
import { evaluatePairRules } from "./rules";
import { addSecondsIso, formatVotingDuration, nowUtcIso } from "./time";

export interface QueueRow {
  id: string;
  user_id: string;
  track_id: string;
  game_mode: GameMode;
  genre: string;
  duration_hours: number;
  mmr_snapshot: number;
  xp_snapshot: number;
  status: string;
  is_sandbox: number;
  joined_at: string;
}

const MODE_ANCHOR_EVENT: Record<GameMode, string> = {
  quick_battle: "sys_quick_battle",
  ranked_battle: "sys_ranked_battle",
  blind_listening: "sys_blind_listening",
  king_of_arena: "sys_king_arena",
  producer_challenge: "sys_producer_challenge",
  friend_battle: "sys_friend_battle",
  tournament: "sys_quick_battle",
  special_event: "sys_quick_battle",
};

/**
 * Computes compatibility score between two matchmaking queue entries.
 * Uses 15/30/60s dynamic stages (free genre by default).
 */
export function scoreQueuePair(
  a: QueueRow,
  b: QueueRow,
  maxInitialMmrGap: number,
  recentOpponentPairs: Set<string>,
  nowMs = Date.now(),
  opts?: { enforceGenreFilter?: boolean; blockedPairs?: Set<string>; mmrExpandSec?: number; genreRelaxSec?: number; openMatchSec?: number }
): number | null {
  const res = evaluatePairRules(a, b, {
    maxInitialMmrGap,
    recentOpponentPairs,
    blockedPairs: opts?.blockedPairs,
    enforceGenreFilter: opts?.enforceGenreFilter ?? false,
    nowMs,
    mmrExpandSec: opts?.mmrExpandSec,
    genreRelaxSec: opts?.genreRelaxSec,
    openMatchSec: opts?.openMatchSec,
  });
  return res.allowed ? res.score : null;
}

export async function launchMatchFromTracks(
  env: Env,
  opts: {
    trackAId: string;
    trackBId: string;
    gameMode: GameMode;
    eventId?: string;
    durationHours?: number;
    isBlind?: boolean;
    tieRule?: "tie" | "champion_keeps" | "rematch";
    isSandbox?: boolean;
    roundLabel?: string;
    baseUrl?: string;
  }
): Promise<{ ok: true; matchId: string; eventId: string; votingClosesAt: string } | { ok: false; error: string }> {
  const [trkA, trkB, settings, season] = await Promise.all([
    env.DB.prepare("SELECT * FROM artist_tracks WHERE id = ?").bind(opts.trackAId).first<{
      id: string; user_id: string; artist_name: string; title: string; genre: string; clean_status: string; duration_sec: number; moderation_status: string; preview_key: string | null;
    }>(),
    env.DB.prepare("SELECT * FROM artist_tracks WHERE id = ?").bind(opts.trackBId).first<{
      id: string; user_id: string; artist_name: string; title: string; genre: string; clean_status: string; duration_sec: number; moderation_status: string; preview_key: string | null;
    }>(),
    getGameSettings(env),
    getActiveSeason(env),
  ]);

  if (!trkA || !trkB) return { ok: false, error: "track_not_found" };
  if (!opts.isSandbox && [trkA, trkB].some(t => !t.preview_key || t.clean_status !== "clean" || t.moderation_status !== "approved")) {
    return { ok: false, error: "track_not_ready" };
  }
  if (trkA.user_id === trkB.user_id) return { ok: false, error: "same_user_match_forbidden" };

  const eventId = opts.eventId || MODE_ANCHOR_EVENT[opts.gameMode] || "sys_quick_battle";
  const durationHours = Math.max(0.05, Math.min(168, opts.durationHours ?? settings.defaultDurationHours));
  const votingClosesAt = addSecondsIso(Math.round(durationHours * 3600));
  const isBlind = opts.isBlind !== undefined ? opts.isBlind : opts.gameMode === "blind_listening";
  const tieRule = opts.tieRule || (opts.gameMode === "king_of_arena" ? "champion_keeps" : settings.tieRuleDefault);
  const matchId = newId("m");
  const now = nowUtcIso();
  const modeLabel = GAME_MODE_LABELS[opts.gameMode] || "Баттл";
  const pairCountRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE event_id = ?").bind(eventId).first<{ c: number }>();
  const pairNum = (pairCountRow?.c ?? 0) + 1;

  const isSandbox = opts.isSandbox ? 1 : 0;

  await env.DB.prepare(
    `INSERT INTO matches (
       id, event_id, stage, round_number, round_label, pair_number, status, scene,
       voting_round, voting_closes_at, listen_threshold_sec, public_live_percentages,
       sub_a_id, track_a_num, sub_b_id, track_b_num,
       track_a_id, track_b_id, user_a_id, user_b_id,
       game_mode, duration_hours, is_blind, is_auto, is_sandbox,
       mmr_stake, tie_rule, season_id,
       preview_a_token, preview_b_token, created_at, updated_at
     ) VALUES (
       ?, ?, 'blind', 1, ?, ?, 'voting', 'voting',
       1, ?, ?, ?,
       NULL, 1, NULL, 1,
       ?, ?, ?, ?,
       ?, ?, ?, 1, ?,
       ?, ?, ?,
       ?, ?, ?, ?
     )`
  )
    .bind(
      matchId,
      eventId,
      opts.roundLabel || modeLabel,
      pairNum,
      votingClosesAt,
      settings.defaultListenThresholdSec,
      isBlind ? 0 : 1,
      trkA.id,
      trkB.id,
      trkA.user_id,
      trkB.user_id,
      opts.gameMode,
      durationHours,
      isBlind ? 1 : 0,
      isSandbox,
      opts.gameMode === "ranked_battle" ? 36 : 20,
      tieRule,
      season?.id || "season_01",
      randomToken(12),
      randomToken(12),
      now,
      now
    )
    .run();

  // Schedule Durable Object alarm directly on this autonomous match's isolated DO
  try {
    const stub = env.LIVE_ROOM.getByName(`match:${matchId}`);
    await stub.hostAction(
      eventId,
      false,
      { userId: "system_alarm", telegramId: "0", role: "admin", trustedJudgeKey: null, displayName: "CXRNER ARENA" },
      { action: "set_scene", matchId, scene: "voting" }
    );
    await stub.scheduleMatchDeadline(matchId, eventId, votingClosesAt);
  } catch (err) {
    console.error(JSON.stringify({ event: "do_schedule_alarm_error", matchId, error: err instanceof Error ? err.message : String(err) }));
  }

  // The bot uses the square artwork. Other formats are created on demand.
  let posterId: string | null = null;
  if (!isSandbox) {
    try {
      const sq = await generatePoster(env, { kind: "vs_square", matchId, baseUrl: opts.baseUrl });
      posterId = sq.id;
    } catch (err) {
      console.error(JSON.stringify({ event: "poster_launch_error", matchId, error: err instanceof Error ? err.message : String(err) }));
    }

    await recordActivity(env, {
      kind: "battle_started",
      actorUserId: isBlind ? null : trkA.user_id,
      actorName: isBlind ? "Сторона A" : trkA.artist_name,
      targetUserId: isBlind ? null : trkB.user_id,
      targetName: isBlind ? "Сторона B" : trkB.artist_name,
      matchId,
      eventId,
      title: isBlind ? `Запущен слепой баттл` : `${trkA.artist_name} vs ${trkB.artist_name}`,
      subtitle: `${modeLabel} · ${formatVotingDuration(durationHours)} голосования`,
      meta: { gameMode: opts.gameMode, isBlind },
    });

    const duration = "Время на голосование — " + formatVotingDuration(durationHours);
    const lineup = isBlind ? "Имена и обложки откроются после финала."
      : `A   ${trkA.artist_name} — «${trkA.title}»\nB   ${trkB.artist_name} — «${trkB.title}»`;
    for (const track of [trkA, trkB]) {
      await dispatchGameNotification(env, {
        userId: track.user_id,
        kind: "opponent_found",
        title: isBlind ? "Слепая дуэль началась" : "Соперник найден",
        body: lineup + "\n\n" + duration,
        actionUrl: `/match/${matchId}`,
        actionLabel: "Открыть дуэль  →",
        posterId,
        dedupKey: `start:${matchId}:${track.user_id}`,
      });
    }

    await recordQuestProgress(env, trkA.user_id, "join_queue", 1);
    await recordQuestProgress(env, trkB.user_id, "join_queue", 1);

    try {
      const { notifyFollowersOfDuel } = await import("./social");
      await notifyFollowersOfDuel(env, {
        matchId,
        userAId: trkA.user_id,
        userBId: trkB.user_id,
        isBlind,
        title: isBlind ? "Имена и обложки откроются после финала." : `${trkA.artist_name} vs ${trkB.artist_name}`,
      });
    } catch (err) {
      console.error(JSON.stringify({ event: "follower_notify_error", matchId, error: err instanceof Error ? err.message : String(err) }));
    }
  }

  return { ok: true, matchId, eventId, votingClosesAt };
}

/**
 * Matches compatible artists currently searching in matchmaking_queue.
 * - Pre-filters invalid tracks so stale entries never block valid pairs behind them.
 * - Atomically claims both rows via engagement_queue_claims before launching, releasing on failure.
 * - Never adds rows to `used` before launch succeeds (if B fails, A remains eligible for C).
 * - Uses 15/30/60s dynamic expansion rules with free genre by default.
 */
export async function runMatchmakingSweep(
  env: Env,
  opts?: { sandboxOnly?: boolean; baseUrl?: string; nowMs?: number; enforceGenreFilter?: boolean }
): Promise<{
  matchedCount: number;
  matchIds: string[];
  waitingReasons: Record<string, number>;
  rejectReasons: Record<string, number>;
}> {
  const settings = await getGameSettings(env);
  const eng = await getEngagementSettings(env);
  const waitingReasons: Record<string, number> = {};
  const rejectReasons: Record<string, number> = {};
  const bumpWait = (code: string) => { waitingReasons[code] = (waitingReasons[code] ?? 0) + 1; };
  const bumpReject = (code: string) => { rejectReasons[code] = (rejectReasons[code] ?? 0) + 1; };

  if (settings.competitionsPaused || !settings.autoMatchmakingEnabled) {
    bumpWait(settings.competitionsPaused ? "competitions_paused" : "matchmaking_disabled");
    return { matchedCount: 0, matchIds: [], waitingReasons, rejectReasons };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();

  // Clean up any stale queue claims older than 2 minutes (crash safety)
  try {
    const staleBefore = new Date(nowMs - 2 * 60 * 1000).toISOString();
    await env.DB.prepare("DELETE FROM engagement_queue_claims WHERE claimed_at < ?")
      .bind(staleBefore)
      .run();
  } catch {
    // Non-fatal
  }

  const sandboxClause = opts?.sandboxOnly ? "AND q.is_sandbox = 1" : "";
  const qRows = await env.DB.prepare(
    `SELECT q.*, t.preview_key AS _preview_key, t.clean_status AS _clean_status, t.moderation_status AS _mod_status
     FROM matchmaking_queue q
     LEFT JOIN artist_tracks t ON t.id = q.track_id
     WHERE q.status = 'searching' ${sandboxClause}
     ORDER BY q.joined_at ASC
     LIMIT 250`
  ).all<QueueRow & { _preview_key?: string | null; _clean_status?: string | null; _mod_status?: string | null }>();

  const rawEntries = qRows.results;
  if (rawEntries.length === 0) {
    return { matchedCount: 0, matchIds: [], waitingReasons, rejectReasons };
  }

  // Filter out invalid non-sandbox tracks so they never block valid artists
  const entries: QueueRow[] = [];
  for (const row of rawEntries) {
    const trackReady = row.is_sandbox === 1 || (row._preview_key && row._clean_status === "clean" && row._mod_status === "approved");
    if (!trackReady) {
      bumpReject("track_not_ready");
      await incrementQueueStat(env, row.game_mode, "track_not_ready");
      await env.DB.prepare(
        "UPDATE matchmaking_queue SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'searching'"
      )
        .bind(now, row.id)
        .run()
        .catch(() => undefined);
      continue;
    }
    entries.push(row);
  }

  if (entries.length < 2) {
    if (entries.length === 1) {
      bumpWait("only_one_in_queue");
      await incrementQueueStat(env, entries[0]!.game_mode, "only_one_in_queue");
    }
    return { matchedCount: 0, matchIds: [], waitingReasons, rejectReasons };
  }

  const recentRows = await env.DB.prepare(
    `SELECT user_a_id, user_b_id FROM matches WHERE is_auto = 1 AND user_a_id IS NOT NULL AND user_b_id IS NOT NULL ORDER BY created_at DESC LIMIT 120`
  ).all<{ user_a_id: string; user_b_id: string }>();
  const recentPairs = new Set(recentRows.results.map((r) => [r.user_a_id, r.user_b_id].sort().join(":")));

  // A failed block lookup must never allow a blocked pair to be matched.
  const blockedPairs = new Set<string>();
  const blocks = await env.DB.prepare(
    "SELECT actor_user_id, target_user_id FROM user_blocks_reports WHERE kind = 'block'"
  ).all<{ actor_user_id: string; target_user_id: string }>();
  for (const b of blocks.results) {
    blockedPairs.add([b.actor_user_id, b.target_user_id].sort().join(":"));
  }

  const enforceGenreFilter = opts?.enforceGenreFilter ?? !eng.freeGenreDefault;
  const matchedIds = new Set<string>();
  const failedIds = new Set<string>();
  const matchIds: string[] = [];

  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]!;
    if (matchedIds.has(a.id) || failedIds.has(a.id)) continue;

    // Collect candidates ranked by score
    const candidates: Array<{ idx: number; score: number }> = [];
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j]!;
      if (matchedIds.has(b.id) || failedIds.has(b.id)) continue;
      const evalRes = evaluatePairRules(a, b, {
        maxInitialMmrGap: settings.maxInitialMmrGap,
        recentOpponentPairs: recentPairs,
        blockedPairs,
        enforceGenreFilter,
        nowMs,
        mmrExpandSec: eng.mmrExpandSec,
        genreRelaxSec: eng.genreRelaxSec,
        openMatchSec: eng.openMatchSec,
      });
      if (evalRes.allowed) {
        candidates.push({ idx: j, score: evalRes.score });
      } else if (evalRes.reason !== "mode_mismatch" && evalRes.reason !== "sandbox_mismatch") {
        bumpReject(evalRes.reason);
      }
    }

    candidates.sort((x, y) => y.score - x.score);
    let paired = false;

    for (const cand of candidates) {
      const b = entries[cand.idx]!;
      if (matchedIds.has(b.id) || failedIds.has(b.id)) continue;

      // Atomically claim A then B via engagement_queue_claims (respects CHECK constraint on matchmaking_queue.status)
      const claimToken = newId("clm");
      const claimA = await env.DB.prepare(
        `INSERT OR IGNORE INTO engagement_queue_claims (queue_id, claim_token, claimed_at)
         SELECT id, ?, ? FROM matchmaking_queue WHERE id = ? AND status = 'searching'`
      )
        .bind(claimToken, now, a.id)
        .run();
      if (!claimA.meta?.changes) {
        matchedIds.add(a.id);
        break;
      }

      const claimB = await env.DB.prepare(
        `INSERT OR IGNORE INTO engagement_queue_claims (queue_id, claim_token, claimed_at)
         SELECT id, ?, ? FROM matchmaking_queue WHERE id = ? AND status = 'searching'`
      )
        .bind(claimToken, now, b.id)
        .run();
      if (!claimB.meta?.changes) {
        await env.DB.prepare("DELETE FROM engagement_queue_claims WHERE queue_id = ? AND claim_token = ?")
          .bind(a.id, claimToken)
          .run();
        matchedIds.add(b.id);
        continue;
      }

      const durationHours = Math.min(a.duration_hours || 24, b.duration_hours || 24);
      const launch = await launchMatchFromTracks(env, {
        trackAId: a.track_id,
        trackBId: b.track_id,
        gameMode: a.game_mode,
        durationHours,
        isBlind: a.game_mode === "blind_listening",
        isSandbox: a.is_sandbox === 1,
        baseUrl: opts?.baseUrl,
      });

      if (launch.ok) {
        await env.DB.batch([
          env.DB.prepare(
            "UPDATE matchmaking_queue SET status = 'matched', matched_match_id = ?, matched_at = ?, updated_at = ? WHERE id = ? AND status = 'searching'"
          ).bind(launch.matchId, now, now, a.id),
          env.DB.prepare(
            "UPDATE matchmaking_queue SET status = 'matched', matched_match_id = ?, matched_at = ?, updated_at = ? WHERE id = ? AND status = 'searching'"
          ).bind(launch.matchId, now, now, b.id),
          env.DB.prepare("DELETE FROM engagement_queue_claims WHERE queue_id IN (?, ?) AND claim_token = ?").bind(a.id, b.id, claimToken),
        ]);
        matchedIds.add(a.id);
        matchedIds.add(b.id);
        matchIds.push(launch.matchId);
        paired = true;

        if (a.is_sandbox !== 1) {
          const waitASec = Math.max(0, Math.round((nowMs - Date.parse(a.joined_at)) / 1000));
          const waitBSec = Math.max(0, Math.round((nowMs - Date.parse(b.joined_at)) / 1000));
          await Promise.all([
            recordEngagementEvent(env, { userId: a.user_id, eventType: "match_found", matchId: launch.matchId, mode: a.game_mode, waitSec: waitASec }),
            recordEngagementEvent(env, { userId: b.user_id, eventType: "match_found", matchId: launch.matchId, mode: b.game_mode, waitSec: waitBSec }),
          ]);
        }
        break;
      } else {
        // Launch failed: release both claims and skip the failing candidate
        bumpReject(launch.error);
        await incrementQueueStat(env, a.game_mode, launch.error);
        await env.DB.prepare("DELETE FROM engagement_queue_claims WHERE queue_id IN (?, ?) AND claim_token = ?")
          .bind(a.id, b.id, claimToken)
          .run();
        if (launch.error === "track_not_found" || launch.error === "track_not_ready") {
          failedIds.add(b.id);
        }
      }
    }

    if (!paired && !matchedIds.has(a.id)) {
      bumpWait("no_compatible_opponent");
    }
  }

  return { matchedCount: matchIds.length, matchIds, waitingReasons, rejectReasons };
}

/**
 * Computes milliseconds until the next 15/30/60s stage boundary for any searching non-sandbox queue entry.
 * Returns null if no entries are currently searching.
 */
export async function computeNextMatchmakingDelayMs(env: Env, nowMs = Date.now()): Promise<number | null> {
  const rows = await env.DB.prepare(
    "SELECT joined_at FROM matchmaking_queue WHERE status = 'searching' AND is_sandbox = 0 ORDER BY joined_at ASC LIMIT 50"
  ).all<{ joined_at: string }>();
  if (rows.results.length === 0) return null;

  const eng = await getEngagementSettings(env);
  const boundaries = [eng.mmrExpandSec, eng.genreRelaxSec, eng.openMatchSec];
  let bestDelayMs = 60_000;

  for (const r of rows.results) {
    const joinedMs = Date.parse(r.joined_at);
    if (!Number.isFinite(joinedMs)) continue;
    const waitSec = Math.max(0, (nowMs - joinedMs) / 1000);
    for (const b of boundaries) {
      if (waitSec < b) {
        bestDelayMs = Math.min(bestDelayMs, Math.max(1000, Math.ceil((b - waitSec) * 1000)));
        break;
      }
    }
  }
  return bestDelayMs;
}

export async function scheduleMatchmakingAlarmIfNeeded(env: Env): Promise<{ scheduledAt: number | null }> {
  try {
    const delayMs = await computeNextMatchmakingDelayMs(env);
    if (delayMs === null) return { scheduledAt: null };
    const stub = env.LIVE_ROOM.getByName("matchmaker:global");
    return await stub.scheduleMatchmakingSweep(delayMs);
  } catch (err) {
    console.error(JSON.stringify({ event: "mm_alarm_schedule_error", error: err instanceof Error ? err.message : String(err) }));
    return { scheduledAt: null };
  }
}

export async function createFriendChallenge(
  env: Env,
  opts: {
    challengerUserId: string;
    challengerTrackId: string;
    targetUserId?: string | null;
    durationHours?: number;
    isBlind?: boolean;
    message?: string;
    baseUrl?: string;
  }
): Promise<{ ok: true; id: string; code: string; shareUrl: string; expiresAt: string } | { ok: false; error: string }> {
  const trk = await env.DB.prepare(
    "SELECT id, user_id, artist_name, title, clean_status FROM artist_tracks WHERE id = ? AND user_id = ? AND preview_key IS NOT NULL AND clean_status = 'clean' AND moderation_status = 'approved'"
  )
    .bind(opts.challengerTrackId, opts.challengerUserId)
    .first<{ id: string; user_id: string; artist_name: string; title: string; clean_status: string }>();
  if (!trk) return { ok: false, error: "track_not_found" };

  const id = newId("fc");
  const code = randomToken(5).replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 8);
  const now = nowUtcIso();
  const expiresAt = addSecondsIso(7 * 24 * 3600);
  const durationHours = [1, 6, 12, 24, 48].includes(Number(opts.durationHours)) ? Number(opts.durationHours) : 24;

  await env.DB.prepare(
    `INSERT INTO friend_challenges (
       id, code, challenger_user_id, challenger_track_id, target_user_id,
       duration_hours, is_blind, message, status, expires_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
  )
    .bind(
      id,
      code,
      opts.challengerUserId,
      opts.challengerTrackId,
      opts.targetUserId ?? null,
      durationHours,
      opts.isBlind ? 1 : 0,
      (opts.message || "").slice(0, 200),
      expiresAt,
      now,
      now
    )
    .run();

  if (opts.targetUserId) {
    await dispatchGameNotification(env, {
      userId: opts.targetUserId,
      kind: "challenge_received",
      title: `Вызов на баттл от ${trk.artist_name}!`,
      body: `Трек «${trk.title}» ждёт ответа. Прими вызов на ${formatVotingDuration(durationHours)} голосования.`,
      actionUrl: `/challenge-invite/${code}`,
      actionLabel: "Принять вызов",
      dedupKey: `chal:${id}:${opts.targetUserId}`,
    });
  }

  const botHandle = "cxrner_arenabot";
  return {
    ok: true,
    id,
    code,
    shareUrl: `https://t.me/${botHandle}?startapp=c_${code}`,
    expiresAt,
  };
}

export async function acceptFriendChallenge(
  env: Env,
  code: string,
  opponentUserId: string,
  opponentTrackId: string,
  baseUrl?: string
): Promise<{ ok: true; matchId: string } | { ok: false; status: number; error: string }> {
  const ch = await env.DB.prepare("SELECT * FROM friend_challenges WHERE code = ?")
    .bind(code.toUpperCase())
    .first<{
      id: string;
      code: string;
      challenger_user_id: string;
      challenger_track_id: string;
      target_user_id: string | null;
      duration_hours: number;
      is_blind: number;
      status: string;
      expires_at: string;
    }>();

  if (!ch) return { ok: false, status: 404, error: "challenge_not_found" };
  if (ch.status !== "open") return { ok: false, status: 409, error: "challenge_already_used" };
  if (Date.parse(ch.expires_at) <= Date.now()) return { ok: false, status: 410, error: "challenge_expired" };
  if (ch.challenger_user_id === opponentUserId) return { ok: false, status: 400, error: "cannot_accept_own_challenge" };
  if (ch.target_user_id && ch.target_user_id !== opponentUserId) return { ok: false, status: 403, error: "challenge_for_another_user" };

  const oppTrack = await env.DB.prepare("SELECT id FROM artist_tracks WHERE id = ? AND user_id = ?")
    .bind(opponentTrackId, opponentUserId)
    .first<{ id: string }>();
  if (!oppTrack) return { ok: false, status: 404, error: "track_not_found" };

  const now = nowUtcIso();
  const claim = await env.DB.prepare(
    `UPDATE friend_challenges
     SET status = 'accepted', opponent_user_id = ?, opponent_track_id = ?, updated_at = ?
     WHERE id = ? AND status = 'open'`
  )
    .bind(opponentUserId, oppTrack.id, now, ch.id)
    .run();
  if (!claim.meta?.changes) {
    return { ok: false, status: 409, error: "challenge_already_used" };
  }

  const launch = await launchMatchFromTracks(env, {
    trackAId: ch.challenger_track_id,
    trackBId: oppTrack.id,
    gameMode: "friend_battle",
    durationHours: ch.duration_hours,
    isBlind: ch.is_blind === 1,
    roundLabel: "FRIEND BATTLE",
    baseUrl,
  });
  if (!launch.ok) {
    await env.DB.prepare(
      `UPDATE friend_challenges
       SET status = 'open', opponent_user_id = NULL, opponent_track_id = NULL, updated_at = ?
       WHERE id = ? AND status = 'accepted' AND match_id IS NULL`
    )
      .bind(nowUtcIso(), ch.id)
      .run();
    return { ok: false, status: 400, error: launch.error };
  }

  await env.DB.prepare(
    `UPDATE friend_challenges
     SET match_id = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(launch.matchId, nowUtcIso(), ch.id)
    .run();

  return { ok: true, matchId: launch.matchId };
}

/**
 * Registers an artist track into an automated tournament and generates the full bracket
 * automatically once max_slots is reached.
 */
export async function registerForTournament(
  env: Env,
  eventId: string,
  userId: string,
  trackId: string,
  baseUrl?: string
): Promise<{ ok: true; submissionId: string; started: boolean; registeredCount: number; maxSlots: number } | { ok: false; status: number; error: string }> {
  const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?").bind(eventId).first<{
    id: string;
    title: string;
    max_slots: number;
    mode: string;
    status: string;
    is_special: number;
    default_duration_hours: number;
  }>();
  if (!ev) return { ok: false, status: 404, error: "event_not_found" };
  if (ev.mode !== "tournament" || ev.status !== "submissions_open" || ev.is_special || ![4, 8, 16, 32, 64].includes(ev.max_slots)) {
    return { ok: false, status: 409, error: "tournament_already_started" };
  }

  const trk = await env.DB.prepare("SELECT * FROM artist_tracks WHERE id = ? AND user_id = ?")
    .bind(trackId, userId)
    .first<{
      id: string;
      artist_name: string;
      title: string;
      genre: string;
      cover_key: string | null;
      preview_key: string | null;
      peaks_json: string;
      duration_sec: number;
      clean_status: string;
      moderation_status: string;
    }>();
  if (!trk) return { ok: false, status: 404, error: "track_not_found" };

  if (!trk.preview_key || trk.clean_status !== "clean" || trk.moderation_status !== "approved") return { ok: false, status: 409, error: "track_not_ready" };
  const now = nowUtcIso();
  const subId = newId("sub");
  // Count in the same D1 transaction. Only the last successful entrant starts the bracket.
  const count = "SELECT COUNT(*) AS c FROM submissions WHERE event_id = ? AND status = 'accepted'";
  const [insert, total] = await env.DB.batch<{ c: number }>([
    env.DB.prepare(
      `INSERT INTO submissions (
         id, event_id, user_id, artist_name, genre, contact, cover_key,
         track1_title, track1_preview_key, track1_peaks_json, track1_duration_sec, track1_status,
         rights_confirmed, broadcast_confirmed, status, created_at, updated_at
       ) SELECT ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'clean', 1, 0, 'accepted', ?, ?
         FROM events WHERE id = ? AND status = 'submissions_open' AND (${count}) < max_slots
       ON CONFLICT(event_id, user_id) DO NOTHING`
    ).bind(subId, eventId, userId, trk.artist_name, trk.genre, trk.cover_key,
      trk.title, trk.preview_key, trk.peaks_json, trk.duration_sec, now, now, eventId, eventId),
    env.DB.prepare(count).bind(eventId),
  ]);
  if (!insert || !total?.results[0]) throw new Error("Tournament registration did not return a count");
  const registeredCount = total.results[0].c;
  if (!insert.meta.changes) {
    return { ok: false, status: 409, error: registeredCount >= ev.max_slots ? "tournament_full" : "already_registered" };
  }

  let started = false;
  if (registeredCount >= ev.max_slots && !ev.is_special) {
    // Auto-start round 1 bracket pairs
    const subs = await env.DB.prepare("SELECT id, user_id, artist_name, track1_title FROM submissions WHERE event_id = ? AND status = 'accepted' ORDER BY created_at ASC")
      .bind(eventId)
      .all<{ id: string; user_id: string; artist_name: string; track1_title: string }>();
    const list = subs.results;
    const totalRounds = Math.ceil(Math.log2(Math.max(2, list.length)));
    const bracketSize = Math.pow(2, totalRounds);
    const roundMatchIds: string[][] = [];

    for (let r = totalRounds; r >= 1; r--) {
      const pairsInRound = Math.pow(2, totalRounds - r);
      const ids: string[] = [];
      for (let p = 0; p < pairsInRound; p++) {
        const mId = newId("m");
        ids.push(mId);
        const nextRoundIdx = totalRounds - (r + 1);
        const nextMatchId = r < totalRounds && roundMatchIds[nextRoundIdx] ? roundMatchIds[nextRoundIdx]![Math.floor(p / 2)]! : null;
        const nextSlot = r < totalRounds ? (p % 2 === 0 ? "A" : "B") : null;
        const label = r === totalRounds ? "Финал" : r === totalRounds - 1 ? "Полуфинал" : `1/${pairsInRound} финала`;
        const subA = r === 1 ? list[p * 2] ?? null : null;
        const subB = r === 1 ? list[p * 2 + 1] ?? null : null;
        const closesAt = r === 1 && subA && subB ? addSecondsIso(Math.round((ev.default_duration_hours || 24) * 3600)) : null;

        await env.DB.prepare(
          `INSERT INTO matches (
             id, event_id, stage, round_number, round_label, pair_number, status, scene,
             voting_round, voting_closes_at, listen_threshold_sec, public_live_percentages,
             sub_a_id, track_a_num, sub_b_id, track_b_num, user_a_id, user_b_id,
             game_mode, duration_hours, is_blind, is_auto, preview_a_token, preview_b_token,
             next_match_id, next_match_slot, created_at, updated_at
           ) VALUES (?, ?, 'blind', ?, ?, ?, ?, ?, 1, ?, 8, 1, ?, 1, ?, 1, ?, ?, 'tournament', ?, 0, 1, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            mId,
            eventId,
            r,
            label,
            p + 1,
            r === 1 && subA && subB ? "voting" : "scheduled",
            r === 1 && subA && subB ? "voting" : "waiting",
            closesAt,
            subA?.id ?? null,
            subB?.id ?? null,
            subA?.user_id ?? null,
            subB?.user_id ?? null,
            ev.default_duration_hours || 24,
            randomToken(12),
            randomToken(12),
            nextMatchId,
            nextSlot,
            now,
            now
          )
          .run();

        if (r === 1 && subA && subB && closesAt) {
          try {
            const stub = env.LIVE_ROOM.getByName(`match:${mId}`);
            await stub.scheduleMatchDeadline(mId, eventId, closesAt);
            await generatePoster(env, { kind: "vs_square", matchId: mId, baseUrl });
          } catch {
            // non-fatal
          }
        }
      }
      roundMatchIds.push(ids);
    }

    await env.DB.prepare("UPDATE events SET status = 'live', updated_at = ? WHERE id = ?").bind(now, eventId).run();
    started = true;
    await recordActivity(env, {
      kind: "tournament_started",
      eventId,
      title: `Стартовал турнир ${ev.title}`,
      subtitle: `${bracketSize} слотов · автоматическая сетка`,
    });
  }

  return { ok: true, submissionId: subId, started, registeredCount, maxSlots: ev.max_slots };
}

/**
 * Checks autonomous tournament bracket matches where both slots are filled and status = 'scheduled',
 * automatically starting voting on the next round!
 */
export async function advanceTournamentIfReady(env: Env, baseUrl?: string): Promise<number> {
  const ready = await env.DB.prepare(
    `SELECT m.id, m.event_id, m.duration_hours, m.sub_a_id, m.sub_b_id
     FROM matches m
     JOIN events e ON e.id = m.event_id
     WHERE e.is_special = 0 AND m.game_mode = 'tournament' AND m.is_auto = 1
       AND m.status = 'scheduled' AND m.sub_a_id IS NOT NULL AND m.sub_b_id IS NOT NULL
     LIMIT 12`
  ).all<{ id: string; event_id: string; duration_hours: number; sub_a_id: string; sub_b_id: string }>();

  let launched = 0;
  const now = nowUtcIso();
  for (const m of ready.results) {
    const closesAt = addSecondsIso(Math.round((m.duration_hours || 24) * 3600));
    await env.DB.prepare(
      `UPDATE matches SET status = 'voting', scene = 'voting', voting_closes_at = ?, updated_at = ? WHERE id = ?`
    )
      .bind(closesAt, now, m.id)
      .run();
    try {
      const stub = env.LIVE_ROOM.getByName(`match:${m.id}`);
      await stub.scheduleMatchDeadline(m.id, m.event_id, closesAt);
      await generatePoster(env, { kind: "vs_square", matchId: m.id, baseUrl });
    } catch {
      // ignore
    }
    launched++;
  }
  return launched;
}

/**
 * Auto-launches a King of the Arena defense when there is a champion and a challenger in queue.
 */
export async function autoLaunchKingDefenseIfIdle(env: Env, baseUrl?: string): Promise<boolean> {
  const activeKing = await env.DB.prepare(
    `SELECT id FROM matches WHERE game_mode = 'king_of_arena' AND status IN ('listening','voting') AND is_sandbox = 0 LIMIT 1`
  ).first<{ id: string }>();
  if (activeKing) return false;

  const throne = await env.DB.prepare(
    `SELECT * FROM king_throne WHERE champion_track_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1`
  ).first<{ id: string; event_id: string; champion_track_id: string; champion_user_id: string; champion_name: string }>();
  if (!throne) return false;

  const challenger = await env.DB.prepare(
    `SELECT * FROM matchmaking_queue WHERE game_mode = 'king_of_arena' AND status = 'searching' AND is_sandbox = 0 AND user_id != ? ORDER BY joined_at ASC LIMIT 1`
  )
    .bind(throne.champion_user_id)
    .first<QueueRow>();
  if (!challenger) return false;

  const launch = await launchMatchFromTracks(env, {
    trackAId: throne.champion_track_id,
    trackBId: challenger.track_id,
    gameMode: "king_of_arena",
    eventId: throne.event_id,
    durationHours: challenger.duration_hours || 24,
    isBlind: false,
    tieRule: "champion_keeps",
    roundLabel: "ЗАЩИТА ТРОНА",
    baseUrl,
  });
  if (!launch.ok) return false;

  const now = nowUtcIso();
  await env.DB.prepare(
    `UPDATE matchmaking_queue SET status = 'matched', matched_match_id = ?, matched_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(launch.matchId, now, now, challenger.id)
    .run();

  await grantAchievement(env, challenger.user_id, "ach_king_challenger");
  await dispatchGameNotification(env, {
    userId: throne.champion_user_id,
    kind: "throne_defense",
    title: "Защита трона King of the Arena!",
    body: "Появился претендент на твою корону. Баттл уже начался!",
    actionUrl: `/match/${launch.matchId}`,
    actionLabel: "Защитить трон",
    dedupKey: `king_def:${launch.matchId}`,
  });

  return true;
}

/**
 * Cron sweep: sends 15-minute ending-soon alerts & auto-finalizes any overdue autonomous matches
 * whose DO alarm might have been delayed or missed.
 */
export async function sweepExpiredMatchesAndAlerts(env: Env, baseUrl?: string): Promise<{ alerted: number; finalized: number }> {
  const nowMs = Date.now();
  const soonIso = new Date(nowMs + 15 * 60 * 1000).toISOString();

  // 1) Alert 15 min before ending
  const endingSoon = await env.DB.prepare(
    `SELECT id, user_a_id, user_b_id, voting_closes_at, game_mode
     FROM matches
     WHERE is_auto = 1 AND is_sandbox = 0 AND status = 'voting'
       AND ending_soon_notified = 0 AND voting_closes_at IS NOT NULL AND voting_closes_at <= ? AND voting_closes_at > ?
     LIMIT 25`
  )
    .bind(soonIso, nowUtcIso())
    .all<{ id: string; user_a_id: string | null; user_b_id: string | null; voting_closes_at: string; game_mode: string }>();

  let alerted = 0;
  for (const m of endingSoon.results) {
    await env.DB.prepare("UPDATE matches SET ending_soon_notified = 1 WHERE id = ?").bind(m.id).run();
    for (const uid of [m.user_a_id, m.user_b_id]) {
      if (!uid) continue;
      await dispatchGameNotification(env, {
        userId: uid,
        kind: "voting_ending_soon",
        title: "До конца голосования меньше 15 минут!",
        body: "Успей поделиться ссылкой с аудиторией — скоро сервер зафиксирует результат.",
        actionUrl: `/match/${m.id}`,
        actionLabel: "Открыть баттл",
        dedupKey: `soon:${m.id}:${uid}`,
      });
    }
    alerted++;
  }

  // 2) Auto-finalize overdue autonomous matches
  const overdue = await env.DB.prepare(
    `SELECT id, event_id, is_auto, is_sandbox
     FROM matches
     WHERE is_auto = 1 AND status = 'voting'
       AND voting_closes_at IS NOT NULL AND voting_closes_at <= ?
     LIMIT 20`
  )
    .bind(nowUtcIso())
    .all<{ id: string; event_id: string; is_auto: number; is_sandbox: number }>();

  let finalized = 0;
  const sysActor = { userId: "system_alarm", telegramId: "0", role: "admin" as const, trustedJudgeKey: null, displayName: "Таймер сервера" };
  for (const m of overdue.results) {
    try {
      const stub = env.LIVE_ROOM.getByName(`match:${m.id}`);
      await stub.hostAction(m.event_id, false, sysActor, {
        action: "publish",
        matchId: m.id,
        reason: "Автоматическое завершение по таймеру сервера",
      });
      finalized++;
    } catch (err) {
      console.error(JSON.stringify({ event: "cron_finalize_error", matchId: m.id, error: err instanceof Error ? err.message : String(err) }));
    }
  }

  if (finalized > 0) {
    await advanceTournamentIfReady(env, baseUrl);
  }

  // 3) Recover only explicit pending publications. Missing rows normally belong to pre-v4 matches.
  try {
    const unsettled = await env.DB.prepare(
      `SELECT m.id, m.winner_side
       FROM matches m
       JOIN engagement_match_ledger l ON l.match_id = m.id
       WHERE m.status = 'revealed'
         AND m.is_auto = 1
         AND COALESCE(m.is_sandbox, 0) = 0
         AND m.user_a_id IS NOT NULL
         AND m.user_b_id IS NOT NULL
         AND l.notes = 'pending:v4' AND l.settled_at IS NULL
         AND m.winner_side IN ('A', 'B', 'TIE')
         AND m.published_at <= ?
       ORDER BY m.published_at ASC, m.id
       LIMIT 20`
    ).bind(new Date(nowMs - 60_000).toISOString()).all<{ id: string; winner_side: "A" | "B" | "TIE" }>();
    if (unsettled.results.length > 0) {
      const { finalizeMatchProgression } = await import("./progression");
      for (const row of unsettled.results) {
        const side: "A" | "B" | "TIE" = row.winner_side === "A" || row.winner_side === "B" ? row.winner_side : "TIE";
        try {
          await finalizeMatchProgression(env, row.id, side, { isSandbox: false, baseUrl });
          finalized++;
        } catch (err) {
          console.error(JSON.stringify({ event: "cron_recover_progression_error", matchId: row.id, error: err instanceof Error ? err.message : String(err) }));
        }
      }
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "cron_recover_query_error", error: err instanceof Error ? err.message : String(err) }));
  }

  return { alerted, finalized };
}

/**
 * Spawns an isolated Sandbox battle (is_sandbox = 1) using two sandbox placeholder artists/tracks
 * so the owner can test matchmaking, voting, posters, and auto-finish safely.
 */
export async function createSandboxBattle(env: Env, durationMinutes = 5): Promise<{ ok: true; matchId: string }> {
  const now = nowUtcIso();
  const ensureSandboxUser = async (id: string, name: string, genre: string) => {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO users (
         id, telegram_id, display_name, username, role, genres_json, roles_json, bio, is_sandbox, ref_code, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'artist', ?, '["Artist"]', 'Изолированный бот песочницы', 1, ?, ?, ?)`
    )
      .bind(id, `sb_${id}`, name, id, JSON.stringify([genre]), `sb_${id.slice(-6)}`, now, now)
      .run();
  };

  await ensureSandboxUser("usr_sb_alpha", "NEON NOVA [SB]", "Electronic");
  await ensureSandboxUser("usr_sb_omega", "CRYO PULSE [SB]", "Phonk");

  const trkAId = newId("sbtrk");
  const trkBId = newId("sbtrk");
  const defaultPeaks = JSON.stringify(Array.from({ length: 48 }, (_, i) => Number((0.25 + 0.6 * Math.abs(Math.sin(i * 0.43))).toFixed(2))));

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO artist_tracks (id, user_id, artist_name, title, genre, peaks_json, duration_sec, clean_status, moderation_status, is_sandbox, created_at, updated_at)
       VALUES (?, 'usr_sb_alpha', 'NEON NOVA [SB]', 'Starlight Cut', 'Electronic', ?, 12, 'clean', 'approved', 1, ?, ?)`
    ).bind(trkAId, defaultPeaks, now, now),
    env.DB.prepare(
      `INSERT INTO artist_tracks (id, user_id, artist_name, title, genre, peaks_json, duration_sec, clean_status, moderation_status, is_sandbox, created_at, updated_at)
       VALUES (?, 'usr_sb_omega', 'CRYO PULSE [SB]', 'Subzero Drive', 'Phonk', ?, 12, 'clean', 'approved', 1, ?, ?)`
    ).bind(trkBId, defaultPeaks, now, now),
  ]);

  const launch = await launchMatchFromTracks(env, {
    trackAId: trkAId,
    trackBId: trkBId,
    gameMode: "quick_battle",
    durationHours: Math.max(0.05, durationMinutes / 60),
    isBlind: false,
    isSandbox: true,
    roundLabel: "SANDBOX TEST",
  });
  if (!launch.ok) throw new Error(launch.error);
  return { ok: true, matchId: launch.matchId };
}
