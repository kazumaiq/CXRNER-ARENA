import { THEMES } from "../shared/appearance";
import { readTheme, writeTheme } from "./appearance";
import { saveTrack, trackDTO, trackLocked } from "./track-save";
import type { Hono } from "hono";
import { z } from "zod";
import { awardXpAndCoins, checkRateLimit, isHostOrAdmin } from "./auth";
import { newId, sha256Hex } from "./crypto";
import { getEngagementSettings, recordEngagementEvent } from "./engagement";
import { getMatchmakingStage } from "./rules";
import {
  acceptFriendChallenge,
  autoLaunchKingDefenseIfIdle,
  createFriendChallenge,
  createSandboxBattle,
  launchMatchFromTracks,
  registerForTournament,
  runMatchmakingSweep,
  scheduleMatchmakingAlarmIfNeeded,
  sweepExpiredMatchesAndAlerts,
} from "./matchmaker";
import { detectAudioFormat, detectImageFormat, isWavMetadataClean, mimeForFormat } from "./media";
import { dispatchGameNotification, recordActivity } from "./notifications";
import { generatePoster } from "./posters";
import {
  activateReferralIfEligible,
  claimQuestReward,
  getActiveSeason,
  getGameSettings,
  getUserQuests,
  recordQuestProgress,
  updateGameSettings,
} from "./progression";
import { nowUtcIso } from "./time";
import {
  computeDivision,
  computeRank,
  type AuthUser,
  type CosmeticDTO,
  type GameMode,
  type PosterKind,
  type PosterTemplate,
  type ReactionType,
} from "../shared/types";

type AppEnv = {
  Bindings: Env;
  Variables: {
    user: AuthUser | null;
    sessionExpired: boolean;
  };
};

function getBaseUrl(reqUrl: string, env: Env): string {
  if (env.PUBLIC_BASE_URL) return env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const u = new URL(reqUrl);
  return `${u.protocol}//${u.host}`;
}

export async function getIpHash(req: Request, env: Env): Promise<string | null> {
  const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For") || "";
  if (!ip) return null;
  return sha256Hex(`${ip}:${env.SESSION_SECRET || "cxrner"}`);
}

// Public surfaces must follow the same blind-round gate as the media endpoint.
const publicTrack = `t.is_public_demo = 1 AND t.clean_status = 'clean' AND t.moderation_status = 'approved' AND t.preview_key IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE (m.track_a_id=t.id OR m.track_b_id=t.id)
    AND m.is_blind=1 AND m.status IN ('listening','voting','closed','tie'))`;

export function registerV3Routes(app: Hono<AppEnv>): void {
  app.get("/api/profile/theme", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    c.header("Cache-Control", "private, no-store");
    return c.json({ userId: user.id, theme: await readTheme(c.env.DB, user.id) });
  });

  app.post("/api/profile/theme", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const body = z.object({ theme: z.enum(THEMES) }).strict().safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_theme" }, 400);
    await writeTheme(c.env.DB, user.id, body.data.theme);
    return c.json({ userId: user.id, theme: body.data.theme });
  });


  // ---------------------------------------------------------------------------
  // Season & Active Battles Feed
  // ---------------------------------------------------------------------------
  app.get("/api/seasons/current", async (c) => {
    const season = await getActiveSeason(c.env);
    const settings = await getGameSettings(c.env);
    const user = c.get("user");
    const [queueCount, activeBattles, totalUsers] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM matchmaking_queue WHERE status = 'searching' AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE status IN ('listening','voting') AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE is_sandbox = 0").first<{ c: number }>(),
    ]);
    return c.json({
      season,
      settings: {
        competitionsPaused: settings.competitionsPaused,
        defaultDurationHours: settings.defaultDurationHours,
        defaultListenThresholdSec: settings.defaultListenThresholdSec,
      },
      stats: {
        searching: queueCount?.c ?? 0,
        activeBattles: activeBattles?.c ?? 0,
        players: totalUsers?.c ?? 0,
      },
      me: user ? { mmr: user.mmr, division: user.division, xp: user.xp, rank: user.rank, winStreak: user.winStreak } : null,
    });
  });

  app.get("/api/battles/active", async (c) => {
    const mode = c.req.query("mode");
    const status = c.req.query("status") || "live"; // live | revealed | all
    const arena = c.req.query("scope") === "artists";
    const requested = Number(c.req.query("page"));
    const page = Number.isSafeInteger(requested * 40) && Number.isInteger(requested) && requested > 0 ? requested : 0;
    const perPage = arena ? 24 : 40;
    const includeSandbox = !arena && c.req.query("sandbox") === "1" && isHostOrAdmin(c.get("user")?.role ?? "listener");
    const user = c.get("user");

    const where: string[] = [];
    const binds: unknown[] = [];

    if (!includeSandbox) where.push("m.is_sandbox = 0");
    if (arena) {
      where.push("m.is_auto=1 AND m.track_a_id IS NOT NULL AND m.track_b_id IS NOT NULL");
      if (status === "revealed") where.push("m.status='revealed'");
      else {
        where.push("m.status IN ('voting','listening') AND (m.voting_closes_at IS NULL OR m.voting_closes_at > ?)");
        binds.push(nowUtcIso());
      }
      if (c.req.query("mine") === "1") {
        if (!user) return c.json({battles:[], total:0, serverTimeMs:Date.now()});
        where.push("(m.user_a_id=? OR m.user_b_id=?)");
        binds.push(user.id,user.id);
      }
    } else if (status === "live") where.push("m.status IN ('listening','voting','closed','tie')");
    else if (status === "revealed") where.push("m.status = 'revealed'");
    if (mode && mode !== "all") {
      where.push("m.game_mode = ?");
      binds.push(mode);
    }

    const sql = `
      SELECT COUNT(*) OVER() AS total_count, m.id, m.event_id, e.title AS event_title, m.game_mode, m.round_label, m.pair_number,
             m.status, m.voting_closes_at, m.duration_hours, m.is_blind, m.is_auto, m.is_sandbox,
             m.winner_side, m.mmr_stake, m.user_a_id, m.user_b_id, m.poster_square_id, m.poster_story_id,
             m.score_json, m.public_live_percentages, m.created_at, m.published_at,
             ta.artist_name AS trk_a_artist, ta.title AS trk_a_title, ta.genre AS trk_a_genre, ta.cover_key AS trk_a_cover,
             tb.artist_name AS trk_b_artist, tb.title AS trk_b_title, tb.genre AS trk_b_genre, tb.cover_key AS trk_b_cover,
             sa.artist_name AS sub_a_artist, sa.track1_title AS sub_a_title, sa.genre AS sub_a_genre, sa.cover_key AS sub_a_cover,
             sb.artist_name AS sub_b_artist, sb.track1_title AS sub_b_title, sb.genre AS sub_b_genre, sb.cover_key AS sub_b_cover,
             (SELECT COUNT(*) FROM match_votes v WHERE v.match_id = m.id AND v.voting_round = m.voting_round) AS votes_count
      FROM matches m
      JOIN events e ON e.id = m.event_id
      LEFT JOIN artist_tracks ta ON ta.id = m.track_a_id
      LEFT JOIN artist_tracks tb ON tb.id = m.track_b_id
      LEFT JOIN submissions sa ON sa.id = m.sub_a_id
      LEFT JOIN submissions sb ON sb.id = m.sub_b_id
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY CASE m.status WHEN 'voting' THEN 0 WHEN 'listening' THEN 1 WHEN 'tie' THEN 2 WHEN 'closed' THEN 3 ELSE 4 END,
               ${arena ? "COALESCE(m.published_at,m.created_at)" : "COALESCE(m.voting_closes_at,m.published_at,m.created_at)"} DESC, m.id DESC
      LIMIT ? OFFSET ?
    `;
    const rows = await c.env.DB.prepare(sql).bind(...binds,perPage,perPage * page).all<Record<string, unknown>>();
    const privileged = user ? isHostOrAdmin(user.role) : false;

    const battles = rows.results.map((r) => {
      const isBlind = !Number(r.is_auto) || Number(r.is_blind ?? 0) === 1;
      const isRevealed = r.status === "revealed";
      const canShow = !isBlind || isRevealed || privileged;
      const coverA = r.trk_a_cover || r.sub_a_cover;
      const coverB = r.trk_b_cover || r.sub_b_cover;
      const myMatch = user ? r.user_a_id === user.id || r.user_b_id === user.id : false;

      let pctA: number | null = null;
      let pctB: number | null = null;
      if (isRevealed && r.score_json) {
        try {
          const sc = JSON.parse(String(r.score_json)) as { audiencePctA?: number; audiencePctB?: number };
          pctA = sc.audiencePctA ?? null;
          pctB = sc.audiencePctB ?? null;
        } catch {
          // ignore
        }
      }

      return {
        matchId: String(r.id),
        eventId: String(r.event_id),
        eventTitle: String(r.event_title),
        gameMode: String(r.game_mode || "quick_battle") as GameMode,
        roundLabel: String(r.round_label || ""),
        pairNumber: Number(r.pair_number || 1),
        status: String(r.status),
        votingClosesAt: r.voting_closes_at ? String(r.voting_closes_at) : null,
        durationHours: Number(r.duration_hours || 24),
        isBlind,
        isAuto: Number(r.is_auto || 0) === 1,
        isSandbox: Number(r.is_sandbox || 0) === 1,
        isMine: myMatch,
        winnerSide: isRevealed || privileged ? (r.winner_side as "A" | "B" | "TIE" | null) : null,
        votesVisible: canShow || Number(r.public_live_percentages) === 1,
        votesCount: canShow || Number(r.public_live_percentages) === 1 ? Number(r.votes_count || 0) : 0,
        pctA,
        pctB,
        posterSquareId: r.poster_square_id ? String(r.poster_square_id) : null,
        sideA: {
          name: canShow ? String(r.trk_a_artist || r.sub_a_artist || "Сторона A") : "Сторона A",
          title: canShow ? String(r.trk_a_title || r.sub_a_title || "Слепой трек") : "Анонимный фрагмент",
          genre: canShow ? String(r.trk_a_genre || r.sub_a_genre || "") : "Скрыт",
          coverUrl: canShow && coverA ? `/media/cover/${String(coverA).replace(/^covers\//, "")}` : null,
          userId: canShow && r.user_a_id ? String(r.user_a_id) : null,
        },
        sideB: {
          name: canShow ? String(r.trk_b_artist || r.sub_b_artist || "Сторона B") : "Сторона B",
          title: canShow ? String(r.trk_b_title || r.sub_b_title || "Слепой трек") : "Анонимный фрагмент",
          genre: canShow ? String(r.trk_b_genre || r.sub_b_genre || "") : "Скрыт",
          coverUrl: canShow && coverB ? `/media/cover/${String(coverB).replace(/^covers\//, "")}` : null,
          userId: canShow && r.user_b_id ? String(r.user_b_id) : null,
        },
      };
    });

    c.header("Cache-Control","private, no-store");
    return c.json({ battles, total:Number(rows.results[0]?.total_count ?? 0), serverTimeMs: Date.now() });
  });

  app.post("/api/onboarding/complete", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    await c.env.DB.prepare("UPDATE users SET onboarding_done = 1, updated_at = ? WHERE id = ?")
      .bind(nowUtcIso(), user.id)
      .run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Reusable Artist Tracks Library & Upload
  // ---------------------------------------------------------------------------
  app.get("/api/tracks", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const rows = await c.env.DB.prepare(
      `SELECT * FROM artist_tracks WHERE user_id = ? AND is_sandbox = 0 ORDER BY created_at DESC LIMIT 50`
    )
      .bind(user.id)
      .all<Record<string, unknown>>();
    return c.json({
      tracks: rows.results.map(trackDTO),
    });
  });

  app.post("/api/tracks/save", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized", message: "Войди через Telegram" }, 401);
    return saveTrack(c.req.raw, c.env, user.id);
  });

  app.post("/api/tracks", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(80),
        artistName: z.string().trim().min(1).max(50).optional(),
        genre: z.string().trim().min(1).max(32).default("Electronic"),
        bpm: z.number().int().min(40).max(240).nullable().optional(),
        isPublicDemo: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

    const settings = await getGameSettings(c.env);
    const id = newId("trk");
    const now = nowUtcIso();
    await c.env.DB.prepare(
      `INSERT INTO artist_tracks (
         id, user_id, artist_name, title, genre, bpm, clean_status, moderation_status, is_public_demo, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'empty', ?, ?, ?, ?)`
    )
      .bind(
        id,
        user.id,
        parsed.data.artistName || user.displayName,
        parsed.data.title,
        parsed.data.genre,
        parsed.data.bpm ?? null,
        settings.moderationMode === "manual" ? "pending" : "draft",
        parsed.data.isPublicDemo ? 1 : 0,
        now,
        now
      )
      .run();
    return c.json({ ok: true, id });
  });

  app.post("/api/media/track-upload", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: "invalid_form" }, 400);

    const trackId = String(form.get("trackId") || "");
    const kind = String(form.get("kind") || "preview"); // preview | source | cover
    const file = form.get("file");
    if (!trackId || !(file instanceof File)) {
      return c.json({ error: "missing_file_or_track" }, 400);
    }

    const trk = await c.env.DB.prepare("SELECT id, user_id FROM artist_tracks WHERE id = ?")
      .bind(trackId)
      .first<{ id: string; user_id: string }>();
    if (!trk || (trk.user_id !== user.id && !isHostOrAdmin(user.role))) {
      return c.json({ error: "forbidden" }, 403);
    }

    if (await trackLocked(c.env, trackId)) return c.json({ error: "track_locked", message: "Демка уже участвует в баттле или поиске" }, 409);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const now = nowUtcIso();
    const settings = await getGameSettings(c.env);

    if (kind === "cover") {
      if (bytes.length > 5 * 1024 * 1024) return c.json({ error: "file_too_large" }, 413);
      const fmt = detectImageFormat(bytes);
      if (!fmt || fmt === "svg") return c.json({ error: "invalid_image_format" }, 400);
      const key = `covers/${newId("demo")}.${fmt}`;
      await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(fmt) } });
      await c.env.DB.prepare("UPDATE artist_tracks SET cover_key = ?, updated_at = ? WHERE id = ?").bind(key, now, trackId).run();
      return c.json({ ok: true, coverUrl: `/media/cover/${key.slice(7)}` });
    }

    const maxBytes = kind === "source" ? 25 * 1024 * 1024 : 12 * 1024 * 1024;
    if (bytes.length > maxBytes) return c.json({ error: "file_too_large" }, 413);
    const fmt = detectAudioFormat(bytes);
    if (!fmt) return c.json({ error: "invalid_audio_format", message: "Поддерживаются MP3, WAV, FLAC, M4A" }, 400);

    const peaksRaw = String(form.get("peaksJson") || "[]");
    const durationSec = Math.max(0, Math.min(600, Number(form.get("durationSec") || 15)));
    const startSec = Math.max(0, Number(form.get("startSec") || 0));
    const endSec = Math.max(startSec, Number(form.get("endSec") || durationSec));

    if (kind === "preview") {
      const cleanOk = fmt === "wav" ? isWavMetadataClean(bytes) : true;
      const key = `previews/trk_${trackId}.${fmt}`;
      await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(fmt) } });
      const nextMod = settings.moderationMode === "manual" ? "pending" : "approved";
      await c.env.DB.prepare(
        `UPDATE artist_tracks
         SET preview_key = ?, peaks_json = ?, duration_sec = ?, start_sec = ?, end_sec = ?,
             clean_status = ?, moderation_status = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(key, peaksRaw, durationSec, startSec, endSec, cleanOk ? "clean" : "uploaded", nextMod, now, trackId)
        .run();
      return c.json({ ok: true, cleanStatus: cleanOk ? "clean" : "uploaded", moderationStatus: nextMod });
    }

    const key = `sources/trk_${trackId}.${fmt}`;
    await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: mimeForFormat(fmt) } });
    await c.env.DB.prepare(
      `UPDATE artist_tracks SET source_key = ?, source_mime = ?, source_size = ?, updated_at = ? WHERE id = ?`
    )
      .bind(key, mimeForFormat(fmt), bytes.length, now, trackId)
      .run();
    return c.json({ ok: true, format: fmt });
  });

  app.patch("/api/tracks/:id", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const id = c.req.param("id");
    const trk = await c.env.DB.prepare("SELECT user_id FROM artist_tracks WHERE id = ?").bind(id).first<{ user_id: string }>();
    if (!trk || (trk.user_id !== user.id && !isHostOrAdmin(user.role))) return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(80).optional(),
        genre: z.string().trim().min(1).max(32).optional(),
        isPublicDemo: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    // During a battle the owner can remove a demo from the public
    // catalog, but cannot publish it or modify the competing track.
    const hideOnly = trk.user_id === user.id && parsed.data.isPublicDemo === false &&
      parsed.data.title === undefined && parsed.data.genre === undefined;
    if (!hideOnly && await trackLocked(c.env, id)) {
      return c.json({ error: "track_locked", message: "Демка участвует в баттле, вызове или поиске. Попробуй после завершения." }, 409);
    }
    const updated = await c.env.DB.prepare(
      `UPDATE artist_tracks SET title = COALESCE(?, title), genre = COALESCE(?, genre), is_public_demo = COALESCE(?, is_public_demo), updated_at = ? WHERE id = ? AND user_id = ?`
    )
      .bind(
        parsed.data.title ?? null,
        parsed.data.genre ?? null,
        parsed.data.isPublicDemo === undefined ? null : parsed.data.isPublicDemo ? 1 : 0,
        nowUtcIso(),
        id,
        trk.user_id
      )
      .run();
    if (!updated.meta.changes) return c.json({ error: "track_not_found", message: "Демка не найдена" }, 404);
    return c.json({ ok: true });
  });

  app.delete("/api/tracks/:id", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const id = c.req.param("id");
    const trk = await c.env.DB.prepare("SELECT user_id, is_public_demo FROM artist_tracks WHERE id = ?").bind(id).first<{ user_id: string; is_public_demo: number }>();
    if (!trk || (trk.user_id !== user.id && !isHostOrAdmin(user.role))) return c.json({ error: "forbidden" }, 403);
    if (await trackLocked(c.env, id)) return c.json({ error: "track_locked", message: "Демка участвует в баттле, вызове или поиске" }, 409);
    const history = await c.env.DB.prepare("SELECT 1 FROM matches WHERE track_a_id=? OR track_b_id=? LIMIT 1").bind(id,id).first();
    if (history) return c.json({
      error: "track_history",
      message: trk.is_public_demo
        ? "Демка нужна для истории баттлов. Чтобы убрать её из профиля, нажми «Скрыть из профиля» на карточке демки."
        : "Демка уже скрыта из публичного профиля. Она останется у тебя и в истории баттлов.",
    }, 409);
    await c.env.DB.prepare("DELETE FROM artist_tracks WHERE id = ?").bind(id).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Automated Matchmaking Queue
  // ---------------------------------------------------------------------------
  app.post("/api/matchmaking/join", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized", message: "Войдите через Telegram" }, 401);
    const parsed = z
      .object({
        trackId: z.string().min(1),
        gameMode: z.enum(["quick_battle", "ranked_battle", "blind_listening", "king_of_arena", "producer_challenge"]).default("quick_battle"),
        durationHours: z.number().refine((v) => [1, 6, 12, 24, 48].includes(v)).default(24),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

    const settings = await getGameSettings(c.env);
    if (settings.competitionsPaused) {
      return c.json({ error: "competitions_paused", message: "Соревнования временно на паузе" }, 503);
    }

    const trk = await c.env.DB.prepare(
      "SELECT id, user_id, genre, preview_key, clean_status, moderation_status FROM artist_tracks WHERE id = ? AND user_id = ?"
    )
      .bind(parsed.data.trackId, user.id)
      .first<{ id: string; user_id: string; genre: string; preview_key: string | null; clean_status: string; moderation_status: string }>();
    if (!trk) return c.json({ error: "track_not_found", message: "Трек не найден" }, 404);
    if (!trk.preview_key || trk.clean_status !== "clean") {
      return c.json({ error: "track_audio_missing", message: "Загрузите аудиофрагмент перед поиском соперника" }, 400);
    }
    if (trk.moderation_status === "rejected") {
      return c.json({ error: "track_rejected", message: "Трек отклонён модерацией" }, 403);
    }
    if (trk.moderation_status !== "approved") {
      return c.json({ error: "track_pending_moderation", message: "Трек ожидает одобрения модератора" }, 409);
    }

    const existing = await c.env.DB.prepare(
      "SELECT id, track_id FROM matchmaking_queue WHERE user_id = ? AND status = 'searching' AND game_mode = ? LIMIT 1"
    )
      .bind(user.id, parsed.data.gameMode)
      .first<{ id: string; track_id: string }>();
    if (existing && existing.track_id !== parsed.data.trackId) {
      return c.json({ error: "already_searching", message: "В этом режиме уже ищем соперника для другой демки. Сначала отмени поиск на главной." }, 409);
    }
    const now = nowUtcIso();
    const queueId = existing?.id ?? newId("q");
    if (!existing) {
      await c.env.DB.prepare(
        `INSERT INTO matchmaking_queue (id, user_id, track_id, game_mode, genre, duration_hours, mmr_snapshot, xp_snapshot, status, is_sandbox, joined_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'searching', 0, ?, ?)`
      )
        .bind(queueId, user.id, trk.id, parsed.data.gameMode, trk.genre, parsed.data.durationHours, user.mmr, user.xp, now, now)
        .run();
    }

    const ipHash = await getIpHash(c.req.raw, c.env);
    await activateReferralIfEligible(c.env, user.id, ipHash);
    if (!existing) {
      await recordEngagementEvent(c.env, {
        userId: user.id,
        eventType: "queue_join",
        mode: parsed.data.gameMode,
        meta: { trackId: trk.id, genre: trk.genre },
      });
    }

    const baseUrl = getBaseUrl(c.req.url, c.env);
    let sweepWaitingReasons: Record<string, number> = {};
    if (parsed.data.gameMode === "king_of_arena") {
      await autoLaunchKingDefenseIfIdle(c.env, baseUrl);
    } else {
      const sweep = await runMatchmakingSweep(c.env, { baseUrl });
      sweepWaitingReasons = sweep.waitingReasons;
    }

    const fresh = await c.env.DB.prepare("SELECT status, matched_match_id, joined_at FROM matchmaking_queue WHERE id = ?")
      .bind(queueId)
      .first<{ status: string; matched_match_id: string | null; joined_at: string }>();

    if (fresh?.status === "matched" && fresh.matched_match_id) {
      return c.json({ ok: true, status: "matched", queueId, matchId: fresh.matched_match_id });
    }

    const posRow = await c.env.DB.prepare(
      "SELECT COUNT(DISTINCT user_id) AS c FROM matchmaking_queue WHERE game_mode = ? AND status = 'searching' AND is_sandbox = 0"
    )
      .bind(parsed.data.gameMode)
      .first<{ c: number }>();

    const eng = await getEngagementSettings(c.env);
    const waitSec = fresh?.joined_at ? Math.max(0, Math.round((Date.now() - Date.parse(fresh.joined_at)) / 1000)) : 0;
    const stage = getMatchmakingStage(waitSec, eng);
    const uniqueParticipants = Math.max(1, Number(posRow?.c ?? 1));
    await scheduleMatchmakingAlarmIfNeeded(c.env);

    return c.json({
      ok: true,
      status: "searching",
      queueId,
      matchId: null,
      queuePosition: uniqueParticipants,
      uniqueParticipants,
      includesSelf: true,
      waitSec,
      stage,
      freeGenre: eng.freeGenreDefault,
      waitingReasons: sweepWaitingReasons,
    });
  });

  app.get("/api/matchmaking/status", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ entries: [] });
    const queueIdFilter = c.req.query("queueId") || null;
    const eng = await getEngagementSettings(c.env);

    const rows = queueIdFilter
      ? await c.env.DB.prepare(
          `SELECT q.*, t.title AS track_title, m.status AS match_status
           FROM matchmaking_queue q
           LEFT JOIN artist_tracks t ON t.id = q.track_id
           LEFT JOIN matches m ON m.id = q.matched_match_id
           WHERE q.user_id = ? AND q.id = ?
           LIMIT 1`
        )
          .bind(user.id, queueIdFilter)
          .all<Record<string, unknown>>()
      : await c.env.DB.prepare(
          `SELECT q.*, t.title AS track_title, m.status AS match_status
           FROM matchmaking_queue q
           LEFT JOIN artist_tracks t ON t.id = q.track_id
           LEFT JOIN matches m ON m.id = q.matched_match_id
           WHERE q.user_id = ? AND q.status IN ('searching','matched')
           ORDER BY q.joined_at DESC LIMIT 10`
        )
          .bind(user.id)
          .all<Record<string, unknown>>();

    const modeCountsRows = await c.env.DB.prepare(
      "SELECT game_mode, COUNT(DISTINCT user_id) AS c FROM matchmaking_queue WHERE status = 'searching' AND is_sandbox = 0 GROUP BY game_mode"
    ).all<{ game_mode: string; c: number }>();
    const modeCounts = new Map(modeCountsRows.results.map((r) => [r.game_mode, Number(r.c)]));
    const nowMs = Date.now();

    return c.json({
      entries: rows.results.map((r) => {
        const gameMode = String(r.game_mode) as GameMode;
        const joinedAt = String(r.joined_at);
        const waitSec = Math.max(0, Math.round((nowMs - Date.parse(joinedAt)) / 1000));
        const matchStatus = r.match_status ? String(r.match_status) : null;
        const activeMatch = Boolean(
          r.status === "matched" &&
          r.matched_match_id &&
          matchStatus &&
          !["closed", "revealed"].includes(matchStatus)
        );
        return {
          id: String(r.id),
          userId: String(r.user_id),
          trackId: String(r.track_id),
          trackTitle: String(r.track_title || ""),
          gameMode,
          genre: String(r.genre || ""),
          durationHours: Number(r.duration_hours || 24),
          mmrSnapshot: Number(r.mmr_snapshot || 1000),
          status: String(r.status),
          matchedMatchId: r.matched_match_id ? String(r.matched_match_id) : null,
          matchStatus,
          activeMatch,
          uniqueParticipants: modeCounts.get(gameMode) ?? 0,
          includesSelf: r.status === "searching",
          waitSec,
          stage: getMatchmakingStage(waitSec, eng),
          joinedAt,
        };
      }),
    });
  });

  app.post("/api/matchmaking/cancel", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z.object({ queueId: z.string().optional() }).safeParse(await c.req.json().catch(() => ({})));
    const qid = parsed.success ? parsed.data.queueId : undefined;
    const now = nowUtcIso();
    let cancelledMode: string | null = null;
    if (qid) {
      const existing = await c.env.DB.prepare("SELECT game_mode FROM matchmaking_queue WHERE id = ? AND user_id = ?")
        .bind(qid, user.id)
        .first<{ game_mode: string }>();
      cancelledMode = existing?.game_mode ?? null;
      await c.env.DB.prepare("UPDATE matchmaking_queue SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'searching'")
        .bind(now, qid, user.id)
        .run();
    } else {
      await c.env.DB.prepare("UPDATE matchmaking_queue SET status = 'cancelled', updated_at = ? WHERE user_id = ? AND status = 'searching'")
        .bind(now, user.id)
        .run();
    }
    await recordEngagementEvent(c.env, {
      userId: user.id,
      eventType: "queue_cancel",
      mode: cancelledMode,
    });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Friend Battle Invites
  // ---------------------------------------------------------------------------
  app.post("/api/friend-battle/create", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z
      .object({
        trackId: z.string().min(1),
        targetUserId: z.string().nullable().optional(),
        durationHours: z.number().optional(),
        isBlind: z.boolean().optional(),
        message: z.string().max(200).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await createFriendChallenge(c.env, {
      challengerUserId: user.id,
      challengerTrackId: parsed.data.trackId,
      targetUserId: parsed.data.targetUserId,
      durationHours: parsed.data.durationHours,
      isBlind: parsed.data.isBlind,
      message: parsed.data.message,
      baseUrl: getBaseUrl(c.req.url, c.env),
    });
    if (!res.ok) return c.json({ error: res.error }, 400);
    return c.json(res);
  });

  app.get("/api/friend-battle/:code", async (c) => {
    const code = c.req.param("code").toUpperCase();
    const row = await c.env.DB.prepare(
      `SELECT fc.*, u.display_name AS challenger_name, u.avatar_url AS challenger_avatar, u.mmr AS challenger_mmr,
              t.title AS track_title, t.genre AS track_genre, t.cover_key AS track_cover
       FROM friend_challenges fc
       JOIN users u ON u.id = fc.challenger_user_id
       JOIN artist_tracks t ON t.id = fc.challenger_track_id
       WHERE fc.code = ?`
    )
      .bind(code)
      .first<Record<string, unknown>>();
    if (!row) return c.json({ error: "challenge_not_found" }, 404);
    const isBlind = Number(row.is_blind) === 1;
    return c.json({
      id: String(row.id),
      code: String(row.code),
      challengerUserId: String(row.challenger_user_id),
      challengerName: String(row.challenger_name),
      challengerAvatar: row.challenger_avatar ? String(row.challenger_avatar) : null,
      challengerMmr: Number(row.challenger_mmr || 1000),
      trackTitle: isBlind ? "Слепой трек" : String(row.track_title),
      trackGenre: String(row.track_genre),
      coverUrl: !isBlind && row.track_cover ? `/media/cover/${String(row.track_cover).replace(/^covers\//, "")}` : null,
      durationHours: Number(row.duration_hours),
      isBlind,
      message: String(row.message || ""),
      status: String(row.status),
      matchId: row.match_id ? String(row.match_id) : null,
      expiresAt: String(row.expires_at),
    });
  });

  app.post("/api/friend-battle/:code/accept", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z.object({ trackId: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await acceptFriendChallenge(c.env, c.req.param("code"), user.id, parsed.data.trackId, getBaseUrl(c.req.url, c.env));
    if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 403 | 404 | 409 | 410);
    return c.json(res);
  });

  // ---------------------------------------------------------------------------
  // Automated Tournaments Registration
  // ---------------------------------------------------------------------------
  app.post("/api/tournaments/:eventId/register", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z.object({ trackId: z.string().min(1), rightsConfirmed: z.literal(true) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await registerForTournament(c.env, c.req.param("eventId"), user.id, parsed.data.trackId, getBaseUrl(c.req.url, c.env));
    if (!res.ok) {
      const message = res.error === "already_registered" ? "Ты уже зарегистрирован в этом турнире" :
        res.error === "track_not_ready" ? "Демка ещё не готова к баттлу" : "Регистрация закрыта или места закончились";
      return c.json({ error: res.error, message }, res.status as 400 | 404 | 409);
    }
    return c.json(res);
  });

  // ---------------------------------------------------------------------------
  // Musical Reactions
  // ---------------------------------------------------------------------------
  app.post("/api/matches/:matchId/react", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const matchId = c.req.param("matchId");
    const parsed = z
      .object({
        side: z.enum(["A", "B"]),
        reaction: z.enum(["fire", "diamond", "bolt", "headphones", "crown"] as [ReactionType, ...ReactionType[]]),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

    const allowed = await checkRateLimit(c.env, `react:${user.id}:${matchId}`, 25, 30_000);
    if (!allowed) return c.json({ error: "rate_limited" }, 429);

    const match = await c.env.DB.prepare("SELECT event_id, is_auto, is_sandbox FROM matches WHERE id = ?")
      .bind(matchId)
      .first<{ event_id: string; is_auto: number; is_sandbox: number }>();
    if (!match) return c.json({ error: "match_not_found" }, 404);

    const exists = await c.env.DB.prepare(
      "SELECT id FROM match_reactions WHERE match_id = ? AND user_id = ? AND side = ? AND reaction = ?"
    )
      .bind(matchId, user.id, parsed.data.side, parsed.data.reaction)
      .first<{ id: string }>();

    if (exists) {
      await c.env.DB.prepare("DELETE FROM match_reactions WHERE id = ?").bind(exists.id).run();
    } else {
      await c.env.DB.prepare(
        "INSERT OR IGNORE INTO match_reactions (id, match_id, user_id, side, reaction, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(newId("rx"), matchId, user.id, parsed.data.side, parsed.data.reaction, nowUtcIso())
        .run();
      if (match.is_sandbox !== 1) {
        await recordQuestProgress(c.env, user.id, "react", 1);
      }
    }

    const rows = await c.env.DB.prepare(
      "SELECT side, reaction, COUNT(*) AS cnt FROM match_reactions WHERE match_id = ? GROUP BY side, reaction"
    )
      .bind(matchId)
      .all<{ side: "A" | "B"; reaction: string; cnt: number }>();
    const counts: { A: Record<string, number>; B: Record<string, number> } = { A: {}, B: {} };
    for (const r of rows.results) counts[r.side][r.reaction] = r.cnt;

    const mine = await c.env.DB.prepare("SELECT side, reaction FROM match_reactions WHERE match_id = ? AND user_id = ?")
      .bind(matchId, user.id)
      .all<{ side: "A" | "B"; reaction: string }>();

    try {
      const stub = match.is_auto === 1 ? c.env.LIVE_ROOM.getByName(`match:${matchId}`) : c.env.LIVE_ROOM.getByName(`event:${match.event_id}`);
      await stub.broadcastReaction(matchId, counts);
    } catch {
      // non-fatal
    }

    return c.json({ ok: true, reactions: { ...counts, myReactions: mine.results.map((r) => `${r.side}:${r.reaction}`) } });
  });

  // ---------------------------------------------------------------------------
  // Poster Engine API
  // ---------------------------------------------------------------------------
  app.post("/api/posters/generate", async (c) => {
    const user = c.get("user");
    const parsed = z
      .object({
        kind: z.enum(["vs_square", "vs_story", "vs_banner", "vote_me", "winner", "results", "rank_up", "king", "bracket"] as [PosterKind, ...PosterKind[]]),
        template: z.enum(["nebula_chrome", "obsidian_gold", "cyber_pulse"] as [PosterTemplate, ...PosterTemplate[]]).default("nebula_chrome"),
        matchId: z.string().optional(),
        eventId: z.string().optional(),
        userId: z.string().optional(),
        side: z.enum(["A", "B"]).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);

    const poster = await generatePoster(c.env, {
      ...parsed.data,
      userId: parsed.data.userId || user?.id,
      baseUrl: getBaseUrl(c.req.url, c.env),
    });

    if (user) {
      await recordQuestProgress(c.env, user.id, "generate_poster", 1);
    }

    return c.json({ ok: true, poster });
  });

  app.get("/api/posters/entity/:kind/:entityId", async (c) => {
    const kind = c.req.param("kind");
    const entityId = c.req.param("entityId");
    const rows = await c.env.DB.prepare(
      `SELECT * FROM posters WHERE kind = ? AND (match_id = ? OR event_id = ? OR user_id = ?) ORDER BY created_at DESC LIMIT 10`
    )
      .bind(kind, entityId, entityId, entityId)
      .all<Record<string, unknown>>();
    return c.json({
      posters: rows.results.map((r) => ({
        id: String(r.id),
        kind: String(r.kind) as PosterKind,
        template: String(r.template) as PosterTemplate,
        format: String(r.format),
        matchId: r.match_id ? String(r.match_id) : null,
        eventId: r.event_id ? String(r.event_id) : null,
        userId: r.user_id ? String(r.user_id) : null,
        side: r.side ? (String(r.side) as "A" | "B") : null,
        svgUrl: `/media/poster/${String(r.id)}.svg`,
        pngUrl: `/media/poster/${String(r.id)}.png`,
        shareUrl: String(r.share_url),
        createdAt: String(r.created_at),
      })),
    });
  });

  // Only the server rasterizes shared posters. Retired clients must not overwrite them.
  app.post("/api/posters/:posterId/upload-png", c => c.json({ error:"server_rendered" }, 410));

  app.post("/api/posters/:posterId/send-telegram", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const posterId = c.req.param("posterId");
    const pst = await c.env.DB.prepare("SELECT id, kind, share_url, match_id FROM posters WHERE id = ?")
      .bind(posterId)
      .first<{ id: string; kind: string; share_url: string; match_id: string | null }>();
    if (!pst) return c.json({ error: "poster_not_found" }, 404);

    const sent = await dispatchGameNotification(c.env, {
      userId: user.id,
      kind: "battle_started",
      requestedPoster: true,
      title: "Твой постер готов",
      body: `Ссылка на баттл для друзей\n${pst.share_url}`,
      actionUrl: pst.match_id ? `/match/${pst.match_id}` : "/",
      actionLabel: "Открыть в арене",
      posterId: pst.id,
    });
    if (!sent.ok || sent.skipped) return c.json({
      error: "poster_delivery_failed", message: "Telegram не принял постер. Скачай PNG или попробуй ещё раз."
    }, 502);
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Viral Referrals
  // ---------------------------------------------------------------------------
  app.post("/api/referrals/click", async (c) => {
    const parsed = z
      .object({
        refCode: z.string().trim().min(2).max(40),
        targetKind: z.string().max(32).optional(),
        targetId: z.string().max(80).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const inviter = await c.env.DB.prepare("SELECT id FROM users WHERE ref_code = ?").bind(parsed.data.refCode).first<{ id: string }>();
    const ipHash = await getIpHash(c.req.raw, c.env);
    await c.env.DB.prepare(
      `INSERT INTO referral_clicks (id, ref_code, inviter_user_id, target_kind, target_id, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(newId("rclk"), parsed.data.refCode, inviter?.id ?? null, parsed.data.targetKind || "arena", parsed.data.targetId ?? null, ipHash, nowUtcIso())
      .run();
    return c.json({ ok: true });
  });

  app.get("/api/referrals/me", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const botHandle = "cxrner_arenabot";
    const [clicksRow, refsRows] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM referral_clicks WHERE ref_code = ?").bind(user.refCode).first<{ c: number }>(),
      c.env.DB.prepare(
        `SELECT r.id, r.status, r.created_at, r.activated_at, u.display_name, u.avatar_url
         FROM referrals r JOIN users u ON u.id = r.invitee_user_id
         WHERE r.inviter_user_id = ? ORDER BY r.created_at DESC LIMIT 30`
      )
        .bind(user.id)
        .all<{ id: string; status: string; created_at: string; activated_at: string | null; display_name: string; avatar_url: string | null }>(),
    ]);
    const active = refsRows.results.filter((r) => r.status === "active").length;
    const pending = refsRows.results.filter((r) => r.status === "pending").length;
    return c.json({
      refCode: user.refCode,
      inviteUrl: `https://t.me/${botHandle}?startapp=ref_${user.refCode}`,
      clicks: clicksRow?.c ?? 0,
      invitedTotal: refsRows.results.length,
      activeCount: active,
      pendingCount: pending,
      referrals: refsRows.results,
    });
  });

  // ---------------------------------------------------------------------------
  // In-App Notifications Inbox
  // ---------------------------------------------------------------------------
  app.get("/api/notifications", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ notifications: [], unreadCount: 0 });
    const rows = await c.env.DB.prepare(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40`
    )
      .bind(user.id)
      .all<Record<string, unknown>>();
    const unreadRow = await c.env.DB.prepare(
      "SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0"
    )
      .bind(user.id)
      .first<{ c: number }>();
    return c.json({
      notifications: rows.results.map((r) => ({
        id: String(r.id),
        kind: String(r.kind),
        title: String(r.title),
        // Strip only the old generated deadline from existing duel notices.
        body: r.kind === "opponent_found"
          ? String(r.body).replace(/\n\nГолосование до [^\n]+ по Бишкеку$/, "")
          : String(r.body),
        actionUrl: r.action_url ? String(r.action_url) : null,
        posterId: r.poster_id ? String(r.poster_id) : null,
        isRead: Number(r.is_read) === 1,
        createdAt: String(r.created_at),
      })),
      unreadCount: unreadRow?.c ?? 0,
    });
  });

  app.post("/api/notifications/read", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const parsed = z.object({ id: z.string().optional() }).safeParse(await c.req.json().catch(() => ({})));
    const id = parsed.success ? parsed.data.id : undefined;
    if (id) {
      await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?").bind(id, user.id).run();
    } else {
      await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").bind(user.id).run();
    }
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Social: Follow, Community Feed & Artists Directory
  // ---------------------------------------------------------------------------
  app.post("/api/follow/:userId", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const targetId = c.req.param("userId");
    if (targetId === user.id) return c.json({ error: "cannot_follow_self" }, 400);

    const exists = await c.env.DB.prepare("SELECT 1 FROM follows WHERE follower_user_id = ? AND following_user_id = ?")
      .bind(user.id, targetId)
      .first();
    if (exists) {
      await c.env.DB.prepare("DELETE FROM follows WHERE follower_user_id = ? AND following_user_id = ?").bind(user.id, targetId).run();
      return c.json({ ok: true, following: false });
    }
    await c.env.DB.prepare("INSERT OR IGNORE INTO follows (follower_user_id, following_user_id, created_at) VALUES (?, ?, ?)")
      .bind(user.id, targetId, nowUtcIso())
      .run();
    await dispatchGameNotification(c.env, {
      userId: targetId,
      kind: "collab_invite",
      title: `Новый подписчик: ${user.displayName}`,
      body: "Загляни в профиль и брось вызов на баттл!",
      actionUrl: `/u/${user.id}`,
      actionLabel: "Открыть профиль",
      dedupKey: `flw:${user.id}:${targetId}`,
    });
    return c.json({ ok: true, following: true });
  });

  app.get("/api/community/feed", async (c) => {
    const rows = await c.env.DB.prepare(
      `SELECT * FROM activity_feed WHERE is_sandbox = 0 ORDER BY created_at DESC LIMIT 40`
    ).all<Record<string, unknown>>();
    return c.json({
      feed: rows.results.map((r) => ({
        id: String(r.id),
        kind: String(r.kind),
        actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
        actorName: r.actor_name ? String(r.actor_name) : null,
        actorAvatar: r.actor_avatar ? String(r.actor_avatar) : null,
        targetUserId: r.target_user_id ? String(r.target_user_id) : null,
        targetName: r.target_name ? String(r.target_name) : null,
        matchId: r.match_id ? String(r.match_id) : null,
        eventId: r.event_id ? String(r.event_id) : null,
        title: String(r.title),
        subtitle: String(r.subtitle || ""),
        meta: (() => { try { return JSON.parse(String(r.meta_json || "{}")) as Record<string, unknown>; } catch { return {}; } })(),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.get("/api/community/artists", async (c) => {
    const q = (c.req.query("q") || "").trim().toLowerCase();
    const genre = (c.req.query("genre") || "").trim().toLowerCase();
    const collabOnly = c.req.query("collab") === "1";
    const me = c.get("user");

    const rows = await c.env.DB.prepare(
      `SELECT u.id, u.display_name, u.username, u.role, u.avatar_url, u.bio, u.genres_json, u.roles_json,
              u.collab_open, u.xp, u.wins, u.losses, u.mmr, u.win_streak, u.equipped_frame, u.equipped_title,
              (SELECT COUNT(*) FROM follows f WHERE f.following_user_id = u.id) AS followers_count,
              (SELECT t.id FROM artist_tracks t WHERE t.user_id = u.id AND ${publicTrack} ORDER BY t.created_at DESC LIMIT 1) AS demo_track_id,
              (SELECT t.title FROM artist_tracks t WHERE t.user_id = u.id AND ${publicTrack} ORDER BY t.created_at DESC LIMIT 1) AS demo_track_title
       FROM users u
       WHERE u.is_sandbox = 0
       ORDER BY u.mmr DESC, u.wins DESC, u.xp DESC
       LIMIT 100`
    ).all<Record<string, unknown>>();

    const followingSet = new Set<string>();
    if (me) {
      const fRows = await c.env.DB.prepare("SELECT following_user_id FROM follows WHERE follower_user_id = ?")
        .bind(me.id)
        .all<{ following_user_id: string }>();
      for (const r of fRows.results) followingSet.add(r.following_user_id);
    }

    const artists = rows.results
      .map((r) => {
        const genres = (() => { try { return JSON.parse(String(r.genres_json || "[]")) as string[]; } catch { return []; } })();
        const rolesList = (() => { try { return JSON.parse(String(r.roles_json || "[]")) as string[]; } catch { return []; } })();
        const mmr = Number(r.mmr ?? 1000);
        const xp = Number(r.xp ?? 0);
        return {
          id: String(r.id),
          displayName: String(r.display_name),
          username: r.username ? String(r.username) : null,
          role: String(r.role),
          avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
          bio: String(r.bio || ""),
          genres,
          rolesList,
          collabOpen: Number(r.collab_open) === 1,
          xp,
          wins: Number(r.wins || 0),
          losses: Number(r.losses || 0),
          mmr,
          division: computeDivision(mmr),
          rank: computeRank(xp),
          winStreak: Number(r.win_streak || 0),
          equippedFrame: String(r.equipped_frame || "default"),
          equippedTitle: String(r.equipped_title || "Игрок арены"),
          followersCount: Number(r.followers_count || 0),
          isFollowing: followingSet.has(String(r.id)),
          publicDemo: r.demo_track_id ? { id: String(r.demo_track_id), title: String(r.demo_track_title || "Демо"), previewUrl: `/media/track/${String(r.demo_track_id)}` } : null,
        };
      })
      .filter((a) => {
        if (collabOnly && !a.collabOpen) return false;
        if (q && !`${a.displayName} ${a.username || ""} ${a.bio} ${a.genres.join(" ")}`.toLowerCase().includes(q)) return false;
        if (genre && genre !== "all" && !a.genres.some((g) => g.toLowerCase().includes(genre))) return false;
        return true;
      });

    return c.json({ artists });
  });

  app.get("/api/users/:userId/public-extras", async (c) => {
    const targetId = c.req.param("userId");
    const me = c.get("user");
    const [followers, following, isFollowingRow, demos, userRow] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM follows WHERE following_user_id = ?").bind(targetId).first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM follows WHERE follower_user_id = ?").bind(targetId).first<{ c: number }>(),
      me ? c.env.DB.prepare("SELECT 1 FROM follows WHERE follower_user_id = ? AND following_user_id = ?").bind(me.id, targetId).first() : Promise.resolve(null),
      c.env.DB.prepare(
        `SELECT id, title, genre, duration_sec, cover_key, wins_count, battles_count
         FROM artist_tracks t WHERE t.user_id = ? AND ${publicTrack} ORDER BY t.created_at DESC LIMIT 12`
      )
        .bind(targetId)
        .all<Record<string, unknown>>(),
      c.env.DB.prepare(
        `SELECT mmr, peak_mmr, losses, draws, win_streak, best_streak, equipped_frame, equipped_banner, equipped_vinyl, equipped_title
         FROM users WHERE id = ?`
      )
        .bind(targetId)
        .first<Record<string, unknown>>(),
    ]);

    const mmr = Number(userRow?.mmr ?? 1000);
    return c.json({
      followersCount: followers?.c ?? 0,
      followingCount: following?.c ?? 0,
      isFollowing: Boolean(isFollowingRow),
      mmr,
      peakMmr: Number(userRow?.peak_mmr ?? mmr),
      division: computeDivision(mmr),
      losses: Number(userRow?.losses ?? 0),
      draws: Number(userRow?.draws ?? 0),
      winStreak: Number(userRow?.win_streak ?? 0),
      bestStreak: Number(userRow?.best_streak ?? 0),
      equippedFrame: String(userRow?.equipped_frame || "default"),
      equippedBanner: String(userRow?.equipped_banner || "nebula"),
      equippedVinyl: String(userRow?.equipped_vinyl || "ultraviolet"),
      equippedTitle: String(userRow?.equipped_title || "Игрок арены"),
      publicDemos: demos.results.map((d) => ({
        id: String(d.id),
        title: String(d.title),
        genre: String(d.genre),
        durationSec: Number(d.duration_sec || 0),
        coverUrl: d.cover_key ? `/media/cover/${String(d.cover_key).replace(/^covers\//, "")}` : null,
        previewUrl: `/media/track/${String(d.id)}`,
        winsCount: Number(d.wins_count || 0),
        battlesCount: Number(d.battles_count || 0),
      })),
    });
  });

  // ---------------------------------------------------------------------------
  // Quests & Cosmetics
  // ---------------------------------------------------------------------------
  app.get("/api/quests", async (c) => {
    const user = c.get("user");
    if (!user) {
      const base = await c.env.DB.prepare(
        `SELECT * FROM quests WHERE active = 1 ORDER BY CASE scope WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, sort_order`
      ).all<Record<string, unknown>>();
      return c.json({
        quests: base.results.map((q) => ({
          id: String(q.id),
          scope: String(q.scope),
          code: String(q.code),
          title: String(q.title),
          description: String(q.description),
          actionType: String(q.action_type),
          targetCount: Number(q.target_count || 1),
          progress: 0,
          rewardXp: Number(q.reward_xp || 0),
          rewardCoins: Number(q.reward_coins || 0),
          completed: false,
          claimed: false,
          periodKey: "preview",
        })),
      });
    }
    const quests = await getUserQuests(c.env, user.id);
    return c.json({ quests });
  });

  app.post("/api/quests/:id/claim", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const res = await claimQuestReward(c.env, user.id, c.req.param("id"));
    if (!res.ok) return c.json({ error: res.error }, res.status as 400 | 404 | 409);
    return c.json(res);
  });

  app.get("/api/cosmetics", async (c) => {
    const user = c.get("user");
    const rows = await c.env.DB.prepare("SELECT * FROM cosmetics WHERE available = 1 ORDER BY category, cost_coins ASC").all<Record<string, unknown>>();
    const owned = new Set<string>();
    if (user) {
      const oRows = await c.env.DB.prepare("SELECT cosmetic_id FROM user_cosmetics WHERE user_id = ?").bind(user.id).all<{ cosmetic_id: string }>();
      for (const r of oRows.results) owned.add(r.cosmetic_id);
    }

    const items: CosmeticDTO[] = rows.results.map((r) => {
      const code = String(r.code);
      const cat = String(r.category) as CosmeticDTO["category"];
      const isFree = r.unlock_rule === "free" || Number(r.cost_coins) === 0;
      const isOwned = isFree || owned.has(String(r.id));
      const isEquipped = user
        ? (cat === "frame" && user.equippedFrame === code) ||
          (cat === "banner" && user.equippedBanner === code) ||
          (cat === "vinyl" && user.equippedVinyl === code) ||
          (cat === "title" && user.equippedTitle === code)
        : false;
      return {
        id: String(r.id),
        category: cat,
        code,
        title: String(r.title),
        description: String(r.description || ""),
        rarity: String(r.rarity) as CosmeticDTO["rarity"],
        costCoins: Number(r.cost_coins || 0),
        owned: isOwned,
        equipped: isEquipped,
        previewMeta: (() => { try { return JSON.parse(String(r.preview_meta_json || "{}")) as Record<string, unknown>; } catch { return {}; } })(),
      };
    });
    return c.json({ cosmetics: items });
  });

  app.post("/api/cosmetics/:id/buy", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const id = c.req.param("id");
    const item = await c.env.DB.prepare("SELECT * FROM cosmetics WHERE id = ? AND available = 1")
      .bind(id)
      .first<{ id: string; title: string; cost_coins: number; code: string; category: string }>();
    if (!item) return c.json({ error: "cosmetic_not_found" }, 404);

    const already = await c.env.DB.prepare("SELECT 1 FROM user_cosmetics WHERE user_id = ? AND cosmetic_id = ?")
      .bind(user.id, item.id)
      .first();
    if (already) return c.json({ ok: true, alreadyOwned: true });

    if (item.cost_coins > 0) {
      const debit = await c.env.DB.prepare(
        "UPDATE users SET coins = coins - ?, updated_at = ? WHERE id = ? AND coins >= ?"
      )
        .bind(item.cost_coins, nowUtcIso(), user.id, item.cost_coins)
        .run();
      if (!debit.meta.changes) {
        return c.json({ error: "insufficient_coins", message: "Недостаточно CX Coins" }, 400);
      }
      await awardXpAndCoins(c.env, user.id, 0, 0, `Косметика: ${item.title}`, `cos_note:${user.id}:${item.id}`);
      await c.env.DB.prepare(
        "INSERT OR IGNORE INTO coin_ledger (id, user_id, delta, reason, ref_key, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(newId("coin"), user.id, -item.cost_coins, `Покупка: ${item.title}`, `cos:${user.id}:${item.id}`, nowUtcIso())
        .run();
    }

    await c.env.DB.prepare("INSERT OR IGNORE INTO user_cosmetics (user_id, cosmetic_id, source, acquired_at) VALUES (?, ?, 'drop', ?)")
      .bind(user.id, item.id, nowUtcIso())
      .run();

    return c.json({ ok: true });
  });

  app.post("/api/cosmetics/:id/equip", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const id = c.req.param("id");
    const item = await c.env.DB.prepare("SELECT * FROM cosmetics WHERE id = ?")
      .bind(id)
      .first<{ id: string; category: string; code: string; cost_coins: number; unlock_rule: string | null }>();
    if (!item) return c.json({ error: "cosmetic_not_found" }, 404);

    const isFree = item.unlock_rule === "free" || item.cost_coins === 0;
    if (!isFree) {
      const owned = await c.env.DB.prepare("SELECT 1 FROM user_cosmetics WHERE user_id = ? AND cosmetic_id = ?")
        .bind(user.id, item.id)
        .first();
      if (!owned) return c.json({ error: "not_owned" }, 403);
    }

    const colMap: Record<string, string> = {
      frame: "equipped_frame",
      banner: "equipped_banner",
      vinyl: "equipped_vinyl",
      title: "equipped_title",
    };
    const col = colMap[item.category];
    if (!col) return c.json({ error: "invalid_category" }, 400);

    await c.env.DB.prepare(`UPDATE users SET ${col} = ?, updated_at = ? WHERE id = ?`)
      .bind(item.code, nowUtcIso(), user.id)
      .run();
    return c.json({ ok: true, category: item.category, code: item.code });
  });

  // ---------------------------------------------------------------------------
  // Admin Control Center 3.0 & Sandbox Mode (strictly host/admin)
  // ---------------------------------------------------------------------------
  app.get("/api/admin/dashboard", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const [users, activeBattles, queue, pendingTracks, tournaments, votes, flags, refClicks, feed, settings, season] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE status IN ('listening','voting') AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM matchmaking_queue WHERE status = 'searching' AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM artist_tracks WHERE moderation_status = 'pending' AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM events WHERE mode = 'tournament' AND is_sandbox = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM match_votes").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM vote_audit_flags WHERE resolved = 0").first<{ c: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS c FROM referral_clicks").first<{ c: number }>(),
      c.env.DB.prepare("SELECT * FROM activity_feed WHERE is_sandbox = 0 ORDER BY created_at DESC LIMIT 12").all<Record<string, unknown>>(),
      getGameSettings(c.env),
      getActiveSeason(c.env),
    ]);
    return c.json({
      kpis: {
        users: users?.c ?? 0,
        activeBattles: activeBattles?.c ?? 0,
        queue: queue?.c ?? 0,
        pendingTracks: pendingTracks?.c ?? 0,
        tournaments: tournaments?.c ?? 0,
        votes: votes?.c ?? 0,
        openFlags: flags?.c ?? 0,
        refClicks: refClicks?.c ?? 0,
      },
      settings,
      season,
      recentEvents: feed.results,
    });
  });

  app.get("/api/admin/settings", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    return c.json({ settings: await getGameSettings(c.env) });
  });

  app.patch("/api/admin/settings", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        autoMatchmakingEnabled: z.boolean().optional(),
        moderationMode: z.enum(["auto_clean", "manual"]).optional(),
        defaultDurationHours: z.number().min(1).max(168).optional(),
        defaultListenThresholdSec: z.number().min(2).max(30).optional(),
        maxInitialMmrGap: z.number().min(50).max(2000).optional(),
        tieRuleDefault: z.enum(["tie", "champion_keeps", "rematch"]).optional(),
        competitionsPaused: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const settings = await updateGameSettings(c.env, parsed.data);
    return c.json({ ok: true, settings });
  });

  app.get("/api/admin/tracks", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const status = c.req.query("status");
    const rows = status
      ? await c.env.DB.prepare("SELECT * FROM artist_tracks WHERE moderation_status = ? AND is_sandbox = 0 ORDER BY created_at DESC LIMIT 80").bind(status).all<Record<string, unknown>>()
      : await c.env.DB.prepare("SELECT * FROM artist_tracks WHERE is_sandbox = 0 ORDER BY created_at DESC LIMIT 80").all<Record<string, unknown>>();
    return c.json({ tracks: rows.results });
  });

  app.post("/api/admin/tracks/:id/moderate", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const id = c.req.param("id");
    const parsed = z
      .object({ status: z.enum(["approved", "rejected", "pending"]), reason: z.string().max(240).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const trk = await c.env.DB.prepare("SELECT user_id, title FROM artist_tracks WHERE id = ?").bind(id).first<{ user_id: string; title: string }>();
    if (!trk) return c.json({ error: "track_not_found" }, 404);
    await c.env.DB.prepare("UPDATE artist_tracks SET moderation_status = ?, moderation_reason = ?, updated_at = ? WHERE id = ?")
      .bind(parsed.data.status, parsed.data.reason ?? null, nowUtcIso(), id)
      .run();
    if (parsed.data.status === "approved") {
      await runMatchmakingSweep(c.env, { baseUrl: getBaseUrl(c.req.url, c.env) });
    }
    await dispatchGameNotification(c.env, {
      userId: trk.user_id,
      kind: "new_challenge",
      title: parsed.data.status === "approved" ? "Трек одобрен!" : "Статус модерации трека",
      body: `Трек «${trk.title}»: ${parsed.data.status === "approved" ? "готов к баттлам." : parsed.data.reason || "нужны правки."}`,
      actionUrl: "/",
    });
    return c.json({ ok: true });
  });

  app.get("/api/admin/votes", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const matchId = c.req.query("matchId");
    const rows = matchId
      ? await c.env.DB.prepare("SELECT id, match_id, voting_round, voter_kind, judge_name, side, created_at FROM match_votes WHERE match_id = ? ORDER BY created_at DESC LIMIT 100").bind(matchId).all<Record<string, unknown>>()
      : await c.env.DB.prepare("SELECT id, match_id, voting_round, voter_kind, judge_name, side, created_at FROM match_votes ORDER BY created_at DESC LIMIT 100").all<Record<string, unknown>>();
    return c.json({ votes: rows.results });
  });

  app.get("/api/admin/flags", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const rows = await c.env.DB.prepare("SELECT * FROM vote_audit_flags ORDER BY resolved ASC, created_at DESC LIMIT 100").all<Record<string, unknown>>();
    return c.json({ flags: rows.results });
  });

  app.post("/api/admin/flags/:id/resolve", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    await c.env.DB.prepare("UPDATE vote_audit_flags SET resolved = 1, resolved_by = ? WHERE id = ?")
      .bind(user.id, c.req.param("id"))
      .run();
    return c.json({ ok: true });
  });

  app.post("/api/admin/events/:id/pause", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z.object({ paused: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    await c.env.DB.prepare("UPDATE events SET is_paused = ?, updated_at = ? WHERE id = ?")
      .bind(parsed.data.paused ? 1 : 0, nowUtcIso(), c.req.param("id"))
      .run();
    return c.json({ ok: true });
  });

  app.post("/api/admin/posters/regenerate", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        matchId: z.string().min(1),
        kind: z.enum(["vs_square", "vs_story", "vs_banner", "winner", "results"] as [PosterKind, ...PosterKind[]]).default("vs_square"),
        template: z.enum(["nebula_chrome", "obsidian_gold", "cyber_pulse"] as [PosterTemplate, ...PosterTemplate[]]).default("nebula_chrome"),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const poster = await generatePoster(c.env, { ...parsed.data, baseUrl: getBaseUrl(c.req.url, c.env) });
    return c.json({ ok: true, poster });
  });

  app.get("/api/admin/seasons", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const rows = await c.env.DB.prepare("SELECT * FROM seasons ORDER BY number DESC").all<Record<string, unknown>>();
    return c.json({ seasons: rows.results });
  });

  app.post("/api/admin/seasons", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        number: z.number().int().min(1),
        title: z.string().trim().min(2).max(60),
        subtitle: z.string().max(120).optional(),
        endsAt: z.string().min(10),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const now = nowUtcIso();
    const id = `season_${String(parsed.data.number).padStart(2, "0")}_${newId("s").slice(-4)}`;
    await c.env.DB.prepare(
      `INSERT INTO seasons (id, slug, number, title, subtitle, status, starts_at, ends_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    )
      .bind(id, `season-${parsed.data.number}-${Date.now()}`, parsed.data.number, parsed.data.title, parsed.data.subtitle || "", now, parsed.data.endsAt, now, now)
      .run();
    return c.json({ ok: true, id });
  });

  // Sandbox Mode (completely isolated: is_sandbox = 1)
  app.get("/api/admin/sandbox/list", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const rows = await c.env.DB.prepare(
      "SELECT id, round_label, status, winner_side, voting_closes_at, created_at FROM matches WHERE is_sandbox = 1 ORDER BY created_at DESC LIMIT 20"
    ).all<Record<string, unknown>>();
    return c.json({ matches: rows.results });
  });

  app.post("/api/admin/sandbox/spawn", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const body = z.object({ durationMinutes: z.number().min(1).max(60).optional() }).safeParse(await c.req.json().catch(() => ({})));
    const res = await createSandboxBattle(c.env, body.success ? body.data.durationMinutes ?? 5 : 5);
    return c.json(res);
  });

  app.post("/api/admin/sandbox/advance", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const body = z.object({ matchId: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_payload" }, 400);
    const row = await c.env.DB.prepare("SELECT id, event_id FROM matches WHERE id = ? AND is_sandbox = 1")
      .bind(body.data.matchId)
      .first<{ id: string; event_id: string }>();
    if (!row) return c.json({ error: "sandbox_match_not_found" }, 404);
    const stub = c.env.LIVE_ROOM.getByName(`match:${row.id}`);
    const out = await stub.hostAction(row.event_id, false, { userId: user.id, telegramId: user.telegramId, role: "admin", trustedJudgeKey: null, displayName: user.displayName }, { action: "publish", matchId: row.id, winnerSide: "A", reason: "Завершено в песочнице" });
    return c.json(out);
  });

  app.post("/api/admin/sandbox/reset", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM match_votes WHERE match_id IN (SELECT id FROM matches WHERE is_sandbox = 1)"),
      c.env.DB.prepare("DELETE FROM match_reactions WHERE match_id IN (SELECT id FROM matches WHERE is_sandbox = 1)"),
      c.env.DB.prepare("DELETE FROM matches WHERE is_sandbox = 1"),
      c.env.DB.prepare("DELETE FROM matchmaking_queue WHERE is_sandbox = 1"),
      c.env.DB.prepare("DELETE FROM artist_tracks WHERE is_sandbox = 1"),
    ]);
    return c.json({ ok: true });
  });

  app.post("/api/admin/sweep-now", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const baseUrl = getBaseUrl(c.req.url, c.env);
    const [mm, sw] = await Promise.all([
      runMatchmakingSweep(c.env, { baseUrl }),
      sweepExpiredMatchesAndAlerts(c.env, baseUrl),
      autoLaunchKingDefenseIfIdle(c.env, baseUrl),
    ]);
    return c.json({ ok: true, matchmaking: mm, sweep: sw });
  });

  // Expose helper for tests / admin launching pairs manually
  app.post("/api/admin/battles/launch", async (c) => {
    const user = c.get("user");
    if (!user || !isHostOrAdmin(user.role)) return c.json({ error: "forbidden" }, 403);
    const parsed = z
      .object({
        trackAId: z.string().min(1),
        trackBId: z.string().min(1),
        gameMode: z.enum(["quick_battle", "ranked_battle", "blind_listening", "king_of_arena", "producer_challenge", "friend_battle"]).default("quick_battle"),
        durationHours: z.number().min(0.1).max(168).default(24),
        isBlind: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_payload" }, 400);
    const res = await launchMatchFromTracks(c.env, { ...parsed.data, baseUrl: getBaseUrl(c.req.url, c.env) });
    if (!res.ok) return c.json({ error: res.error }, 400);
    await recordActivity(c.env, { kind: "admin_launch", actorUserId: user.id, actorName: user.displayName, matchId: res.matchId, title: `Запущена дуэль (${parsed.data.gameMode})` });
    return c.json(res);
  });
}
