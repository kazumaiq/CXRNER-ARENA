import { computeRank, type AuthUser, type UserRole } from "../shared/types";
import { newId, randomToken, sha256Hex, verifyTelegramInitData } from "./crypto";
import { nowUtcIso } from "./time";

export interface UserRow {
  id: string;
  telegram_id: string;
  display_name: string;
  username: string | null;
  role: UserRole;
  trusted_judge_key: string | null;
  avatar_url: string | null;
  bio: string;
  genres_json: string;
  roles_json: string;
  collab_open: number;
  contact_handle: string | null;
  xp: number;
  wins: number;
  coins: number;
  notify_submission: number;
  notify_match_start: number;
  notify_match_result: number;
  reduced_motion: number;
}

export function mapUserRow(row: UserRow, isDevSession: boolean): AuthUser {
  let genres: string[] = [];
  let rolesList: string[] = [];
  try {
    genres = JSON.parse(row.genres_json) as string[];
  } catch {
    genres = [];
  }
  try {
    rolesList = JSON.parse(row.roles_json) as string[];
  } catch {
    rolesList = [];
  }
  return {
    id: row.id,
    telegramId: row.telegram_id,
    displayName: row.display_name,
    username: row.username,
    role: row.role,
    trustedJudgeKey: row.trusted_judge_key,
    avatarUrl: row.avatar_url,
    xp: row.xp,
    wins: row.wins,
    coins: row.coins,
    rank: computeRank(row.xp),
    collabOpen: row.collab_open === 1,
    genres,
    rolesList,
    bio: row.bio,
    contactHandle: row.contact_handle ?? null,
    notifySubmission: row.notify_submission === 1,
    notifyMatchStart: row.notify_match_start === 1,
    notifyMatchResult: row.notify_match_result === 1,
    reducedMotion: row.reduced_motion === 1,
    isDevSession,
  };
}

export function isDevImpersonationAllowed(env: Env): boolean {
  return env.APP_ENV !== "production" && env.DEV_IMPERSONATION_ENABLED === "true";
}

function parseIdList(csv: string | undefined): Set<string> {
  if (!csv) return new Set();
  return new Set(
    csv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookie = request.headers.get("Cookie");
  if (cookie) {
    const parts = cookie.split(";");
    for (const part of parts) {
      const [k, ...v] = part.trim().split("=");
      if (k === "cxrner_session") {
        const val = v.join("=").trim();
        if (val) return decodeURIComponent(val);
      }
    }
  }
  return null;
}

export async function createSession(
  env: Env,
  userId: string,
  isDev: boolean,
  ttlSeconds = 60 * 60 * 24 * 7
): Promise<{ token: string; expiresAt: string }> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, is_dev, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(newId("sess"), userId, tokenHash, isDev ? 1 : 0, expiresAt, nowUtcIso())
    .run();
  return { token, expiresAt };
}

export async function getSessionUser(
  request: Request,
  env: Env
): Promise<{ user: AuthUser; expired: boolean } | null> {
  const url = new URL(request.url);
  const token = extractBearerToken(request) ?? url.searchParams.get("token");
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT s.expires_at, s.is_dev, u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<UserRow & { expires_at: string; is_dev: number }>();

  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    return { user: mapUserRow(row, row.is_dev === 1), expired: true };
  }
  // Block dev sessions in production unconditionally
  if (row.is_dev === 1 && env.APP_ENV === "production") {
    return null;
  }
  return { user: mapUserRow(row, row.is_dev === 1), expired: false };
}

export async function authenticateTelegram(
  env: Env,
  rawInitData: string
): Promise<{ ok: true; token: string; user: AuthUser; startParam?: string } | { ok: false; status: number; error: string }> {
  const botToken = env.TELEGRAM_BOT_TOKEN;
  if (!botToken) {
    return { ok: false, status: 503, error: "telegram_bot_not_configured" };
  }
  const maxAge = Number(env.AUTH_MAX_AGE_SECONDS || "86400");
  const verified = await verifyTelegramInitData(rawInitData, botToken, maxAge);
  if (!verified.ok) {
    return { ok: false, status: 401, error: verified.error };
  }

  const tg = verified.data;
  const hostIds = parseIdList(env.HOST_TELEGRAM_IDS);
  const judgeIds = parseIdList(env.TRUSTED_JUDGE_IDS);
  const now = nowUtcIso();

  let existing = await env.DB.prepare("SELECT * FROM users WHERE telegram_id = ?")
    .bind(tg.telegramId)
    .first<UserRow>();

  const derivedDisplay = [tg.firstName, tg.lastName].filter(Boolean).join(" ").trim() || "Слушатель";

  if (!existing) {
    const role: UserRole = hostIds.has(tg.telegramId)
      ? "host"
      : judgeIds.has(tg.telegramId)
        ? "judge"
        : "listener";
    const id = newId("usr");
    await env.DB.prepare(
      `INSERT INTO users (id, telegram_id, display_name, username, role, avatar_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, tg.telegramId, derivedDisplay, tg.username ?? null, role, tg.photoUrl ?? null, now, now)
      .run();
    existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
  } else {
    let nextRole = existing.role;
    if (hostIds.has(tg.telegramId) && existing.role !== "admin") nextRole = "host";
    else if (judgeIds.has(tg.telegramId) && existing.role === "listener") nextRole = "judge";
    await env.DB.prepare(
      `UPDATE users SET display_name = ?, username = ?, role = ?, updated_at = ? WHERE id = ?`
    )
      .bind(existing.display_name || derivedDisplay, tg.username ?? existing.username, nextRole, now, existing.id)
      .run();
    existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(existing.id).first<UserRow>();
  }

  if (!existing) {
    return { ok: false, status: 500, error: "user_upsert_failed" };
  }
  const session = await createSession(env, existing.id, false);
  return {
    ok: true,
    token: session.token,
    user: mapUserRow(existing, false),
    startParam: tg.startParam,
  };
}

export async function awardXpAndCoins(
  env: Env,
  userId: string,
  xpDelta: number,
  coinsDelta: number,
  reason: string,
  refKey: string
): Promise<void> {
  const now = nowUtcIso();
  if (xpDelta !== 0) {
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO xp_ledger (id, user_id, delta, reason, ref_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(newId("xp"), userId, xpDelta, reason, `xp:${refKey}`, now)
      .run();
    if (res.meta.changes && res.meta.changes > 0) {
      await env.DB.prepare("UPDATE users SET xp = MAX(0, xp + ?), updated_at = ? WHERE id = ?")
        .bind(xpDelta, now, userId)
        .run();
    }
  }
  if (coinsDelta !== 0) {
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO coin_ledger (id, user_id, delta, reason, ref_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(newId("coin"), userId, coinsDelta, reason, `coin:${refKey}`, now)
      .run();
    if (res.meta.changes && res.meta.changes > 0) {
      await env.DB.prepare("UPDATE users SET coins = MAX(0, coins + ?), updated_at = ? WHERE id = ?")
        .bind(coinsDelta, now, userId)
        .run();
    }
  }
}

export async function checkRateLimit(
  env: Env,
  key: string,
  limit: number,
  windowMs: number
): Promise<boolean> {
  const now = Date.now();
  const row = await env.DB.prepare("SELECT count, window_start_ms FROM rate_limits WHERE key = ?")
    .bind(key)
    .first<{ count: number; window_start_ms: number }>();

  if (!row || now - row.window_start_ms >= windowMs) {
    await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, window_start_ms) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, window_start_ms = excluded.window_start_ms`
    )
      .bind(key, now)
      .run();
    return true;
  }
  if (row.count >= limit) {
    return false;
  }
  await env.DB.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key).run();
  return true;
}

export function isHostOrAdmin(role: UserRole): boolean {
  return role === "host" || role === "admin";
}

export function isTrustedJudge(user: AuthUser): boolean {
  return (user.role === "judge" && Boolean(user.trustedJudgeKey)) || user.role === "admin";
}
