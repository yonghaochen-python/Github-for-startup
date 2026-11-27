/**
 * Colors measured from the AI Stylist portrait on the person's device (lib/colorMeasure), sent along when an analysis
 * is made. Measured from the real pixels of the skin, hair, eyes and lips, and corrected for the light's color using
 * the whites of the eyes, so warm lamps or cool shade don't pass for the person's own coloring. They only guide the
 * AI (never decide anything else), so they're checked loosely here and dropped when they don't make sense.
 */

export type MeasuredColor = {
  /** Corrected for the light (when the eye whites allowed it). */
  hex: string;
  /** As the photo shows it. */
  rawHex: string;
  /** CIELAB lightness 0–100, chroma, and hue angle in degrees (of the corrected color). */
  L: number;
  C: number;
  h: number;
};

export type LightCast = "neutral" | "warm" | "cool" | "green" | "magenta" | "unknown";

export type ColorMeasure = {
  lighting: {
    /** The light's color, read from the eye whites. */
    cast: LightCast;
    /** 0 (none) to 1 (very strong). */
    strength: number;
    /** Whether the colors below were corrected for it. */
    corrected: boolean;
    /** Average brightness of the face, 0–100 (CIELAB lightness of the skin as the photo shows it). */
    faceBrightness: number;
    /** False when the eye whites can't be seen (sunglasses, closed eyes, deep shadow). */
    eyesVisible: boolean;
    /** Sunglasses (or something dark) over the eyes. */
    eyesCovered: boolean;
  };
  skin: MeasuredColor;
  hair: MeasuredColor | null;
  eyes: MeasuredColor | null;
  lips: MeasuredColor | null;
  /** Lightness differences, 0–100: skin vs hair, skin vs eyes. */
  contrast: { skinHair: number | null; skinEyes: number | null };
};

const HEX = /^#[0-9A-F]{6}$/;
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : null);

function cleanColor(raw: unknown): MeasuredColor | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const hex = typeof c.hex === "string" ? c.hex.toUpperCase() : "";
  const rawHex = typeof c.rawHex === "string" ? c.rawHex.toUpperCase() : "";
  const L = num(c.L, 0, 100);
  const C = num(c.C, 0, 150);
  const h = num(c.h, 0, 360);
  if (!HEX.test(hex) || !HEX.test(rawHex) || L === null || C === null || h === null) return null;
  return { hex, rawHex, L, C, h };
}

const CASTS: LightCast[] = ["neutral", "warm", "cool", "green", "magenta", "unknown"];

/** What the browser sent, if it makes sense; otherwise null (the analysis then reads the photo alone). */
export function cleanColorMeasure(raw: unknown): ColorMeasure | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const skin = cleanColor(m.skin);
  const lighting = m.lighting as Record<string, unknown> | undefined;
  if (!skin || !lighting) return null;
  const contrast = (m.contrast ?? {}) as Record<string, unknown>;
  return {
    lighting: {
      cast: CASTS.includes(lighting.cast as LightCast) ? (lighting.cast as LightCast) : "unknown",
      strength: num(lighting.strength, 0, 1) ?? 0,
      corrected: lighting.corrected === true,
      faceBrightness: num(lighting.faceBrightness, 0, 100) ?? skin.L,
      eyesVisible: lighting.eyesVisible !== false,
      eyesCovered: lighting.eyesCovered === true,
    },
    skin,
    hair: cleanColor(m.hair),
    eyes: cleanColor(m.eyes),
    lips: cleanColor(m.lips),
    contrast: { skinHair: num(contrast.skinHair, 0, 100), skinEyes: num(contrast.skinEyes, 0, 100) },
  };
}

/** The measurements as a few lines for the AI. */
export function describeMeasure(m: ColorMeasure): string {
  const line = (label: string, c: MeasuredColor | null) =>
    c ? `${label}: ${c.hex}${c.rawHex !== c.hex ? ` (photo shows ${c.rawHex})` : ""}; lightness ${c.L}, chroma ${c.C}, hue angle ${c.h}°` : `${label}: not measured`;
  const light = m.lighting;
  return [
    `Light in the photo: ${light.cast === "unknown" ? "couldn't be read (eye whites not clear)" : `${light.cast}${light.cast !== "neutral" ? `, strength ${light.strength} of 1` : ""}`}${light.corrected ? "; the colors below are corrected for it" : "; the colors below are as the photo shows them"}. Face brightness ${light.faceBrightness} of 100.`,
    ...(light.eyesVisible ? [] : ["The eyes can't be seen (sunglasses, closed eyes or deep shadow): eye color unknown, and the light couldn't be checked against the eye whites."]),
    line("Skin (cheeks)", m.skin),
    line("Hair (approximate: may include background or hair color treatments)", m.hair),
    line("Eyes (iris)", m.eyes),
    line("Lips (may include lip makeup)", m.lips),
    `Lightness contrast: skin vs hair ${m.contrast.skinHair ?? "?"}, skin vs eyes ${m.contrast.skinEyes ?? "?"} (0–100; roughly under 25 low, 25–45 medium, over 45 high).`,
  ].join("\n");
}
