"use client";

import { findFace, loadFaceLandmarker, type Pt } from "@/lib/keepFace";
import type { ColorMeasure, LightCast, MeasuredColor } from "@/lib/colorMeasureTypes";

/**
 * Measures the person's coloring from their AI Stylist portrait, on the device (nothing is sent anywhere for this;
 * free). MediaPipe's face landmarks (the same model that keeps faces in try-ons) find the cheeks, the eyes and their
 * whites, the lips and the hair just above the forehead; their real pixel colors are averaged, leaving out shadows and
 * shine. The whites of the eyes are nearly neutral in any face, so their tint shows the light's color (a warm lamp,
 * cool shade): every color is corrected by it before the AI reads it. Returns null when no face is found.
 */

// MediaPipe face mesh points.
const CHEEKS = [50, 280, 205, 425];
const FOREHEAD_TOP = 10;
const CHIN = 152;
const FACE_SIDES = [234, 454];
const TEMPLES = [54, 284];
const LEFT_EYE = { iris: 468, irisEdge: 469, corners: [33, 133] };
const RIGHT_EYE = { iris: 473, irisEdge: 474, corners: [263, 362] };
const UPPER_LIP = [0, 13];
const LOWER_LIP = [14, 17];

type RGB = [number, number, number];

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The pixels in a circle. */
function patch(img: ImageData, c: Pt, r: number): RGB[] {
  const out: RGB[] = [];
  const rr = Math.max(1, r);
  for (let y = Math.floor(c.y - rr); y <= Math.ceil(c.y + rr); y++) {
    for (let x = Math.floor(c.x - rr); x <= Math.ceil(c.x + rr); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height || (x - c.x) ** 2 + (y - c.y) ** 2 > rr * rr) continue;
      const i = (y * img.width + x) * 4;
      out.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
    }
  }
  return out;
}

const luma = ([r, g, b]: RGB) => 0.299 * r + 0.587 * g + 0.114 * b;

/** The middle of the pixels by brightness (no shadows, no shine), averaged. */
function middle(px: RGB[], low = 0.2, high = 0.8): RGB | null {
  if (px.length < 6) return null;
  const sorted = [...px].sort((a, b) => luma(a) - luma(b));
  const part = sorted.slice(Math.floor(sorted.length * low), Math.max(Math.floor(sorted.length * low) + 1, Math.ceil(sorted.length * high)));
  const sum = part.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]] as RGB, [0, 0, 0] as RGB);
  return [sum[0] / part.length, sum[1] / part.length, sum[2] / part.length];
}

// sRGB → CIELAB (D65).
function toLab([r, g, b]: RGB): { L: number; a: number; b: number } {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return { L: 116 * f(Y) - 16, a: 500 * (f(X) - f(Y)), b: 200 * (f(Y) - f(Z)) };
}

const hex = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const round1 = (v: number) => Math.round(v * 10) / 10;

function measured(raw: RGB, gains: RGB): MeasuredColor {
  const fixed: RGB = [raw[0] * gains[0], raw[1] * gains[1], raw[2] * gains[2]];
  const lab = toLab(fixed);
  const h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  return { hex: hex(fixed), rawHex: hex(raw), L: round1(lab.L), C: round1(Math.hypot(lab.a, lab.b)), h: round1(h < 0 ? h + 360 : h) };
}

/**
 * The light's color from the eye whites, and the per-channel gains that make them neutral again. Real eye whites are a
 * touch warm, so they're corrected towards that, not pure gray. Only when they're clear (bright, not tiny).
 */
function lightFrom(eyeWhite: RGB | null): { cast: LightCast; strength: number; gains: RGB; corrected: boolean } {
  if (!eyeWhite) return { cast: "unknown", strength: 0, gains: [1, 1, 1], corrected: false };
  const target: RGB = [1.03, 1, 0.95];
  const mean = (eyeWhite[0] + eyeWhite[1] + eyeWhite[2]) / 3;
  const seen: RGB = [eyeWhite[0] / mean, eyeWhite[1] / mean, eyeWhite[2] / mean];
  const tMean = (target[0] + target[1] + target[2]) / 3;
  const clamp = (v: number) => Math.max(0.75, Math.min(1.33, v));
  const gains: RGB = [clamp(target[0] / tMean / seen[0]), clamp(target[1] / tMean / seen[1]), clamp(target[2] / tMean / seen[2])];
  // How far the light is from neutral, by the shift it needed.
  const warmth = seen[0] / target[0] - seen[2] / target[2]; // + warm (yellow/orange), − cool (blue)
  const green = seen[1] / target[1] - (seen[0] / target[0] + seen[2] / target[2]) / 2; // + green, − magenta
  const strength = Math.min(1, Math.max(Math.abs(warmth), Math.abs(green) * 1.5) / 0.35);
  let cast: LightCast = "neutral";
  if (strength >= 0.15) cast = Math.abs(warmth) >= Math.abs(green) * 1.5 ? (warmth > 0 ? "warm" : "cool") : green > 0 ? "green" : "magenta";
  return { cast, strength: round1(strength), gains, corrected: true };
}

/** The eye white beside one iris: the brightest, least colorful pixels between the iris and each corner. */
function eyeWhitePixels(img: ImageData, pts: Pt[], eye: typeof LEFT_EYE): RGB[] {
  const iris = pts[eye.iris];
  const irisR = dist(iris, pts[eye.irisEdge]);
  // Too small to tell the eye white from the lashes and shadow around it (a face far from the camera).
  if (!iris || !(irisR >= 3.5)) return [];
  const px = eye.corners.flatMap((c) => patch(img, lerp(iris, pts[c], 0.55), Math.max(1, irisR * 0.35)));
  const sat = ([r, g, b]: RGB) => Math.max(r, g, b) - Math.min(r, g, b);
  return px.sort((a, b) => luma(b) - sat(b) - (luma(a) - sat(a))).slice(0, Math.max(3, Math.floor(px.length / 2)));
}

/** The iris without the pupil or shine. */
function irisPixels(img: ImageData, pts: Pt[], eye: typeof LEFT_EYE): RGB[] {
  const iris = pts[eye.iris];
  const irisR = dist(iris, pts[eye.irisEdge]);
  if (!(irisR > 1)) return [];
  return patch(img, iris, irisR * 0.85).filter((p) => {
    const l = luma(p);
    return l < 200;
  });
}

/** Loads a picture at a size that's sharp enough for the eyes but quick to read. */
async function pixelsOf(photo: Blob): Promise<{ bitmap: ImageBitmap; img: ImageData; scale: number }> {
  const bitmap = await createImageBitmap(photo);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { bitmap, img: ctx.getImageData(0, 0, canvas.width, canvas.height), scale };
}

export async function measureColors(photo: Blob): Promise<ColorMeasure | null> {
  const [landmarker, { bitmap, img, scale }] = await Promise.all([loadFaceLandmarker(), pixelsOf(photo)]);
  try {
    const found = findFace(landmarker, bitmap);
    if (!found) return null;
    const pts = found.map((p) => ({ x: p.x * scale, y: p.y * scale }));
    const faceW = dist(pts[FACE_SIDES[0]], pts[FACE_SIDES[1]]);
    const faceH = dist(pts[FOREHEAD_TOP], pts[CHIN]);

    const skinRaw = middle(CHEEKS.flatMap((i) => patch(img, pts[i], faceW * 0.05)), 0.25, 0.75);
    if (!skinRaw) return null;
    const eyeWhite = middle([...eyeWhitePixels(img, pts, LEFT_EYE), ...eyeWhitePixels(img, pts, RIGHT_EYE)], 0, 1);
    // Where the eye whites should be, nothing light: sunglasses, closed eyes or deep shadow. The eyes' color can't be
    // read then either (it would be the lenses).
    const eyesVisible = Boolean(eyeWhite && luma(eyeWhite) >= Math.max(70, luma(skinRaw) * 0.9));
    // Sunglasses (or anything dark over the eyes): the whole eye area, corner to corner, much darker than the skin.
    // Small eyes in a far-away photo or closed eyes don't look like this, so they aren't mistaken for it.
    const eyeArea = [LEFT_EYE, RIGHT_EYE].flatMap((eye) => {
      const [a, b] = eye.corners.map((c) => pts[c]);
      return patch(img, lerp(a, b, 0.5), Math.max(2, dist(a, b) * 0.45));
    });
    const eyeAreaLuma = eyeArea.length ? eyeArea.reduce((sum, p) => sum + luma(p), 0) / eyeArea.length : 255;
    const eyesCovered = !eyesVisible && eyeAreaLuma < luma(skinRaw) * 0.5;
    const light = lightFrom(eyesVisible ? eyeWhite : null);
    const eyesRaw = eyesVisible ? middle([...irisPixels(img, pts, LEFT_EYE), ...irisPixels(img, pts, RIGHT_EYE)], 0.15, 0.7) : null;
    const lipsRaw = middle([...patch(img, lerp(pts[UPPER_LIP[0]], pts[UPPER_LIP[1]], 0.5), faceW * 0.02), ...patch(img, lerp(pts[LOWER_LIP[0]], pts[LOWER_LIP[1]], 0.5), faceW * 0.025)]);

    // Hair: just above the top of the forehead, and above each temple, pointing away from the chin.
    const up = { x: (pts[FOREHEAD_TOP].x - pts[CHIN].x) / faceH, y: (pts[FOREHEAD_TOP].y - pts[CHIN].y) / faceH };
    const above = (p: Pt, k: number): Pt => ({ x: p.x + up.x * faceH * k, y: p.y + up.y * faceH * k });
    const hairPx = [above(pts[FOREHEAD_TOP], 0.12), ...TEMPLES.map((i) => above(pts[i], 0.1))].flatMap((c) => patch(img, c, faceW * 0.05));
    let hairRaw = middle(hairPx, 0.1, 0.7);
    // Too close to the skin: probably forehead or a bald or shaved head, not hair.
    if (hairRaw && Math.abs(toLab(hairRaw).L - toLab(skinRaw).L) < 6 && Math.hypot(toLab(hairRaw).a - toLab(skinRaw).a, toLab(hairRaw).b - toLab(skinRaw).b) < 8) hairRaw = null;

    const skin = measured(skinRaw, light.gains);
    const hair = hairRaw ? measured(hairRaw, light.gains) : null;
    const eyes = eyesRaw ? measured(eyesRaw, light.gains) : null;
    const lips = lipsRaw ? measured(lipsRaw, light.gains) : null;
    return {
      lighting: { cast: light.cast, strength: light.strength, corrected: light.corrected, faceBrightness: round1(toLab(skinRaw).L), eyesVisible, eyesCovered },
      skin,
      hair,
      eyes,
      lips,
      contrast: { skinHair: hair ? round1(Math.abs(skin.L - hair.L)) : null, skinEyes: eyes ? round1(Math.abs(skin.L - eyes.L)) : null },
    };
  } finally {
    bitmap.close();
  }
}
