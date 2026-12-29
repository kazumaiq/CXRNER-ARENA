/**
 * Client-side audio sanitizer: decodes artist upload via Web Audio API,
 * trims [startSec, endSec], strips ALL metadata (ID3/INFO/tags/filename),
 * and encodes a clean iOS-compatible 16-bit PCM WAV preview + 48-bar waveform peaks.
 */
export interface CleanedPreview {
  blob: Blob;
  durationSec: number;
  peaks: number[];
}

export async function createCleanWavPreview(
  file: File,
  startSec: number,
  endSec: number
): Promise<CleanedPreview> {
  return encodeClip(await decodeTrack(file), startSec, endSec);
}

export async function decodeTrack(file: File): Promise<AudioBuffer> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Браузер не поддерживает очистку аудио");
  }
  const ctx = new AudioCtx();
  try {
    const raw = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw);
    if (decoded.duration < 2) throw new Error("Слишком короткое аудио");
    return decoded;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function encodeClip(decoded: AudioBuffer, startSec: number, endSec: number): CleanedPreview {
  const safeStart = Math.max(0, Math.min(decoded.duration - 2, startSec));
  const safeEnd = Math.max(safeStart + 2, Math.min(decoded.duration, endSec, safeStart + 60));
  const targetRate = Math.min(48000, decoded.sampleRate);
  const sliceLen = Math.floor((safeEnd - safeStart) * targetRate);
  const srcStart = Math.floor(safeStart * decoded.sampleRate);
  const srcStep = decoded.sampleRate / targetRate;
  const ch0 = decoded.getChannelData(0);
  const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : ch0;

  const buffer = new ArrayBuffer(44 + sliceLen * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + sliceLen * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, sliceLen * 2, true);

  const peakCount = 48;
  const peaks = new Array<number>(peakCount).fill(0);
  const perPeak = Math.max(1, Math.floor(sliceLen / peakCount));

  for (let i = 0; i < sliceLen; i++) {
    const idx = Math.min(decoded.length - 1, Math.floor(srcStart + i * srcStep));
    const sample = Math.max(-1, Math.min(1, ((ch0[idx] ?? 0) + (ch1[idx] ?? 0)) * 0.5));
    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
    const bucket = Math.min(peakCount - 1, Math.floor(i / perPeak));
    const abs = Math.abs(sample);
    if (abs > (peaks[bucket] ?? 0)) peaks[bucket] = abs;
  }

  const maxPeak = Math.max(0.01, ...peaks);
  const normPeaks = peaks.map((p) => Number(Math.max(0.14, Math.min(1, p / maxPeak)).toFixed(3)));

  return {
    blob: new Blob([buffer], { type: "audio/wav" }),
    durationSec: Number((safeEnd - safeStart).toFixed(2)),
    peaks: normPeaks,
  };
}
