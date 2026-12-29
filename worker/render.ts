import { Buffer } from "node:buffer";
import { deflateSync } from "node:zlib";
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import moduleSvg from "@resvg/resvg-wasm/index_bg.wasm";
import decode, { init } from "@jsquash/webp/decode.js";
import moduleWebp from "@jsquash/webp/codec/dec/webp_dec.wasm";
import oswald from "@expo-google-fonts/oswald/700Bold/Oswald_700Bold.ttf?inline";
import unbounded from "@expo-google-fonts/unbounded/700Bold/Unbounded_700Bold.ttf?inline";

let renderer: Promise<void> | undefined;
let decoder: Promise<void> | undefined;
const fonts = [oswald, unbounded].map(uri => Buffer.from(uri.split(",")[1]!, "base64"));

export async function posterPng(svg: string) {
  await (renderer ??= initWasm(moduleSvg));
  const doc = new Resvg(svg, {font: {fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Oswald"}});
  try {
    const rendered = doc.render();
    try { return rendered.asPng(); } finally { rendered.free(); }
  } finally { doc.free(); }
}
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

// resvg accepts PNG/JPEG. Limit decoded WebP artwork to the size used on the poster.
export async function webpPng(bytes: ArrayBuffer, limit: number) {
  await (decoder ??= init(moduleWebp as Parameters<typeof init>[0]));
  const { data, width, height } = await decode(bytes);
  const scale = Math.max(1, Math.max(width, height) / limit);
  const w = Math.max(1,Math.floor(width / scale)), h = Math.max(1,Math.floor(height / scale));
  const raw = Buffer.alloc(h * (w * 4 + 1));
  const src = new Uint32Array(data.buffer, data.byteOffset, width * height);
  for (let y=0; y<h; y++) {
    const row = Math.floor(y * scale) * width;
    for (let x=0; x<w; x++) raw.writeUInt32LE(src[row + Math.floor(x * scale)]!, y * (w*4+1) + 1 + x*4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w); header.writeUInt32BE(h,4); header[8]=8; header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw,{level:2})),pngChunk("IEND",new Uint8Array())]);
}
