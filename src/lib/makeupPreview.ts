"use client";

import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

/**
 * A light makeup preview on the person's own portrait, made on their device (free; the photo isn't sent anywhere
 * for this): a lip color and a blush, placed with Google's MediaPipe face landmarks (Apache-2.0, served by Virm,
 * meant for AR effects; it doesn't recognize or identify anyone). Only color is laid over the lips and cheeks, softly,
 * so the face itself is never reshaped.
 */

const WASM_PATH = "/mediapipe/wasm";
const MODEL_PATH = "/mediapipe/face_landmarker.task";
const MAX_SIDE = 900;

// MediaPipe face mesh points: the outer and inner lip edges, the cheek apples, and the face's sides.
const OUTER_LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const INNER_LIPS = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const CHEEKS = [205, 425];
const FACE_SIDES = [234, 454];

let landmarkerPromise: Promise<FaceLandmarker> | null = null;

function loadLandmarker(): Promise<FaceLandmarker> {
  landmarkerPromise ??= (async () => {
    const { FilesetResolver, FaceLandmarker } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks(WASM_PATH);
    const options = (delegate: "GPU" | "CPU") => ({ baseOptions: { modelAssetPath: MODEL_PATH, delegate }, runningMode: "IMAGE" as const, numFaces: 1 });
    try {
      return await FaceLandmarker.createFromOptions(files, options("GPU"));
    } catch {
      return await FaceLandmarker.createFromOptions(files, options("CPU"));
    }
  })();
  landmarkerPromise.catch(() => (landmarkerPromise = null));
  return landmarkerPromise;
}

export type MakeupCanvas = { canvas: HTMLCanvasElement; base: ImageData; points: NormalizedLandmark[] };

/** Finds the face once per portrait. Null when no face is found, so the page can say so. */
export async function prepareMakeup(portraitUrl: string): Promise<MakeupCanvas | null> {
  const [landmarker, blob] = await Promise.all([loadLandmarker(), fetch(portraitUrl).then((r) => r.blob())]);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const points = landmarker.detect(canvas).faceLandmarks[0];
  if (!points) return null;
  return { canvas, base: ctx.getImageData(0, 0, canvas.width, canvas.height), points };
}

function path(ctx: CanvasRenderingContext2D, points: NormalizedLandmark[], ids: number[], w: number, h: number) {
  ids.forEach((id, i) => {
    const x = points[id].x * w;
    const y = points[id].y * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

/** Draws the portrait with the chosen lip color and blush (either may be left out). */
export function drawMakeup(target: HTMLCanvasElement, prepared: MakeupCanvas, look: { lip?: string; blush?: string }) {
  const { base, points } = prepared;
  const w = base.width;
  const h = base.height;
  target.width = w;
  target.height = h;
  const ctx = target.getContext("2d")!;
  ctx.putImageData(base, 0, 0);
  const faceWidth = Math.abs(points[FACE_SIDES[1]].x - points[FACE_SIDES[0]].x) * w;

  if (look.blush) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    for (const id of CHEEKS) {
      const x = points[id].x * w;
      const y = points[id].y * h;
      const r = faceWidth * 0.15;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      // A soft wash, strongest on the apple of the cheek, never a painted circle.
      g.addColorStop(0, `${look.blush}38`);
      g.addColorStop(0.55, `${look.blush}1c`);
      g.addColorStop(1, `${look.blush}00`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  if (look.lip) paintLips(ctx, base, points, look.lip, faceWidth);
}

const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// sRGB ⇄ CIELAB (D65), so color can change while each spot keeps its own lightness.
const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const unlin = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

function toLab(r: number, g: number, b: number): [number, number, number] {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function fromLab(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const X = fInv(fy + a / 500) * 0.95047;
  const Y = fInv(fy);
  const Z = fInv(fy - b / 200) * 1.08883;
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  return [
    clamp(unlin(3.2406 * X - 1.5372 * Y - 0.4986 * Z)),
    clamp(unlin(-0.9689 * X + 1.8758 * Y + 0.0415 * Z)),
    clamp(unlin(0.0557 * X - 0.204 * Y + 1.057 * Z)),
  ];
}

/**
 * The lips in the chosen shade, the way lipstick looks: the lips' own hue and colorfulness move to the shade's,
 * their lightness moves only part of the way (so shine, creases and shadow stay exactly where they were), and the
 * edges fade softly just inside the lip line. Nothing is painted flat.
 */
function paintLips(ctx: CanvasRenderingContext2D, base: ImageData, points: NormalizedLandmark[], lip: string, faceWidth: number) {
  const w = base.width;
  const h = base.height;
  const xs = OUTER_LIPS.map((id) => points[id].x * w);
  const ys = OUTER_LIPS.map((id) => points[id].y * h);
  const pad = Math.ceil(faceWidth * 0.03);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const x1 = Math.min(w, Math.ceil(Math.max(...xs)) + pad);
  const y1 = Math.min(h, Math.ceil(Math.max(...ys)) + pad);
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 2 || bh < 2) return;

  // The lip shape (mouth opening left out), softened; only its inner part counts fully, so nothing spills past the lips.
  const mask = document.createElement("canvas");
  mask.width = bw;
  mask.height = bh;
  const m = mask.getContext("2d", { willReadFrequently: true })!;
  m.translate(-x0, -y0);
  m.filter = `blur(${Math.max(1, faceWidth * 0.008)}px)`;
  m.beginPath();
  path(m, points, OUTER_LIPS, w, h);
  path(m, points, INNER_LIPS, w, h);
  m.fillStyle = "#fff";
  m.fill("evenodd");
  const maskData = m.getImageData(0, 0, bw, bh).data;
  const weight = (k: number) => Math.max(0, Math.min(1, (maskData[k + 3] - 90) / 140));

  const out = ctx.getImageData(x0, y0, bw, bh);
  const d = out.data;
  // The lips' average color, measured where the mask is solid.
  let n = 0;
  let mL = 0;
  let mA = 0;
  let mB = 0;
  const labs = new Float32Array(bw * bh * 3);
  for (let p = 0, k = 0; p < bw * bh; p++, k += 4) {
    const [L, A, B] = toLab(d[k], d[k + 1], d[k + 2]);
    labs[p * 3] = L;
    labs[p * 3 + 1] = A;
    labs[p * 3 + 2] = B;
    if (weight(k) > 0.9) {
      n++;
      mL += L;
      mA += A;
      mB += B;
    }
  }
  if (!n) return;
  mL /= n;
  mA /= n;
  mB /= n;
  const [tL, tA, tB] = toLab(...hexRgb(lip));

  for (let p = 0, k = 0; p < bw * bh; p++, k += 4) {
    const wgt = weight(k) * 0.9;
    if (wgt <= 0) continue;
    const L = labs[p * 3];
    // Lightness: the lips' own light and shade, shifted part of the way towards the shade's lightness.
    const nL = L + (tL - mL) * 0.6;
    // Color: the shade's, with the lips' own small variations kept.
    const nA = tA + (labs[p * 3 + 1] - mA) * 0.4;
    const nB = tB + (labs[p * 3 + 2] - mB) * 0.4;
    const [r, g, b] = fromLab(nL, nA, nB);
    d[k] = d[k] * (1 - wgt) + r * wgt;
    d[k + 1] = d[k + 1] * (1 - wgt) + g * wgt;
    d[k + 2] = d[k + 2] * (1 - wgt) + b * wgt;
  }
  ctx.putImageData(out, x0, y0);
}
