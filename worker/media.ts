import { isHostOrAdmin, type UserRow } from "./auth";
import { signPreviewToken, timingSafeEqualStr } from "./crypto";
import type { AuthUser } from "../shared/types";

export const ALLOWED_SOURCE_EXTENSIONS = ["mp3", "wav", "flac"];
export const ALLOWED_PREVIEW_EXTENSIONS = ["wav", "m4a", "mp3"];
export const ALLOWED_IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "svg"];

export function detectAudioFormat(bytes: Uint8Array): "wav" | "mp3" | "flac" | "m4a" | null {
  if (bytes.length < 12) return null;
  // RIFF....WAVE
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45
  ) {
    return "wav";
  }
  // fLaC
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
    return "flac";
  }
  // MP3 (ID3 or MPEG frame sync)
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)
  ) {
    return "mp3";
  }
  // M4A / MP4 ftyp
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return "m4a";
  }
  return null;
}

export function detectImageFormat(bytes: Uint8Array): "png" | "jpeg" | "webp" | "svg" | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "webp";
  }
  const head = new TextDecoder().decode(bytes.slice(0, Math.min(256, bytes.length))).trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
    return "svg";
  }
  return null;
}

export function mimeForFormat(fmt: string): string {
  switch (fmt) {
    case "wav": return "audio/wav";
    case "mp3": return "audio/mpeg";
    case "flac": return "audio/flac";
    case "m4a": return "audio/mp4";
    case "png": return "image/png";
    case "jpeg": return "image/jpeg";
    case "webp": return "image/webp";
    case "svg": return "image/svg+xml; charset=utf-8";
    default: return "application/octet-stream";
  }
}

/**
 * Checks whether a WAV preview contains non-audio metadata chunks (LIST, ID3, INFO, cue, etc.).
 * Returns true if strictly clean PCM/WAVE.
 */
export function isWavMetadataClean(bytes: Uint8Array): boolean {
  if (detectAudioFormat(bytes) !== "wav") return false;
  if (bytes.length < 44) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let hasFmt = false;
  let hasData = false;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(
      bytes[offset] ?? 0,
      bytes[offset + 1] ?? 0,
      bytes[offset + 2] ?? 0,
      bytes[offset + 3] ?? 0
    );
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") hasFmt = true;
    else if (id === "data") hasData = true;
    else if (id === "LIST" || id === "INFO" || id === "id3 " || id === "ID3 " || id === "bext" || id === "cue ") {
      return false;
    }
    offset += 8 + size + (size % 2);
  }
  return hasFmt && hasData;
}

function buildRangeHeaders(
  contentType: string,
  totalSize: number,
  rangeStart?: number,
  rangeEnd?: number
): Headers {
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Headers", "Range");
  headers.set("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length");
  headers.set("X-Content-Type-Options", "nosniff");
  // Strictly strip filename / metadata leaks
  headers.set("Content-Disposition", "inline");
  if (rangeStart !== undefined && rangeEnd !== undefined) {
    headers.set("Content-Range", `bytes ${rangeStart}-${rangeEnd}/${totalSize}`);
    headers.set("Content-Length", String(rangeEnd - rangeStart + 1));
  } else {
    headers.set("Content-Length", String(totalSize));
  }
  return headers;
}

export async function serveR2WithRange(
  request: Request,
  bucket: R2Bucket,
  key: string,
  contentType: string,
  cacheControl = "private, max-age=300"
): Promise<Response> {
  const rangeHeader = request.headers.get("Range");

  if (rangeHeader && rangeHeader.startsWith("bytes=")) {
    const head = await bucket.head(key);
    if (!head) {
      return Response.json({ error: "media_not_found" }, { status: 404 });
    }
    const total = head.size;
    const rawRange = rangeHeader.replace("bytes=", "").split(",")[0]?.trim() ?? "";
    const [startStr, endStr] = rawRange.split("-");
    const start = startStr ? Number(startStr) : 0;
    const end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
      const h = new Headers();
      h.set("Content-Range", `bytes */${total}`);
      return new Response(null, { status: 416, headers: h });
    }
    const length = end - start + 1;
    const obj = await bucket.get(key, { range: { offset: start, length } });
    if (!obj) {
      return Response.json({ error: "media_not_found" }, { status: 404 });
    }
    const headers = buildRangeHeaders(contentType, total, start, end);
    headers.set("Cache-Control", cacheControl);
    return new Response(obj.body, { status: 206, headers });
  }

  const obj = await bucket.get(key);
  if (!obj) {
    return Response.json({ error: "media_not_found" }, { status: 404 });
  }
  const headers = buildRangeHeaders(contentType, obj.size);
  headers.set("Cache-Control", cacheControl);
  return new Response(obj.body, { status: 200, headers });
}

export async function handlePreviewMediaRequest(
  request: Request,
  env: Env,
  matchId: string,
  side: "A" | "B"
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Range",
      },
    });
  }

  const url = new URL(request.url);
  const token = url.searchParams.get("v") ?? "";

  const match = await env.DB.prepare(
    `SELECT id, sub_a_id, track_a_num, sub_b_id, track_b_num, track_a_id, track_b_id, preview_a_token, preview_b_token
     FROM matches WHERE id = ?`
  )
    .bind(matchId)
    .first<{
      id: string;
      sub_a_id: string | null;
      track_a_num: number;
      sub_b_id: string | null;
      track_b_num: number;
      track_a_id: string | null;
      track_b_id: string | null;
      preview_a_token: string;
      preview_b_token: string;
    }>();

  if (!match) {
    return Response.json({ error: "match_not_found" }, { status: 404 });
  }

  const expectedToken = side === "A" ? match.preview_a_token : match.preview_b_token;
  const derivedToken = await signPreviewToken(match.id, side, env.SESSION_SECRET || "local");
  const okStatic = token ? await timingSafeEqualStr(token, expectedToken) : false;
  const okDerived = token ? await timingSafeEqualStr(token, derivedToken) : false;
  if (!okStatic && !okDerived) {
    return Response.json({ error: "invalid_preview_token" }, { status: 403 });
  }

  const subId = side === "A" ? match.sub_a_id : match.sub_b_id;
  const trackNum = side === "A" ? match.track_a_num : match.track_b_num;
  const trackId = side === "A" ? match.track_a_id : match.track_b_id;

  let key: string | null = null;
  let status: string | null = null;

  if (trackId) {
    const trk = await env.DB.prepare(
      `SELECT preview_key, source_key, clean_status FROM artist_tracks WHERE id = ?`
    )
      .bind(trackId)
      .first<{ preview_key: string | null; source_key: string | null; clean_status: string }>();
    key = trk?.preview_key || trk?.source_key || null;
    status = trk?.clean_status || null;
  } else if (subId) {
    const sub = await env.DB.prepare(
      `SELECT track1_preview_key, track1_status, track2_preview_key, track2_status
       FROM submissions WHERE id = ?`
    )
      .bind(subId)
      .first<{
        track1_preview_key: string | null;
        track1_status: string;
        track2_preview_key: string | null;
        track2_status: string;
      }>();
    key = trackNum === 2 ? sub?.track2_preview_key ?? null : sub?.track1_preview_key ?? null;
    status = trackNum === 2 ? sub?.track2_status ?? null : sub?.track1_status ?? null;
  } else {
    return Response.json({ error: "preview_not_ready" }, { status: 404 });
  }

  if (!key || status !== "clean") {
    return Response.json({ error: "preview_not_cleaned" }, { status: 404 });
  }

  const ct = key.endsWith(".m4a") ? "audio/mp4" : key.endsWith(".mp3") ? "audio/mpeg" : key.endsWith(".flac") ? "audio/flac" : "audio/wav";
  // Serve strictly anonymized bytes with zero artist metadata headers
  return serveR2WithRange(request, env.MEDIA, key, ct, "no-store");
}

export async function handleSourceMediaRequest(
  request: Request,
  env: Env,
  user: AuthUser | null,
  submissionId: string,
  trackNum: 1 | 2
): Promise<Response> {
  if (!user) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const sub = await env.DB.prepare(
    `SELECT user_id, track1_source_key, track1_source_mime, track2_source_key, track2_source_mime
     FROM submissions WHERE id = ?`
  )
    .bind(submissionId)
    .first<{
      user_id: string;
      track1_source_key: string | null;
      track1_source_mime: string | null;
      track2_source_key: string | null;
      track2_source_mime: string | null;
    }>();

  if (!sub) {
    return Response.json({ error: "submission_not_found" }, { status: 404 });
  }
  if (sub.user_id !== user.id && !isHostOrAdmin(user.role)) {
    return Response.json({ error: "forbidden_source_audio" }, { status: 403 });
  }

  const key = trackNum === 2 ? sub.track2_source_key : sub.track1_source_key;
  const mime = (trackNum === 2 ? sub.track2_source_mime : sub.track1_source_mime) || "audio/wav";
  if (!key) {
    return Response.json({ error: "source_not_found" }, { status: 404 });
  }
  return serveR2WithRange(request, env.MEDIA, key, mime, "private, no-store");
}

export async function handleCoverMediaRequest(
  request: Request,
  env: Env,
  user: AuthUser | null,
  coverKey: string
): Promise<Response> {
  if (!coverKey || coverKey.includes("..")) {
    return Response.json({ error: "invalid_key" }, { status: 400 });
  }
  const fullKey = coverKey.startsWith("covers/") || coverKey.startsWith("avatars/")
    ? coverKey
    : `covers/${coverKey}`;

  // Anonymity gate: if this cover belongs to a submission currently in an unrevealed match,
  // block listeners/anonymous requests from reading it.
  if (!user || !isHostOrAdmin(user.role)) {
    const sub = await env.DB.prepare(
      `SELECT id, user_id FROM submissions WHERE cover_key = ? OR avatar_key = ? LIMIT 1`
    )
      .bind(fullKey, fullKey)
      .first<{ id: string; user_id: string }>();

    if (sub && sub.user_id !== user?.id) {
      const hiddenMatch = await env.DB.prepare(
        `SELECT id FROM matches
         WHERE (sub_a_id = ? OR sub_b_id = ?) AND (is_auto = 0 OR is_blind = 1)
           AND status IN ('listening','voting','closed','tie')
         LIMIT 1`
      )
        .bind(sub.id, sub.id)
        .first<{ id: string }>();

      const revealedMatch = await env.DB.prepare(
        `SELECT id FROM matches
         WHERE (sub_a_id = ? OR sub_b_id = ?)
           AND status = 'revealed'
         LIMIT 1`
      )
        .bind(sub.id, sub.id)
        .first<{ id: string }>();

      const isKing = await env.DB.prepare(
        `SELECT id FROM king_throne WHERE champion_sub_id = ? LIMIT 1`
      )
        .bind(sub.id)
        .first<{ id: string }>();

      if (hiddenMatch && !revealedMatch && !isKing) {
        return Response.json({ error: "cover_hidden_until_reveal" }, { status: 403 });
      }
    }

    // Also guard artist_tracks covers when locked in an active blind match
    const trk = await env.DB.prepare(
      `SELECT id, user_id, is_public_demo, moderation_status FROM artist_tracks WHERE cover_key = ? LIMIT 1`
    )
      .bind(fullKey)
      .first<{ id: string; user_id: string; is_public_demo: number; moderation_status: string }>();
    if (!trk && !sub && fullKey.startsWith("covers/demo_")) {
      const throne = await env.DB.prepare("SELECT id FROM king_throne WHERE champion_cover_key = ? LIMIT 1").bind(fullKey).first();
      if (!throne) return Response.json({ error: "cover_not_found" }, { status: 404 });
    }
    if (trk && trk.user_id !== user?.id) {
      if (!sub && (!trk.is_public_demo || trk.moderation_status !== "approved")) {
        const visible = await env.DB.prepare(
          `SELECT 1 FROM matches WHERE (track_a_id = ? OR track_b_id = ?) AND (is_blind = 0 OR status = 'revealed')
           UNION ALL SELECT 1 FROM friend_challenges WHERE challenger_track_id = ? AND is_blind = 0 AND status = 'open' AND expires_at > ?
           UNION ALL SELECT 1 FROM king_throne WHERE champion_cover_key = ? LIMIT 1`
        ).bind(trk.id, trk.id, trk.id, new Date().toISOString(), fullKey).first();
        if (!visible) return Response.json({ error: "cover_private" }, { status: 403 });
      }
      const blindMatch = await env.DB.prepare(
        `SELECT id FROM matches
         WHERE (track_a_id = ? OR track_b_id = ?)
           AND is_blind = 1 AND status IN ('listening','voting','closed','tie')
         LIMIT 1`
      )
        .bind(trk.id, trk.id)
        .first<{ id: string }>();
      if (blindMatch) {
        // A demo can also belong to a public duel. Only that duel may expose its artwork.
        const open = await env.DB.prepare(
          `SELECT 1 FROM matches WHERE (track_a_id = ? OR track_b_id = ?)
           AND is_auto = 1 AND is_sandbox = 0 AND is_blind = 0
           AND status IN ('listening','voting','revealed') LIMIT 1`
        ).bind(trk.id, trk.id).first();
        if (!open) return Response.json({ error: "cover_hidden_until_reveal" }, { status: 403 });
      }
    }
  }

  const ct = fullKey.endsWith(".svg")
    ? "image/svg+xml; charset=utf-8"
    : fullKey.endsWith(".png")
      ? "image/png"
      : fullKey.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";

  return serveR2WithRange(request, env.MEDIA, fullKey, ct, "private, no-store");
}

export async function handleTrackPreviewMediaRequest(
  request: Request,
  env: Env,
  user: AuthUser | null,
  trackId: string
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS", "Access-Control-Allow-Headers": "Range" },
    });
  }
  const trk = await env.DB.prepare(
    `SELECT user_id, preview_key, source_key, clean_status, is_public_demo, moderation_status
     FROM artist_tracks WHERE id = ?`
  )
    .bind(trackId)
    .first<{
      user_id: string;
      preview_key: string | null;
      source_key: string | null;
      clean_status: string;
      is_public_demo: number;
      moderation_status: string;
    }>();
  if (!trk) return Response.json({ error: "track_not_found" }, { status: 404 });

  const isOwnerOrAdmin = user && (user.id === trk.user_id || isHostOrAdmin(user.role));
  if (!isOwnerOrAdmin) {
    if (trk.is_public_demo !== 1 || trk.clean_status !== "clean" || !trk.preview_key || trk.moderation_status !== "approved") {
      return Response.json({ error: "track_private" }, { status: 403 });
    }
    const blindMatch = await env.DB.prepare(
      `SELECT id FROM matches WHERE (track_a_id = ? OR track_b_id = ?) AND is_blind = 1 AND status IN ('listening','voting','closed','tie') LIMIT 1`
    )
      .bind(trackId, trackId)
      .first<{ id: string }>();
    if (blindMatch) {
      return Response.json({ error: "track_hidden_until_reveal" }, { status: 403 });
    }
  }

  const key = trk.preview_key || trk.source_key;
  if (!key) return Response.json({ error: "audio_not_uploaded" }, { status: 404 });
  const ct = key.endsWith(".m4a") ? "audio/mp4" : key.endsWith(".mp3") ? "audio/mpeg" : key.endsWith(".flac") ? "audio/flac" : "audio/wav";
  return serveR2WithRange(request, env.MEDIA, key, ct, "private, max-age=120");
}

export async function handleTrackSourceMediaRequest(
  request: Request,
  env: Env,
  user: AuthUser | null,
  trackId: string
): Promise<Response> {
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const trk = await env.DB.prepare(
    `SELECT user_id, source_key, source_mime FROM artist_tracks WHERE id = ?`
  )
    .bind(trackId)
    .first<{ user_id: string; source_key: string | null; source_mime: string | null }>();
  if (!trk) return Response.json({ error: "track_not_found" }, { status: 404 });
  if (trk.user_id !== user.id && !isHostOrAdmin(user.role)) {
    return Response.json({ error: "forbidden_source_audio" }, { status: 403 });
  }
  if (!trk.source_key) return Response.json({ error: "source_not_found" }, { status: 404 });
  return serveR2WithRange(request, env.MEDIA, trk.source_key, trk.source_mime || "audio/wav", "private, no-store");
}

export async function handlePosterMediaRequest(
  request: Request,
  env: Env,
  posterFile: string
): Promise<Response> {
  if (!posterFile || posterFile.includes("..") || posterFile.includes("/")) {
    return Response.json({ error: "invalid_poster" }, { status: 400 });
  }
  const key = `posters/${posterFile}`;
  if (posterFile.endsWith(".png") && !(await env.MEDIA.head(key))) {
    const source = await env.MEDIA.get(key.slice(0, -4) + ".svg");
    if (!source) return Response.json({ error: "poster_not_found" }, { status: 404 });
    const { posterPng } = await import("./render");
    const png = await posterPng(await source.text());
    await env.MEDIA.put(key, png, { httpMetadata: { contentType: "image/png" } });
  }
  const ct = posterFile.endsWith(".png") ? "image/png" : "image/svg+xml; charset=utf-8";
  return serveR2WithRange(request, env.MEDIA, key, ct, "public, max-age=600");
}

export async function getUserRowById(env: Env, userId: string): Promise<UserRow | null> {
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first<UserRow>();
}
