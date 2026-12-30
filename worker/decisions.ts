import { newId } from "./crypto";
import { getEngagementSettings } from "./engagement";
import { addSecondsIso, nowUtcIso } from "./time";

export interface ArenaNightConfig {
  eventId: string;
  title: string;
  bracketSize: 4 | 8 | 16;
  xpMultiplier: number;
  prizeText: string;
  startsAt: string | null;
  confirmPublished: boolean;
  tieRevoteUntil: string | null;
  status: string;
}

export async function createArenaNight(
  env: Env,
  actorUserId: string,
  input: {
    title: string;
    subtitle?: string;
    bracketSize: 4 | 8 | 16;
    xpMultiplier: number;
    prizeText?: string;
    startsAt?: string;
    confirm: boolean;
  }
): Promise<{ ok: true; eventId: string } | { ok: false; error: string; message: string }> {
  if (!input.confirm) {
    return { ok: false, error: "confirmation_required", message: "Требуется подтверждение создания ARENA NIGHT" };
  }
  const settings = await getEngagementSettings(env);
  if (!settings.arenaNightEnabled) {
    return { ok: false, error: "arena_night_disabled", message: "Сначала включите флаг ARENA NIGHT в Центре управления 4.0" };
  }

  const eventId = newId("evt_an");
  const slug = `arena-night-${Date.now().toString(36)}`;
  const now = nowUtcIso();
  const xpMult = Math.max(1, Math.min(3, Number(input.xpMultiplier) || 1));

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO events (id, slug, title, subtitle, mode, game_mode, is_special, status, default_duration_hours, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'tournament', 'tournament', 1, 'submissions_open', 24, ?, ?)`
    ).bind(eventId, slug, input.title.trim().slice(0, 80), (input.subtitle || "ARENA NIGHT турнир").slice(0, 140), now, now),
    env.DB.prepare(
      `INSERT INTO engagement_arena_night (event_id, bracket_size, xp_multiplier, prize_text, starts_at, confirm_published, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).bind(eventId, input.bracketSize, xpMult, (input.prizeText || "").slice(0, 200), input.startsAt ?? null, now),
    env.DB.prepare(
      `INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at)
       VALUES (?, ?, 'arena_night_create', NULL, ?, ?)`
    ).bind(newId("efa"), actorUserId, eventId, now),
  ]);

  return { ok: true, eventId };
}

export async function listArenaNights(env: Env): Promise<ArenaNightConfig[]> {
  const rows = await env.DB.prepare(
    `SELECT e.id, e.title, e.status, a.bracket_size, a.xp_multiplier, a.prize_text, a.starts_at, a.confirm_published, a.tie_revote_until
     FROM engagement_arena_night a
     JOIN events e ON e.id = a.event_id
     ORDER BY a.updated_at DESC LIMIT 20`
  ).all<Record<string, unknown>>();

  return rows.results.map((r) => ({
    eventId: String(r.id),
    title: String(r.title),
    status: String(r.status),
    bracketSize: ([4, 8, 16].includes(Number(r.bracket_size)) ? Number(r.bracket_size) : 4) as 4 | 8 | 16,
    xpMultiplier: Number(r.xp_multiplier || 1),
    prizeText: String(r.prize_text || ""),
    startsAt: r.starts_at ? String(r.starts_at) : null,
    confirmPublished: Boolean(r.confirm_published),
    tieRevoteUntil: r.tie_revote_until ? String(r.tie_revote_until) : null,
  }));
}

export async function triggerArenaNightTieRevote(
  env: Env,
  eventId: string,
  matchId: string,
  actorUserId: string
): Promise<{ ok: true; closesAt: string } | { ok: false; error: string; message: string }> {
  const closesAt = addSecondsIso(30 * 60);
  const now = nowUtcIso();
  const match = await env.DB.prepare("SELECT id, event_id FROM matches WHERE id = ? AND event_id = ?")
    .bind(matchId, eventId)
    .first<{ id: string; event_id: string }>();
  if (!match) return { ok: false, error: "match_not_found", message: "Матч турнира не найден" };

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE matches SET status = 'voting', scene = 'voting', voting_round = COALESCE(voting_round, 1) + 1, voting_closes_at = ?, updated_at = ? WHERE id = ?"
    ).bind(closesAt, now, matchId),
    env.DB.prepare("UPDATE engagement_arena_night SET tie_revote_until = ?, updated_at = ? WHERE event_id = ?").bind(closesAt, now, eventId),
    env.DB.prepare(
      `INSERT INTO engagement_flags_audit (id, actor_user_id, setting_key, old_value, new_value, created_at)
       VALUES (?, ?, 'arena_night_revote', ?, ?, ?)`
    ).bind(newId("efa"), actorUserId, matchId, closesAt, now),
  ]);

  return { ok: true, closesAt };
}
