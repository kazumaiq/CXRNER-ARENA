/**
 * Pure deterministic synthesizer for clean, metadata-free 16-bit PCM WAV previews
 * and original geometric SVG cover artworks for local/demo seeding.
 */

export interface SynthTrackPreset {
  key: string;
  title: string;
  bpm: number;
  baseHz: number;
  scaleSemitones: number[];
  durationSec: number;
  waveStyle: "sub" | "arp" | "pad" | "pluck" | "acid" | "bell" | "breaks" | "drone";
}

export interface GeneratedAudio {
  wavBytes: Uint8Array;
  durationSec: number;
  peaks: number[];
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function synthesizeWav(preset: SynthTrackPreset, sampleRate = 16000): GeneratedAudio {
  const numSamples = Math.floor(preset.durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  // Clean RIFF/WAVE header — zero metadata chunks
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  const beatSec = 60 / preset.bpm;
  const stepSec = beatSec / 2; // 8th notes
  const scale = preset.scaleSemitones;
  const peakCount = 48;
  const peaks: number[] = new Array(peakCount).fill(0);
  const samplesPerPeak = Math.max(1, Math.floor(numSamples / peakCount));

  let bassPhase = 0;
  let leadPhase = 0;
  let padPhase = 0;
  let padPhase2 = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatSec) / beatSec;
    const stepIdx = Math.floor(t / stepSec);
    const stepPos = (t % stepSec) / stepSec;
    const barIdx = Math.floor(t / (beatSec * 4));

    const noteSemi = scale[(stepIdx + barIdx) % scale.length] ?? 0;
    const bassSemi = scale[(barIdx * 2) % Math.max(1, Math.min(4, scale.length))] ?? 0;
    const leadHz = preset.baseHz * 2 * Math.pow(2, noteSemi / 12);
    const bassHz = (preset.baseHz / 2) * Math.pow(2, bassSemi / 12);

    // Kick drum on quarter notes (or break pattern)
    const kickTrig =
      preset.waveStyle === "breaks"
        ? stepIdx % 8 === 0 || stepIdx % 8 === 3 || stepIdx % 8 === 6
        : true;
    const kickTime = preset.waveStyle === "breaks" ? stepPos * stepSec : beatPos * beatSec;
    const kickFreq = 48 + 110 * Math.exp(-kickTime * 28);
    const kickEnv = kickTrig ? Math.exp(-kickTime * 11) : 0;
    const kick = Math.sin(2 * Math.PI * kickFreq * kickTime) * kickEnv * 0.42;

    // Bassline
    bassPhase += (2 * Math.PI * bassHz) / sampleRate;
    const bassEnv = 0.35 + 0.65 * Math.exp(-beatPos * 3.5);
    const bass = Math.tanh(Math.sin(bassPhase) * 1.8) * bassEnv * 0.24;

    // Lead / texture based on waveStyle
    leadPhase += (2 * Math.PI * leadHz) / sampleRate;
    padPhase += (2 * Math.PI * leadHz * 0.5) / sampleRate;
    padPhase2 += (2 * Math.PI * leadHz * 0.749) / sampleRate;
    let melodic = 0;
    const envPluck = Math.exp(-stepPos * 5.2);
    const envSoft = Math.sin(Math.PI * Math.min(1, stepPos));

    switch (preset.waveStyle) {
      case "arp":
        melodic = (Math.sin(leadPhase) * 0.6 + Math.sin(leadPhase * 2) * 0.22) * envPluck * 0.28;
        break;
      case "pluck":
        melodic = Math.tanh((Math.sin(leadPhase) + 0.4 * Math.sin(leadPhase * 3)) * 1.6) * envPluck * 0.25;
        break;
      case "bell":
        melodic = (Math.sin(leadPhase) + 0.5 * Math.sin(leadPhase * 2.756) * Math.exp(-stepPos * 8)) * envPluck * 0.26;
        break;
      case "acid":
        melodic = Math.tanh((2 * ((leadPhase / (2 * Math.PI)) % 1) - 1) * 2.2) * envPluck * 0.22;
        break;
      case "pad":
        melodic = (Math.sin(padPhase) + Math.sin(padPhase2) * 0.7) * 0.16 * (0.65 + 0.35 * Math.sin(t * 0.9));
        break;
      case "drone":
        melodic = (Math.sin(padPhase) * 0.7 + Math.sin(leadPhase * 0.503) * 0.5) * 0.18;
        break;
      case "breaks":
        melodic = Math.sin(leadPhase) * envSoft * 0.22 + (stepIdx % 4 === 2 ? (Math.sin(i * 1.7) * 0.16 * Math.exp(-stepPos * 14)) : 0);
        break;
      case "sub":
      default:
        melodic = (Math.sin(padPhase) * 0.5 + Math.sin(leadPhase) * 0.35) * envPluck * 0.22;
        break;
    }

    // Crisp hi-hat pulse using deterministic hash noise
    const hatTrig = stepIdx % 2 === 1;
    const n = Math.sin(i * 12.9898 + stepIdx * 78.233) * 43758.5453;
    const white = (n - Math.floor(n)) * 2 - 1;
    const hat = hatTrig ? white * Math.exp(-stepPos * 22) * 0.08 : 0;

    // Gentle fade in/out to avoid clicks
    const fadeIn = Math.min(1, t / 0.06);
    const fadeOut = Math.min(1, (preset.durationSec - t) / 0.25);
    const sample = Math.max(-0.95, Math.min(0.95, (kick + bass + melodic + hat) * fadeIn * fadeOut));

    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);

    const bucket = Math.min(peakCount - 1, Math.floor(i / samplesPerPeak));
    const abs = Math.abs(sample);
    if (abs > (peaks[bucket] ?? 0)) peaks[bucket] = abs;
  }

  const maxPeak = Math.max(0.01, ...peaks);
  const normalizedPeaks = peaks.map((p) => Number(Math.max(0.14, Math.min(1, p / maxPeak)).toFixed(3)));

  return {
    wavBytes: new Uint8Array(buffer),
    durationSec: preset.durationSec,
    peaks: normalizedPeaks,
  };
}

export function generateArtistCoverSvg(
  artistName: string,
  accentA: string,
  accentB: string,
  patternIdx: number
): string {
  const safeName = artistName
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .slice(0, 18);

  const shapes: string[] = [
    `<circle cx="200" cy="180" r="118" stroke="${accentA}" stroke-width="2" opacity="0.7"/><circle cx="200" cy="180" r="78" fill="${accentA}" opacity="0.26"/><path d="M40 310 L200 100 L360 310 Z" stroke="${accentB}" stroke-width="1.6" fill="none" opacity="0.6"/>`,
    `<rect x="86" y="76" width="228" height="228" rx="44" stroke="${accentA}" stroke-width="2" transform="rotate(14 200 190)" opacity="0.65"/><circle cx="200" cy="190" r="72" fill="${accentB}" opacity="0.28"/><line x1="60" y1="260" x2="340" y2="120" stroke="#F8F7FC" stroke-opacity="0.45" stroke-width="1.5"/>`,
    `<path d="M40 240 Q120 90 200 190 T360 140" stroke="${accentA}" stroke-width="4" fill="none"/><path d="M40 265 Q120 115 200 215 T360 165" stroke="${accentB}" stroke-width="2" fill="none" opacity="0.8"/><circle cx="200" cy="190" r="46" fill="#08060E" stroke="#F8F7FC" stroke-opacity="0.5"/>`,
    `<polygon points="200,56 322,126 322,266 200,336 78,266 78,126" stroke="${accentA}" stroke-width="2" fill="${accentA}" fill-opacity="0.14"/><polygon points="200,98 286,148 286,244 200,294 114,244 114,148" stroke="${accentB}" stroke-width="1.5" fill="none"/>`,
    `<ellipse cx="200" cy="190" rx="138" ry="52" stroke="${accentA}" stroke-width="2" transform="rotate(-24 200 190)"/><ellipse cx="200" cy="190" rx="138" ry="52" stroke="${accentB}" stroke-width="2" transform="rotate(24 200 190)"/><circle cx="200" cy="190" r="24" fill="#F8F7FC" opacity="0.85"/>`,
    `<rect x="92" y="96" width="32" height="190" rx="16" fill="${accentA}" opacity="0.55"/><rect x="148" y="64" width="32" height="252" rx="16" fill="${accentB}" opacity="0.6"/><rect x="204" y="114" width="32" height="156" rx="16" fill="${accentA}" opacity="0.45"/><rect x="260" y="84" width="32" height="214" rx="16" fill="#F8F7FC" opacity="0.3"/>`,
    `<circle cx="155" cy="175" r="88" fill="${accentA}" opacity="0.35"/><circle cx="245" cy="205" r="88" fill="${accentB}" opacity="0.32"/><circle cx="200" cy="190" r="122" stroke="#F8F7FC" stroke-opacity="0.22" stroke-dasharray="6 10"/>`,
    `<path d="M80 280 C120 80 280 80 320 280" stroke="${accentA}" stroke-width="3" fill="none"/><path d="M120 280 C150 130 250 130 280 280" stroke="${accentB}" stroke-width="2" fill="none"/><circle cx="200" cy="148" r="18" fill="#F8F7FC" opacity="0.9"/>`,
  ];

  const art = shapes[patternIdx % shapes.length] ?? shapes[0]!;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" fill="none">
  <defs>
    <radialGradient id="g${patternIdx}" cx="50%" cy="42%" r="65%">
      <stop offset="0%" stop-color="${accentA}" stop-opacity="0.36"/>
      <stop offset="55%" stop-color="${accentB}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#08060E" stop-opacity="1"/>
    </radialGradient>
  </defs>
  <rect width="400" height="400" fill="#0B0814"/>
  <rect width="400" height="400" fill="url(#g${patternIdx})"/>
  ${art}
  <text x="200" y="362" fill="#F8F7FC" font-family="Manrope, system-ui, sans-serif" font-size="22" font-weight="800" text-anchor="middle" letter-spacing="0.08em">${safeName}</text>
</svg>`;
}
