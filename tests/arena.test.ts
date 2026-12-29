import { describe, expect, it } from "vitest";
import { computeRank } from "../shared/types";
import {
  bytesToHex,
  hmacSha256Raw,
  timingSafeEqualStr,
  verifyTelegramInitData,
} from "../worker/crypto";
import { detectAudioFormat, isWavMetadataClean } from "../worker/media";
import { synthesizeWav } from "../worker/synth";

const encoder = new TextEncoder();

async function buildSignedInitData(
  botToken: string,
  user: Record<string, unknown>,
  authDate: number
): Promise<string> {
  const params = new URLSearchParams();
  params.set("auth_date", String(authDate));
  params.set("query_id", "AAHdF6IQAAAAAN0XohDhrOrc");
  params.set("user", JSON.stringify(user));

  const pairs: string[] = [];
  params.forEach((v, k) => pairs.push(`${k}=${v}`));
  pairs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const checkStr = pairs.join("\n");

  const secret = await hmacSha256Raw(encoder.encode("WebAppData"), botToken);
  const hash = bytesToHex(new Uint8Array(await hmacSha256Raw(secret, checkStr)));
  params.set("hash", hash);
  return params.toString();
}

describe("Telegram initData verification", () => {
  const botToken = "123456:ABC-DEF-test-token";

  it("accepts a validly signed fresh initData payload", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = await buildSignedInitData(
      botToken,
      { id: 420001, first_name: "Азамат", username: "azamat" },
      nowSec - 10
    );
    const res = await verifyTelegramInitData(raw, botToken, 3600, nowSec);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.telegramId).toBe("420001");
      expect(res.data.firstName).toBe("Азамат");
    }
  });

  it("rejects tampered initData", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = await buildSignedInitData(botToken, { id: 420001, first_name: "User" }, nowSec);
    const tampered = raw.replace("420001", "999999");
    const res = await verifyTelegramInitData(tampered, botToken, 3600, nowSec);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("invalid_signature");
  });

  it("rejects expired auth_date", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const raw = await buildSignedInitData(botToken, { id: 420001, first_name: "User" }, nowSec - 90_000);
    const res = await verifyTelegramInitData(raw, botToken, 86400, nowSec);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("expired_auth_date");
  });

  it("performs constant-time secret comparison safely", async () => {
    expect(await timingSafeEqualStr("secret-abc", "secret-abc")).toBe(true);
    expect(await timingSafeEqualStr("secret-abc", "secret-xyz")).toBe(false);
    expect(await timingSafeEqualStr("short", "much-longer-string")).toBe(false);
  });
});

describe("Audio synthesizer & clean WAV metadata verification", () => {
  it("generates valid metadata-free WAV bytes and 48 peaks", () => {
    const out = synthesizeWav(
      {
        key: "test.wav",
        title: "Test",
        bpm: 128,
        baseHz: 110,
        scaleSemitones: [0, 3, 5, 7, 10],
        durationSec: 4,
        waveStyle: "sub",
      },
      8000
    );
    expect(detectAudioFormat(out.wavBytes)).toBe("wav");
    expect(isWavMetadataClean(out.wavBytes)).toBe(true);
    expect(out.peaks).toHaveLength(48);
    expect(out.peaks.every((p) => p >= 0 && p <= 1)).toBe(true);
  });

  it("rejects WAV files containing LIST/INFO metadata chunks", () => {
    const clean = synthesizeWav(
      {
        key: "t.wav",
        title: "T",
        bpm: 120,
        baseHz: 110,
        scaleSemitones: [0, 5, 7],
        durationSec: 2,
        waveStyle: "arp",
      },
      8000
    );
    // Append a LIST chunk at the end
    const dirty = new Uint8Array(clean.wavBytes.length + 12);
    dirty.set(clean.wavBytes, 0);
    dirty.set([0x4c, 0x49, 0x53, 0x54, 4, 0, 0, 0, 0x49, 0x4e, 0x46, 0x4f], clean.wavBytes.length);
    const view = new DataView(dirty.buffer);
    view.setUint32(4, dirty.length - 8, true);
    expect(isWavMetadataClean(dirty)).toBe(false);
  });

  it("rejects spoofed non-audio magic bytes", () => {
    const fake = new TextEncoder().encode("<html>not an audio file</html>");
    expect(detectAudioFormat(fake)).toBeNull();
  });
});

describe("Rank progression system", () => {
  it("maps XP to Rookie → Underground → Rising → Pro → Elite → Legend", () => {
    expect(computeRank(0).current).toBe("Rookie");
    expect(computeRank(150).current).toBe("Underground");
    expect(computeRank(400).current).toBe("Rising");
    expect(computeRank(850).current).toBe("Pro");
    expect(computeRank(1500).current).toBe("Elite");
    expect(computeRank(2500).current).toBe("Legend");
    expect(computeRank(3000).remaining).toBe(0);
    expect(computeRank(200).remaining).toBe(200);
  });
});
