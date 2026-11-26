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
      const r = faceWidth * 0.17;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `${look.blush}66`);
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
const lumaOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * The lips in the chosen shade itself: each lip pixel takes the shade's color, made lighter or darker by how light
 * that spot of the real lip is (so shine, creases and shadow stay), blended in through a soft-edged mask. Laying the
 * color over the lips (multiplying) would mix it with their natural red: a plum would show as a dark red.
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

  // The lip shape (mouth opening left out), softened at the edges.
  const mask = document.createElement("canvas");
  mask.width = bw;
  mask.height = bh;
  const m = mask.getContext("2d", { willReadFrequently: true })!;
  m.translate(-x0, -y0);
  m.filter = `blur(${Math.max(1, faceWidth * 0.006)}px)`;
  m.beginPath();
  path(m, points, OUTER_LIPS, w, h);
  path(m, points, INNER_LIPS, w, h);
  m.fillStyle = "#fff";
  m.fill("evenodd");
  const alpha = m.getImageData(0, 0, bw, bh).data;

  // How light the lips are on average, so each spot can be lighter or darker than that.
  const src = base.data;
  let sum = 0;
  let count = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const a = alpha[(y * bw + x) * 4 + 3];
      if (a < 128) continue;
      const i = ((y0 + y) * w + (x0 + x)) * 4;
      sum += lumaOf(src[i], src[i + 1], src[i + 2]);
      count++;
    }
  }
  if (!count) return;
  const mean = Math.max(1, sum / count);
  const [r, g, b] = hexRgb(lip);

  const out = ctx.getImageData(x0, y0, bw, bh);
  const d = out.data;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = (y * bw + x) * 4;
      const a = (alpha[k + 3] / 255) * 0.85;
      if (a <= 0) continue;
      const shade = Math.max(0.55, Math.min(1.5, lumaOf(d[k], d[k + 1], d[k + 2]) / mean));
      d[k] = d[k] * (1 - a) + Math.min(255, r * shade) * a;
      d[k + 1] = d[k + 1] * (1 - a) + Math.min(255, g * shade) * a;
      d[k + 2] = d[k + 2] * (1 - a) + Math.min(255, b * shade) * a;
    }
  }
  ctx.putImageData(out, x0, y0);
}
