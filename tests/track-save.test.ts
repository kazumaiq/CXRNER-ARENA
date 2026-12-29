import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { encodeClip } from "../src/lib/audioCleaner";
import { clipDuration, saveTrack } from "../worker/track-save";

const pcm = new Float32Array(20 * 8000);
const buffer = {
  duration: 20, length: pcm.length, sampleRate: 8000, numberOfChannels: 1,
  getChannelData: () => pcm,
} as unknown as AudioBuffer;
const clip = encodeClip(buffer, 4, 19);
const data = {
  artistName: "Artist", title: "Single", genre: "Phonk", startSec: 4, peaks: clip.peaks,
  isPublicDemo: false, removeCover: false, requestId: crypto.randomUUID(),
};

function request(changes = {}, audio = true, cover = true) {
  const form = new FormData();
  form.set("metadata", JSON.stringify({ ...data, ...changes }));
  if (audio) form.set("preview", clip.blob, "preview.wav");
  if (cover) form.set("cover", new Blob([readFileSync("public/art/crown-original.webp")]), "cover.webp");
  return new Request("https://local/api/tracks/save", { method: "POST", body: form });
}

let db: DatabaseSync;
afterEach(() => { if (db?.isOpen) db.close(); });

function setup(failAudio = false) {
  db = new DatabaseSync(":memory:");
  for (const name of ["0001_init", "0002_game_overhaul_3"]) {
    db.exec(readFileSync("migrations/" + name + ".sql", "utf8"));
  }
  db.exec("INSERT INTO users(id,telegram_id,display_name,created_at,updated_at) VALUES('u','1','Artist','a','a')");
  const objects = new Set<string>();
  const env = {
    DB: {
      prepare(sql: string) {
        const q = db.prepare(sql);
        return {
          all: async () => ({ results: q.all() }),
          bind: (...args: string[]) => ({
            first: async () => q.get(...args),
            run: async () => q.run(...args),
          }),
        };
      },
    },
    MEDIA: {
      put: async (key: string) => {
        if (failAudio && key.startsWith("previews/")) throw new Error("storage failure");
        objects.add(key);
      },
      delete: async (keys: string[]) => keys.forEach(k => objects.delete(k)),
    },
  } as unknown as Env;
  return { env, objects };
}

describe("artist demo editor", () => {
  it("checks the actual clip format and length", async () => {
    expect(clip.peaks).toHaveLength(48);
    const bytes = new Uint8Array(await clip.blob.arrayBuffer());
    expect(clipDuration(bytes)).toBe(15);
    bytes[40] = 0;
    expect(clipDuration(bytes)).toBe(0);
    expect(clipDuration(new Uint8Array(await encodeClip(buffer, 1, 17).blob.arrayBuffer()))).toBe(0);
  });
  it("retries without duplicates, checks ownership and keeps the audio on edit", async () => {
    const { env, objects } = setup();
    const first = await saveTrack(request(), env, "u");
    expect(first.status).toBe(200);
    const { track } = await first.json();
    expect(track).toMatchObject({ title: "Single", startSec: 4, endSec: 19, isPublicDemo: false });
    expect((await (await saveTrack(request(), env, "u")).json()).track.id).toBe(track.id);
    expect(objects.size).toBe(2);
    const edit = () => request({ id: track.id, title: "Edited", removeCover: true }, false, false);
    expect((await saveTrack(edit(), env, "other")).status).toBe(404);
    const result = await saveTrack(edit(), env, "u");
    expect((await result.json()).track).toMatchObject({ title: "Edited", coverUrl: null, previewUrl: track.previewUrl });
    expect(db.prepare("SELECT count(*) AS c FROM artist_tracks").get()?.c).toBe(1);
  });
  it("leaves no draft or artwork if the audio upload fails", async () => {
    const { env, objects } = setup(true);
    expect((await saveTrack(request(), env, "u")).status).toBe(503);
    expect(objects.size).toBe(0);
    expect(db.prepare("SELECT count(*) AS c FROM artist_tracks").get()?.c).toBe(0);
  });
  it("rejects incomplete forms and respects manual moderation", async () => {
    const { env, objects } = setup();
    expect((await saveTrack(request({}, false), env, "u")).status).toBe(400);
    expect((await saveTrack(request({ title: " " }), env, "u")).status).toBe(400);
    expect(objects.size).toBe(0);
    db.prepare("UPDATE game_settings SET value_json = ? WHERE key = 'moderation_mode'").run(JSON.stringify("manual"));
    const saved = await saveTrack(request(), env, "u");
    expect((await saved.json()).track.moderationStatus).toBe("pending");
  });
});
