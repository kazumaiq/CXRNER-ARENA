const encoder = new TextEncoder();

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

export function randomToken(byteLen = 32): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const subtleWithTse = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (x: BufferSource, y: BufferSource) => boolean;
  };
  if (typeof subtleWithTse.timingSafeEqual === "function") {
    return subtleWithTse.timingSafeEqual(ha, hb);
  }
  const ba = new Uint8Array(ha);
  const bb = new Uint8Array(hb);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < Math.min(ba.length, bb.length); i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function hmacSha256Raw(
  keyBytes: ArrayBuffer | Uint8Array,
  message: string
): Promise<ArrayBuffer> {
  const rawKey =
    keyBytes instanceof Uint8Array
      ? keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer
      : keyBytes;
  const key = await crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", key, encoder.encode(message));
}

export interface VerifiedTelegramInitData {
  telegramId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  photoUrl?: string;
  startParam?: string;
  authDate: number;
}

/**
 * Validates raw Telegram WebApp initData per https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export async function verifyTelegramInitData(
  rawInitData: string,
  botToken: string,
  maxAgeSec = 86400,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ ok: true; data: VerifiedTelegramInitData } | { ok: false; error: string }> {
  if (!rawInitData || !botToken) {
    return { ok: false, error: "missing_init_data" };
  }
  const params = new URLSearchParams(rawInitData);
  const hash = params.get("hash");
  if (!hash) {
    return { ok: false, error: "missing_hash" };
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== "hash") {
      pairs.push(`${key}=${value}`);
    }
  });
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.join("\n");

  const secretKey = await hmacSha256Raw(encoder.encode("WebAppData"), botToken);
  const computed = bytesToHex(new Uint8Array(await hmacSha256Raw(secretKey, dataCheckString)));

  const match = await timingSafeEqualStr(computed.toLowerCase(), hash.toLowerCase());
  if (!match) {
    return { ok: false, error: "invalid_signature" };
  }

  const authDate = Number(params.get("auth_date") ?? "0");
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, error: "invalid_auth_date" };
  }
  if (nowSec - authDate > maxAgeSec || authDate - nowSec > 300) {
    return { ok: false, error: "expired_auth_date" };
  }

  const userJson = params.get("user");
  if (!userJson) {
    return { ok: false, error: "missing_user" };
  }

  let parsed: { id?: number; first_name?: string; last_name?: string; username?: string; photo_url?: string };
  try {
    parsed = JSON.parse(userJson) as typeof parsed;
  } catch {
    return { ok: false, error: "invalid_user_json" };
  }
  if (!parsed.id || !Number.isFinite(parsed.id)) {
    return { ok: false, error: "invalid_user_id" };
  }

  return {
    ok: true,
    data: {
      telegramId: String(parsed.id),
      firstName: parsed.first_name?.trim() || "Слушатель",
      lastName: parsed.last_name?.trim() || undefined,
      username: parsed.username?.trim() || undefined,
      photoUrl: parsed.photo_url || undefined,
      startParam: params.get("start_param") || undefined,
      authDate,
    },
  };
}

export async function signPreviewToken(matchId: string, side: "A" | "B", secret: string): Promise<string> {
  const sig = await hmacSha256Raw(encoder.encode(secret), `preview:${matchId}:${side}`);
  return bytesToHex(new Uint8Array(sig)).slice(0, 24);
}
