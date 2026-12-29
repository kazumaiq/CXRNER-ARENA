// A small linear offset keeps bass bands distinct at 44.1/48 kHz.
export const FFT_SIZE = 4096;
export function splitSpectrum(bins: Float32Array, rate: number, out: Uint8Array) {
  const hz = rate / (bins.length * 2);
  const top = Math.min(20000, rate / 2);
  const end = Math.min(bins.length, Math.floor(top / hz) + 1);
  let from = Math.max(1, Math.round(20 / hz));
  for (let i = 0; i < out.length; i++) {
    const edge = 150 * ((top + 130) / 150) ** ((i + 1) / out.length) - 130;
    const to = i === out.length - 1 ? end : Math.min(end, Math.max(from + 1, Math.round(edge / hz)));
    let peak = -Infinity;
    for (let j = from; j < to; j++) peak = Math.max(peak, bins[j]!);
    // Compensate for the usual downward tilt of music at higher frequencies.
    const level = (peak + 78 + 12 * i / out.length) / 65;
    out[i] = Math.round(255 * Math.max(0, Math.min(1, level)));
    from = to;
  }
}
