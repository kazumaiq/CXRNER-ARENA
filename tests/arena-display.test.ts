import { expect, it } from "vitest";
import { splitSpectrum, FFT_SIZE } from "../src/lib/spectrum";
import { gameCaption } from "../worker/messages";
import { encodeClip } from "../src/lib/audioCleaner";
import { clipDuration } from "../worker/track-save";

it.each([44100, 48000])("responds to bass, mids and treble independently at %i Hz", rate => {
  const bins = new Float32Array(FFT_SIZE/2).fill(-Infinity);
  const out = new Uint8Array(64);
  splitSpectrum(bins, rate, out);
  expect(out.every(x => !x)).toBe(true);
  let past = -1;
  for (const hz of [24,60,120,410,1000,3900,12000,19500]) {
    bins.fill(-Infinity);
    bins[Math.round(hz * FFT_SIZE / rate)] = -28;
    splitSpectrum(bins,rate,out);
    const index = out.findIndex(x => x > 90);
    expect(index).toBeGreaterThan(past);
    expect(out.filter(x=>x>0)).toHaveLength(1);
    past = index;
  }
});

it("preserves the source rate for new full length clips", async () => {
  const pcm = new Float32Array(15 * 48000);
  const input = { sampleRate:48000, duration:15, length:pcm.length, numberOfChannels:1, getChannelData:()=>pcm } as unknown as AudioBuffer;
  const wav = await encodeClip(input,0,15).blob.arrayBuffer();
  expect(new DataView(wav).getUint32(24,true)).toBe(48000);
  expect(clipDuration(new Uint8Array(wav))).toBe(15);
});

it("keeps artist text literal in Telegram captions", () => {
  const message = gameCaption({kind:"opponent_found",title:"Дуэль",body:"<b>Tom & Jerry</b>\nB   B\n\nДо 22:00"});
  expect(message).toContain("<blockquote>&lt;b&gt;Tom &amp; Jerry&lt;/b&gt;");
  expect(message).toContain("</blockquote>\nДо 22:00");
});
