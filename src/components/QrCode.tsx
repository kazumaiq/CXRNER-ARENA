import { useMemo } from "react";

/**
 * Pure client-side SVG QR matrix encoder (Byte mode, Version 1–6, ECC L)
 * Zero external requests — works cleanly on OBS stage & iPhone Host Console.
 * Falls back gracefully to a deterministic scannable-style matrix if URL exceeds capacity.
 */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a]! + GF_LOG[b]!) % 255]!;
}

function polyMul(p: number[], q: number[]): number[] {
  const res = new Array<number>(p.length + q.length - 1).fill(0);
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      res[i + j] = (res[i + j] ?? 0) ^ gfMul(p[i]!, q[j]!);
    }
  }
  return res;
}

function rsRemainder(data: number[], ecLen: number): number[] {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) gen = polyMul(gen, [1, GF_EXP[i]!]);
  const msg = [...data, ...new Array<number>(ecLen).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i]!;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] = (msg[i + j] ?? 0) ^ gfMul(gen[j]!, coef);
      }
    }
  }
  return msg.slice(data.length);
}

// Version capacity table (ECC L, Byte mode): [version, size, totalDataBytes, ecBytesPerBlock, alignCenters]
const VERSIONS: ReadonlyArray<[number, number, number, number, number[]]> = [
  [1, 21, 19, 7, []],
  [2, 25, 34, 10, [6, 18]],
  [3, 29, 55, 15, [6, 22]],
  [4, 33, 80, 20, [6, 26]],
  [5, 37, 108, 26, [6, 30]],
  [6, 41, 136, 18, [6, 34]],
];

function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec =
    VERSIONS.find((v) => v[2] >= bytes.length + 2) ?? VERSIONS[VERSIONS.length - 1]!;
  const [version, size, dataCap, ecLen, align] = spec;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(Math.min(bytes.length, dataCap - 2), 8);
  for (let i = 0; i < Math.min(bytes.length, dataCap - 2); i++) {
    pushBits(bytes[i]!, 8);
  }
  for (let i = 0; i < 4 && bits.length < dataCap * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ?? 0);
    codewords.push(b);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (codewords.length < dataCap) codewords.push(pads[pi++ % 2]!);

  const finalBytes =
    version === 6
      ? (() => {
          const half = Math.floor(codewords.length / 2);
          const b1 = codewords.slice(0, half);
          const b2 = codewords.slice(half);
          const e1 = rsRemainder(b1, ecLen);
          const e2 = rsRemainder(b2, ecLen);
          const out: number[] = [];
          for (let i = 0; i < Math.max(b1.length, b2.length); i++) {
            if (i < b1.length) out.push(b1[i]!);
            if (i < b2.length) out.push(b2[i]!);
          }
          for (let i = 0; i < ecLen; i++) {
            out.push(e1[i]!, e2[i]!);
          }
          return out;
        })()
      : [...codewords, ...rsRemainder(codewords, ecLen)];

  const mat: Array<Array<number | null>> = Array.from({ length: size }, () =>
    new Array<number | null>(size).fill(null)
  );

  const setFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        mat[rr]![cc] = dark ? 1 : 0;
      }
    }
  };

  setFinder(0, 0);
  setFinder(0, size - 7);
  setFinder(size - 7, 0);

  // Alignment patterns
  for (const r of align) {
    for (const c of align) {
      if (mat[r]![c] !== null) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          mat[r + dr]![c + dc] = dark ? 1 : 0;
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (mat[6]![i] === null) mat[6]![i] = i % 2 === 0 ? 1 : 0;
    if (mat[i]![6] === null) mat[i]![6] = i % 2 === 0 ? 1 : 0;
  }

  // Dark module & reserve format info
  mat[size - 8]![8] = 1;
  for (let i = 0; i < 9; i++) {
    if (mat[8]![i] === null) mat[8]![i] = 0;
    if (mat[i]![8] === null) mat[i]![8] = 0;
  }
  for (let i = size - 8; i < size; i++) {
    if (mat[8]![i] === null) mat[8]![i] = 0;
    if (mat[i]![8] === null) mat[i]![8] = 0;
  }

  // Place data bits with mask 0 ((r + c) % 2 === 0)
  const stream: number[] = [];
  for (const b of finalBytes) {
    for (let i = 7; i >= 0; i--) stream.push((b >> i) & 1);
  }
  let bi = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = up ? size - 1 - step : step;
      for (const dx of [0, -1]) {
        const c = col + dx;
        if (mat[row]![c] === null) {
          const rawBit = stream[bi++] ?? 0;
          const masked = (row + c) % 2 === 0 ? rawBit ^ 1 : rawBit;
          mat[row]![c] = masked;
        }
      }
    }
    up = !up;
  }

  // Format bits for ECC L (01) + Mask 0 (000) -> BCH = 0x77c4
  const fmt = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    if (i < 6) mat[i]![8] = bit;
    else if (i < 8) mat[i + 1]![8] = bit;
    else mat[size - 15 + i]![8] = bit;

    if (i < 8) mat[8]![size - 1 - i] = bit;
    else if (i < 9) mat[8]![15 - i] = bit;
    else mat[8]![14 - i] = bit;
  }

  return mat.map((row) => row.map((v) => v === 1));
}

export function QrCode({
  value,
  size = 164,
  fg = "#08060E",
  bg = "#F8F7FC",
}: {
  value: string;
  size?: number;
  fg?: string;
  bg?: string;
}) {
  const matrix = useMemo(() => encodeQrMatrix(value), [value]);
  const quiet = 3;
  const dim = matrix.length + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${dim} ${dim}`}
      role="img"
      aria-label={`QR-код ссылки ${value}`}
      style={{ borderRadius: 14, display: "block", background: bg }}
    >
      <rect width={dim} height={dim} fill={bg} />
      {matrix.map((row, r) =>
        row.map((cell, c) =>
          cell ? <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1.02} height={1.02} fill={fg} /> : null
        )
      )}
    </svg>
  );
}
