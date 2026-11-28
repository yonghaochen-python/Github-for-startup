import { anthropic, OUTFIT_MODEL, firstText } from "@/lib/anthropic";
import { isDevMode } from "@/lib/auth";
import { COLOR_FAMILIES, COLOR_RATINGS, SEASONS, isHex, type Adornment, type ColorExtra, type ColorFamily, type NotedSwatch, type RatedSwatch, type Season } from "@/lib/studioColor";
import type { StudioReportData } from "@/lib/studioModules";
import type { MakeupExtra, MakeupShade } from "@/lib/studioMakeup";
import { HAIR_DIMENSIONS, HAIR_FAMILIES, type HairDimension, type HairExtra, type HairRating } from "@/lib/studioHair";
import type { StyleExtra } from "@/lib/studioStyle";
import { LOOK_PROPERTIES, LOOK_RULES, cleanLook, inventoryOf, practiceLook, type StyledLook, type StyledPiece } from "@/lib/closetLook";
import type { ClothingItem } from "@/generated/prisma/client";
import { describeMeasure, type ColorMeasure } from "@/lib/colorMeasureTypes";

/**
 * The real Studio analyses: one AI call per module, reading the person's portrait and returning a structured report.
 * Text only (no image generation). Practice mode (no AI, no cost) on a local copy of the app or when no AI key is
 * set, so the pages can be tried for free.
 */

export type Analysis = { data: StudioReportData; practice: boolean; inputTokens?: number; outputTokens?: number; costMicros?: number };

export class PortraitUnusableError extends Error {}

/**
 * Practice reports (no AI, no cost) on this computer, unless STYLIST_REAL_AI=1 is set in .env to test real ones here
 * (each then costs what it does on the live site); and anywhere without an AI key.
 */
export const inPracticeMode = (): boolean => (isDevMode() && process.env.STYLIST_REAL_AI !== "1") || !process.env.ANTHROPIC_API_KEY;

/** Claude Sonnet 5's price as Virm's cost estimates use it (lib/businessCosts): $2 / $10 per million tokens in / out. */
const costMicros = (input: number, output: number) => input * 2 + output * 10;

const RESPECT = [
  "You are a warm, experienced color analyst and stylist writing for a premium fashion magazine.",
  "Describe only what is visible, neutrally and kindly. Never comment on attractiveness, weight, age, ethnicity, or",
  "personality, and never suggest changing someone's natural features. Seasonal color analysis is a styling tool,",
  "not science: present it as an informed recommendation. Lighting, filters and makeup can mislead; say so in the",
  "limits when they might, and lower your confidence when the photo is unclear.",
].join(" ");

const swatchSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    hex: { type: "string", description: "#RRGGBB" },
    note: { type: "string", description: "A few words on how it works with their coloring" },
  },
  required: ["name", "hex", "note"],
  additionalProperties: false,
};
const seasonRef = {
  type: "object",
  properties: { season: { type: "string", enum: [...SEASONS] }, subtype: { type: "string", description: "e.g. 'Soft Autumn', 'Light Spring'" } },
  required: ["season", "subtype"],
  additionalProperties: false,
};

const ratedSwatchSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    hex: { type: "string", description: "#RRGGBB" },
    rating: { type: "string", enum: [...COLOR_RATINGS], description: "best: lights them up; good: works; less: less flattering near the face" },
    note: {
      type: "string",
      description: "Always, for every rating (best, good and less): why, in a few words, by what it does to their face (e.g. brightens the skin, makes the eyes stand out; or casts shadows, looks gray against the skin)",
    },
  },
  required: ["name", "hex", "rating", "note"],
  additionalProperties: false,
};

const closetPickSchema = {
  type: "object",
  properties: { id: { type: "string" }, note: { type: "string", description: "A few words: why, in terms of their coloring" } },
  required: ["id", "note"],
  additionalProperties: false,
};

const COLOR_SCHEMA = {
  type: "object",
  properties: {
    lightingRead: {
      type: "string",
      description: "First: what the light in the photo is doing (its color and direction, filters, makeup) and how you allowed for it",
    },
    observations: {
      type: "string",
      description: "Then, before choosing anything: the skin (surface and undertone), hair and eyes as they really are, their depth, softness and contrast",
    },
    lightingReliable: {
      type: "boolean",
      description:
        "False when the light can't be trusted enough to read their natural coloring: a strong colored cast with nothing trustworthy to check it against, mixed light (e.g. warm lamp on one side, window on the other), heavy filters or beauty mode, or a face that's very dark or washed out",
    },
    photoUsable: { type: "boolean", description: "False if no face is clearly visible, or the light can't be trusted (lightingReliable false)" },
    photoIssue: { type: "string", description: "When not usable: what to change, kindly and specifically (e.g. 'face a window in daylight, no lamps or filters'); else empty" },
    seasons: {
      type: "array",
      description: "All four seasons, each scored 0-100 for how well its palette harmonizes with them",
      items: {
        type: "object",
        properties: { season: { type: "string", enum: [...SEASONS] }, score: { type: "integer" }, note: { type: "string", description: "One short sentence" } },
        required: ["season", "score", "note"],
        additionalProperties: false,
      },
    },
    primary: seasonRef,
    hasSecondary: { type: "boolean" },
    secondary: seasonRef,
    characteristics: {
      type: "object",
      properties: {
        undertone: { type: "string", description: "warm, cool, neutral or olive, with a word of nuance" },
        value: { type: "string", description: "light, medium or deep" },
        chroma: { type: "string", description: "soft/muted or clear/bright" },
        contrast: { type: "string", description: "low, medium or high, between skin, hair and eyes" },
      },
      required: ["undertone", "value", "chroma", "contrast"],
      additionalProperties: false,
    },
    headline: { type: "string", description: "A short editorial headline for their palette, 3-6 words" },
    summary: { type: "string", description: "Two or three sentences: their coloring and the recommendation" },
    explanation: { type: "string", description: "Why this season: what in their skin, hair and eyes points to it" },
    keywords: { type: "array", items: { type: "string" }, description: "4 to 6 aesthetic keywords for the palette (not personality)" },
    howToWear: { type: "string", description: "Two sentences of practical advice: where to place colors, combining them" },
    palette: {
      type: "array",
      description:
        "Their full palette, every family once: reds, pinks, oranges, yellows, greens, blues, purples, browns, neutrals. 3 to 5 colors per family covering its range (light to deep, soft to bright), each rated for them. Neutrals must include their black, white, grey, beige/ivory and navy (rated honestly, e.g. charcoal best and pure black less).",
      items: {
        type: "object",
        properties: {
          family: { type: "string", enum: [...COLOR_FAMILIES] },
          colors: { type: "array", items: ratedSwatchSchema },
        },
        required: ["family", "colors"],
        additionalProperties: false,
      },
    },
    jewelry: {
      type: "array",
      description:
        "8 to 12 jewelry metals and gemstones of any kind (e.g. gold, silver, platinum, rose gold, copper, brass, pearl, opal, moonstone, emerald, sapphire, ruby, amethyst, turquoise, jade, garnet, topaz, aquamarine, onyx, citrine, peridot, tanzanite, diamond), chosen and rated for their coloring",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          kind: { type: "string", enum: ["metal", "gem"] },
          hex: { type: "string", description: "#RRGGBB, the color it shows" },
          rating: { type: "string", enum: [...COLOR_RATINGS] },
          why: { type: "string", description: "One short sentence on how it works with their coloring" },
        },
        required: ["name", "kind", "hex", "rating", "why"],
        additionalProperties: false,
      },
    },
    hairColors: { type: "array", items: ratedSwatchSchema, description: "4 to 6 hair-color directions (natural to bolder), rated for them" },
    closetBest: { type: "array", items: closetPickSchema, description: "Up to 6 pieces from their closet in their best colors, best first (empty if none)" },
    closetNearFace: {
      type: "array",
      items: closetPickSchema,
      description: "Up to 4 pieces from their closet whose color is less flattering near the face (wear them away from the face, e.g. as bottoms or shoes); empty if none",
    },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    limits: { type: "string", description: "What may have affected the reading (lighting, filters, makeup, hair dye), or empty" },
  },
  required: [
    "lightingRead",
    "observations",
    "lightingReliable",
    "photoUsable",
    "photoIssue",
    "seasons",
    "primary",
    "hasSecondary",
    "secondary",
    "characteristics",
    "headline",
    "summary",
    "explanation",
    "keywords",
    "howToWear",
    "palette",
    "jewelry",
    "hairColors",
    "closetBest",
    "closetNearFace",
    "confidence",
    "limits",
  ],
  additionalProperties: false,
};

type ColorAnswer = {
  lightingRead: string;
  observations: string;
  lightingReliable?: boolean;
  photoUsable: boolean;
  photoIssue: string;
  seasons: { season: Season; score: number; note: string }[];
  primary: { season: Season; subtype: string };
  hasSecondary: boolean;
  secondary: { season: Season; subtype: string };
  characteristics: ColorExtra["characteristics"];
  headline: string;
  summary: string;
  explanation: string;
  keywords: string[];
  /** Older answers (and practice data) only: new ones give the full palette and these are made from it. */
  clothing?: NotedSwatch[];
  neutrals?: NotedSwatch[];
  accents?: NotedSwatch[];
  lessHarmonious?: NotedSwatch[];
  howToWear: string;
  palette: { family: ColorFamily; colors: RatedSwatch[] }[];
  jewelry: Adornment[];
  hairColors: RatedSwatch[];
  closetBest: { id: string; note: string }[];
  closetNearFace: { id: string; note: string }[];
  confidence: "high" | "medium" | "low";
  limits: string;
};

const clean = (list: NotedSwatch[], max: number) =>
  list
    .filter((s) => isHex(s.hex))
    .slice(0, max)
    .map((s) => ({ name: s.name.slice(0, 40), hex: s.hex.toUpperCase(), note: s.note?.slice(0, 120) ?? "" }));

const rating = (r: string): RatedSwatch["rating"] => (COLOR_RATINGS.includes(r as RatedSwatch["rating"]) ? (r as RatedSwatch["rating"]) : "good");
const cleanRated = (list: RatedSwatch[], max: number): RatedSwatch[] =>
  list
    .filter((c) => isHex(c.hex))
    .slice(0, max)
    .map((c) => ({ name: c.name.slice(0, 40), hex: c.hex.toUpperCase(), note: c.note?.slice(0, 120) ?? "", rating: rating(c.rating) }));
/** Every family once, in order, 6 colors at most each. */
function cleanFamilies(list: { family: ColorFamily; colors: RatedSwatch[] }[]) {
  return COLOR_FAMILIES.flatMap((family) => {
    const found = list.find((f) => f.family === family);
    const colors = found ? cleanRated(found.colors, 6) : [];
    return colors.length ? [{ family, colors }] : [];
  });
}
function cleanAdornments(list: Adornment[]): Adornment[] {
  return list
    .filter((j) => isHex(j.hex) && j.name.trim())
    .slice(0, 14)
    .map((j) => ({ name: j.name.slice(0, 30), kind: j.kind === "metal" ? "metal" : "gem", hex: j.hex.toUpperCase(), rating: rating(j.rating), why: j.why.slice(0, 140) }));
}

/** The report as pages show it, from the AI's answer (or the practice answer). */
/**
 * The short lists (wear near the face, neutrals, accents, go easy on) made from the full palette, so the AI is asked
 * for the colors once (asking twice made the answer format too large). Taken a family at a time, for variety.
 */
function groupsFrom(families: ReturnType<typeof cleanFamilies>): ColorExtra["groups"] {
  const colorful = families.filter((f) => f.family !== "neutrals");
  const take = (rating: RatedSwatch["rating"], from: typeof families) => {
    const lists = from.map((f) => f.colors.filter((c) => c.rating === rating));
    const out: NotedSwatch[] = [];
    for (let i = 0; lists.some((l) => l[i]); i++) for (const l of lists) if (l[i]) out.push({ name: l[i].name, hex: l[i].hex, note: l[i].note });
    return out;
  };
  const best = take("best", colorful);
  const good = take("good", colorful);
  const neutralsFamily = families.filter((f) => f.family === "neutrals");
  return {
    clothing: best.slice(0, 8),
    accents: [...best.slice(8), ...good].slice(0, 4),
    neutrals: [...take("best", neutralsFamily), ...take("good", neutralsFamily)].slice(0, 5),
    lessHarmonious: take("less", families).slice(0, 4),
  };
}

function colorReport(a: ColorAnswer, closet: ClothingItem[] = []): StudioReportData {
  const byId = new Map(closet.map((item) => [item.id, item]));
  const picks = (list: { id: string; note: string }[], max: number, skip: Set<string>) =>
    [...new Map(list.filter((p) => byId.has(p.id) && !skip.has(p.id)).map((p) => [p.id, p])).values()].slice(0, max).map((p) => {
      const item = byId.get(p.id)!;
      return { id: item.id, imageUrl: item.imageUrl, name: item.description.slice(0, 80), note: p.note.slice(0, 120) };
    });
  const best = picks(a.closetBest ?? [], 6, new Set());
  const nearFace = picks(a.closetNearFace ?? [], 4, new Set(best.map((p) => p.id)));
  // Every season once, in order, scores kept between 0 and 100.
  const seasons = SEASONS.map((season) => {
    const found = a.seasons.find((s) => s.season === season);
    return { season, score: Math.max(0, Math.min(100, Math.round(found?.score ?? 0))), note: found?.note?.slice(0, 160) ?? "" };
  });
  const extra: ColorExtra = {
    seasons,
    primary: a.primary,
    secondary: a.hasSecondary && a.secondary.season !== a.primary.season ? a.secondary : null,
    characteristics: a.characteristics,
    explanation: a.explanation,
    groups: a.clothing ? { clothing: clean(a.clothing, 10), neutrals: clean(a.neutrals ?? [], 6), accents: clean(a.accents ?? [], 6), lessHarmonious: clean(a.lessHarmonious ?? [], 6) } : groupsFrom(cleanFamilies(a.palette ?? [])),
    ...(best.length || nearFace.length ? { closet: { best, nearFace } } : {}),
    families: cleanFamilies(a.palette ?? []),
    adornments: cleanAdornments(a.jewelry ?? []),
    hairColors: cleanRated(a.hairColors ?? [], 6),
    ...(a.lightingRead ? { lighting: a.lightingRead.slice(0, 400) } : {}),
  };
  return {
    headline: a.headline.slice(0, 80),
    summary: a.summary.slice(0, 600),
    keywords: a.keywords.slice(0, 6).map((k) => k.slice(0, 30)),
    palette: [...extra.groups.clothing.slice(0, 5), ...extra.groups.accents.slice(0, 3)],
    sections: [
      { title: "Why this season", body: a.explanation.slice(0, 800) },
      { title: "How to wear it", body: a.howToWear.slice(0, 600) },
    ],
    confidence: a.confidence,
    limits: a.limits.slice(0, 300),
    extra,
  };
}

const PRACTICE_COLOR: ColorAnswer = {
  palette: [
    { family: "reds", colors: [{ name: "Brick", hex: "#9C3B2E", rating: "best", note: "" }, { name: "Tomato", hex: "#E0533D", rating: "good", note: "" }, { name: "Blue red", hex: "#C8102E", rating: "less", note: "" }] },
    { family: "pinks", colors: [{ name: "Salmon", hex: "#F08C78", rating: "best", note: "" }, { name: "Dusty rose", hex: "#C98C8C", rating: "good", note: "" }, { name: "Fuchsia", hex: "#D1349B", rating: "less", note: "" }] },
    { family: "greens", colors: [{ name: "Olive", hex: "#708238", rating: "best", note: "" }, { name: "Forest", hex: "#2E5E3E", rating: "best", note: "" }, { name: "Mint", hex: "#A8E6CF", rating: "less", note: "" }] },
    { family: "blues", colors: [{ name: "Teal", hex: "#0F7C7C", rating: "best", note: "" }, { name: "Denim", hex: "#4A6C8C", rating: "good", note: "" }, { name: "Icy blue", hex: "#D6E6F2", rating: "less", note: "" }] },
    { family: "neutrals", colors: [{ name: "Cream", hex: "#F3EBD3", rating: "best", note: "" }, { name: "Charcoal", hex: "#3C3C3C", rating: "good", note: "" }, { name: "Black", hex: "#0B0B0B", rating: "less", note: "" }, { name: "Optic white", hex: "#FAFAFA", rating: "less", note: "" }] },
  ],
  jewelry: [
    { name: "Gold", kind: "metal", hex: "#C9A227", rating: "best", why: "Practice text." },
    { name: "Opal", kind: "gem", hex: "#E8E0D0", rating: "good", why: "Practice text." },
    { name: "Silver", kind: "metal", hex: "#C7CCD2", rating: "less", why: "Practice text." },
  ],
  hairColors: [
    { name: "Chestnut", hex: "#6B3E26", rating: "best", note: "" },
    { name: "Ash blonde", hex: "#C2B280", rating: "less", note: "" },
  ],
  lightingRead: "Practice: no photo was read.",
  observations: "Practice: no photo was read.",
  closetBest: [],
  closetNearFace: [],
  photoUsable: true,
  photoIssue: "",
  seasons: [
    { season: "spring", score: 62, note: "Practice: the warmth suits you; the brightest shades may be strong." },
    { season: "summer", score: 38, note: "Practice: cool, powdery shades can look a little flat." },
    { season: "autumn", score: 84, note: "Practice: warm, muted, earthy shades harmonize best." },
    { season: "winter", score: 30, note: "Practice: icy and stark contrasts may feel sharp." },
  ],
  primary: { season: "autumn", subtype: "Soft Autumn" },
  hasSecondary: true,
  secondary: { season: "spring", subtype: "Warm Spring" },
  characteristics: { undertone: "Warm, golden", value: "Medium", chroma: "Soft", contrast: "Medium" },
  headline: "Soft, warm and quietly golden",
  summary: "Practice report: no photo was read. With the real analysis, this explains your coloring and which season suits you best.",
  explanation: "Practice text. The real analysis explains what in your skin, hair and eyes points to the recommended season.",
  keywords: ["Earthy", "Muted", "Golden", "Natural", "Warm"],
  clothing: [
    { name: "Camel", hex: "#C19A6B", note: "" },
    { name: "Terracotta", hex: "#C8603F", note: "" },
    { name: "Olive", hex: "#708238", note: "" },
    { name: "Teal", hex: "#0F7C7C", note: "" },
    { name: "Rust", hex: "#B7410E", note: "" },
    { name: "Moss", hex: "#8A9A5B", note: "" },
    { name: "Warm plum", hex: "#6E3B4E", note: "" },
    { name: "Tobacco", hex: "#7B5B3A", note: "" },
  ],
  neutrals: [
    { name: "Cream", hex: "#F3EBD3", note: "" },
    { name: "Taupe", hex: "#8B7D6B", note: "" },
    { name: "Chocolate", hex: "#5C3A21", note: "" },
    { name: "Warm grey", hex: "#8F8A84", note: "" },
  ],
  accents: [
    { name: "Mustard", hex: "#D9A404", note: "" },
    { name: "Coral", hex: "#F27B5B", note: "" },
    { name: "Burnt orange", hex: "#CC5500", note: "" },
    { name: "Jade", hex: "#00A86B", note: "" },
  ],
  lessHarmonious: [
    { name: "Icy blue", hex: "#D6E6F2", note: "" },
    { name: "Fuchsia", hex: "#D1349B", note: "" },
    { name: "Pure black", hex: "#0B0B0B", note: "" },
    { name: "Optic white", hex: "#FAFAFA", note: "" },
  ],
  howToWear: "Practice text. Practical advice on where to place colors and how to combine them.",
  confidence: "medium",
  limits: "Practice data: no photo was read.",
};

/** Seasonal Color Analysis of the portrait. */
export async function analyzeColor(
  portrait: { bytes: Uint8Array; mediaType: string },
  measure: ColorMeasure | null,
  closet: ClothingItem[],
  /** Cropped from a full-length photo: the face is small, so read more carefully. */
  zoomed = false
): Promise<Analysis> {
  if (inPracticeMode()) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const sample = closet.slice(0, 2).map((item) => ({ id: item.id, note: "Practice: a piece in your best colors." }));
    return { data: colorReport({ ...PRACTICE_COLOR, closetBest: sample }, closet), practice: true };
  }

  const message = await anthropic.messages.create({
    model: OUTFIT_MODEL,
    max_tokens: 16000,
    output_config: { format: { type: "json_schema", schema: COLOR_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: portrait.mediaType as "image/jpeg", data: Buffer.from(portrait.bytes).toString("base64") },
          },
          {
            type: "text",
            text: [
              RESPECT,
              "",
              "Make a personal seasonal color analysis from this portrait, the way a careful professional analyst would.",
              ...(zoomed
                ? [
                    "This portrait was cropped from a full-length photo, so the face is small: read it carefully, lower your",
                    "confidence, and say in limits that a daylight close-up of the face would give a truer reading.",
                  ]
                : []),
              "",
              "Work in this order, writing each step down before the next:",
              "1. The light (lightingRead). Photos lie about color: warm lamps make almost anyone look like an Autumn, shade",
              "   and screens push towards Summer or Winter, filters and beauty modes flatten everything. Use the whites of",
              "   the eyes, teeth and any white or gray clothing or wall as clues to the light's color, never as certain",
              "   neutrals: eye whites can be slightly yellow or pink, teeth are naturally off-white, and white clothes pick",
              "   up color from the surroundings. Weigh them together with the measurements below (an estimate, not a lab",
              "   reading), and read their coloring as it would look in daylight. If the clues disagree, the light is mixed,",
              "   or the cast is too strong to see past, set lightingReliable to false and photoUsable to false, and say in",
              "   photoIssue what kind of photo would work. A guess from untrustworthy light is worse than asking again.",
              "2. Their coloring (observations). Undertone: look past surface redness or tan to the base (golden/peachy =",
              "   warm, pink/rosy/blue = cool, both or neither = neutral, greenish-gold = olive). Value: how light or deep",
              "   skin, hair and eyes are together. Chroma: clear and bright vs soft and muted (muted eyes and ashy or",
              "   mixed hair point to soft). Contrast: the lightness difference between skin, hair and eyes. Hair dye,",
              "   makeup and tans aren't natural coloring: note them and lean on the eyes and skin. Ignore color thrown onto",
              "   the face by clothing, walls or surroundings (an olive, brown or orange top warms the chin and jaw; a red",
              "   wall warms one cheek): judge the undertone from the forehead, the center of the cheeks and around the eyes.",
              "3. Only then score the four seasons and choose the primary season and subtype (a secondary one only if it",
              "   truly fits). Every choice must follow from steps 1–2: Spring warm+clear+light-to-medium, Summer",
              "   cool+soft+light-to-medium, Autumn warm+soft+medium-to-deep, Winter cool+clear+high contrast.",
              "4. Build their palette with real, specific color names and accurate HEX codes (not generic lists). Keywords",
              "   describe the palette, never the person. Give the full palette family by family (reds, pinks, oranges, yellows, greens, blues, purples, browns,",
              "   neutrals incl. their black, white, grey, beige and navy), rating each color for them, so they know how every",
              "   kind of color works on them, not only the best few. Then jewelry: 8-12 metals and gemstones of any kind",
              "   (opal, emerald, amethyst, platinum… not only the usual few), and hair-color directions. Rate each by how it",
              "   looks against their face (best / good / less) and say why in a few words.",
              "   Rate every color on its own, by holding it against what you observed in step 2 (undertone, depth,",
              "   clarity, contrast), never only by whether it belongs to their season's usual palette: a color from another",
              "   season can be best for them, and one from their own season can be less. Use the same test in every family",
              "   (does it match their temperature, depth and softness, and does it light the face up or drain it), so a",
              "   soft cool pink and a soft cool blue are judged alike. Give a reason for every rating, including every less.",
              "   The whole point: their best colors make the face look brighter, clearer and more awake (even skin, less",
              "   shadow, eyes that stand out); less harmonious ones make it look dull, sallow, gray or tired. Picture each",
              "   color under their chin and keep only those that light them up. Don't default to muted, earthy Autumn",
              "   palettes: dark hair with lighter skin is often high contrast (Winter or a clear season), and many cool or",
              "   neutral undertones are read as warm in yellowish light. Choose Autumn only when the evidence is clearly",
              "   warm and soft.",
              "5. From their closet (below), pick the pieces whose colors are in their best colors, and those less",
              "   flattering near the face, using only ids from the list.",
              "",
              "If the light is so colored or dim that their real coloring can't be read with reasonable confidence, set",
              "photoUsable to false and ask kindly for a photo in daylight facing a window, without filters. When it's",
              "readable but imperfect, go ahead, lower the confidence and say what to retake in the limits. Eyes hidden",
              "by sunglasses or closed: confidence at most medium, and ask in the limits for a photo without them.",
              "",
              measure
                ? `Measured on their device from the photo's real pixels (MediaPipe face landmarks; colors corrected for the light using the eye whites when possible). Use these as strong evidence for the actual colors, alongside what you see:\n${describeMeasure(measure)}\nCIELAB hue angle of skin is a hint for undertone: around 40–52° leans pink/rosy (cool), around 52–60° neutral-peach, above 60° golden or olive (warm). A strong hair-to-skin lightness gap means high contrast.`
                : "No device measurements were available: rely on the photo, and be extra careful about the light.",
              "",
              closet.length ? `Their closet, as JSON:\n${JSON.stringify(inventoryOf(closet))}` : "Their closet is empty: return empty closet lists.",
            ].join("\n"),
          },
        ],
      },
    ],
  });

  const answer = JSON.parse(firstText(message)) as ColorAnswer;
  // The light can't be trusted: ask for another photo rather than guess (no credit is used).
  if (answer.lightingReliable === false) {
    throw new PortraitUnusableError(answer.photoIssue || "The light in this photo makes your colors hard to read. Try a photo facing a window in daylight, with no lamps or filters.");
  }
  if (!answer.photoUsable) throw new PortraitUnusableError(answer.photoIssue || "Your face isn't clear enough in this portrait. Try a front-facing photo in daylight.");
  const { input_tokens, output_tokens } = message.usage;
  return { data: colorReport(answer, closet), practice: false, inputTokens: input_tokens, outputTokens: output_tokens, costMicros: costMicros(input_tokens, output_tokens) };
}

/* ---------- Personal Style Guide ---------- */

const styleNoteSchema = {
  type: "object",
  properties: {
    name: { type: "string", description: "A few words" },
    why: { type: "string", description: "One short sentence: why it suits them (their proportions as seen, their direction, their closet), never body judgments" },
  },
  required: ["name", "why"],
  additionalProperties: false,
};

const STYLE_SCHEMA = {
  type: "object",
  properties: {
    photoUsable: { type: "boolean", description: "False if no face is clearly visible" },
    photoIssue: { type: "string", description: "When not usable: what to change, kindly (else empty)" },
    headline: { type: "string", description: "A short editorial headline for their style direction, 3-6 words" },
    summary: { type: "string", description: "Two or three sentences: the recommended direction and why" },
    keywords: { type: "array", items: { type: "string" }, description: "4 to 6 aesthetic keywords (not personality)" },
    directions: {
      type: "array",
      description:
        "2 to 4 style directions, best first (e.g. Minimalist, Classic, Casual chic, Streetwear, Old money, Preppy, Romantic, Edgy, Sporty, Contemporary, Elegant, Vintage, Scandinavian, Quiet luxury, or your own name)",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          why: { type: "string", description: "What this direction means for THEM in practice (the pieces and how they wear them), and why: from the photo's styling and their closet, never assumed personality" },
          keywords: { type: "array", items: { type: "string" }, description: "3 keywords" },
        },
        required: ["name", "why", "keywords"],
        additionalProperties: false,
      },
    },
    silhouettes: { type: "array", items: styleNoteSchema, description: "3 to 5 silhouettes and cuts to wear (e.g. cropped top with high-rise wide-leg, A-line midi)" },
    proportions: { type: "array", items: styleNoteSchema, description: "2 or 3 proportion tips (balance of volume, lengths, where pieces end)" },
    fabrics: { type: "array", items: styleNoteSchema, description: "3 to 5 fabrics and textures to look for" },
    patterns: { type: "array", items: styleNoteSchema, description: "2 to 4 patterns and details that fit their direction" },
    accessories: { type: "array", items: styleNoteSchema, description: "3 to 5 accessories (bags, shoes, belts, scarves, jewelry style and scale; not jewelry colors)" },
    formulas: {
      type: "array",
      description: "3 outfit formulas they can repeat",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "A short name, e.g. 'Weekend easy'" },
          pieces: { type: "array", items: { type: "string" }, description: "3 to 5 kinds of pieces, e.g. 'fitted knit top', 'straight dark jeans', 'loafers'" },
          why: { type: "string", description: "One short sentence" },
        },
        required: ["name", "pieces", "why"],
        additionalProperties: false,
      },
    },
    exploreNext: { type: "array", items: styleNoteSchema, description: "2 or 3 things to try next to grow their style (a new piece, a new pairing, a nearby aesthetic)" },
    aesthetic: { type: "string", description: "One sentence: the overall aesthetic" },
    wardrobe: { type: "string", description: "Two sentences: the wardrobe direction (key pieces to build on)" },
    look: { type: "object", properties: LOOK_PROPERTIES, required: ["pieces", "rationale"], additionalProperties: false },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    limits: { type: "string", description: "What may have affected the reading (lighting, filters, a small closet), or empty" },
  },
  required: [
    "photoUsable",
    "photoIssue",
    "headline",
    "summary",
    "keywords",
    "directions",
    "silhouettes",
    "proportions",
    "fabrics",
    "patterns",
    "accessories",
    "formulas",
    "exploreNext",
    "aesthetic",
    "wardrobe",
    "look",
    "confidence",
    "limits",
  ],
  additionalProperties: false,
};

type StyleNoteAnswer = { name: string; why: string };
type StyleAnswer = {
  photoUsable: boolean;
  photoIssue: string;
  headline: string;
  summary: string;
  keywords: string[];
  directions: { name: string; why: string; keywords: string[] }[];
  silhouettes: StyleNoteAnswer[];
  proportions: StyleNoteAnswer[];
  fabrics: StyleNoteAnswer[];
  patterns: StyleNoteAnswer[];
  accessories: StyleNoteAnswer[];
  formulas: { name: string; pieces: string[]; why: string }[];
  exploreNext: StyleNoteAnswer[];
  aesthetic: string;
  wardrobe: string;
  look: { pieces: StyledPiece[]; rationale: string };
  confidence: "high" | "medium" | "low";
  limits: string;
};

const notes = (list: StyleNoteAnswer[] | undefined, max: number) =>
  (list ?? []).filter((n) => n.name?.trim()).slice(0, max).map((n) => ({ name: n.name.slice(0, 60), why: (n.why ?? "").slice(0, 220) }));

function styleReport(a: StyleAnswer, look: StyledLook | null): StudioReportData {
  const extra: StyleExtra = {
    directions: a.directions.slice(0, 4).map((d, i) => ({ name: d.name.slice(0, 30), primary: i === 0, why: d.why.slice(0, 400), keywords: d.keywords.slice(0, 3) })),
    overall: { aesthetic: a.aesthetic.slice(0, 300), wardrobe: a.wardrobe.slice(0, 500) },
    silhouettes: notes(a.silhouettes, 5),
    proportions: notes(a.proportions, 3),
    fabrics: notes(a.fabrics, 5),
    patterns: notes(a.patterns, 4),
    accessories: notes(a.accessories, 5),
    formulas: (a.formulas ?? []).slice(0, 4).map((f) => ({ name: f.name.slice(0, 40), pieces: f.pieces.slice(0, 5).map((p) => p.slice(0, 40)), why: f.why.slice(0, 220) })),
    exploreNext: notes(a.exploreNext, 3),
    look,
  };
  return {
    headline: a.headline.slice(0, 80),
    summary: a.summary.slice(0, 600),
    keywords: a.keywords.slice(0, 6).map((k) => k.slice(0, 30)),
    palette: [],
    sections: [{ title: "Wardrobe direction", body: extra.overall.wardrobe }],
    confidence: a.confidence,
    limits: a.limits.slice(0, 300),
    extra,
  };
}

const practiceNote = (name: string): StyleNoteAnswer => ({ name, why: "Practice text: why this suits you." });
const PRACTICE_STYLE: StyleAnswer = {
  photoUsable: true,
  photoIssue: "",
  headline: "Modern classic, softly refined",
  summary: "Practice report: no photo was read. With the real guide, this explains the style direction that suits you and your closet.",
  keywords: ["Minimal", "Refined", "Clean lines", "Soft"],
  directions: [
    { name: "Modern classic", why: "Practice text: what this direction means in your clothes.", keywords: ["Tailored", "Timeless", "Clean"] },
    { name: "Casual chic", why: "Practice text: a relaxed second direction.", keywords: ["Easy", "Polished", "Soft"] },
  ],
  silhouettes: [practiceNote("Cropped knit + high-rise wide-leg"), practiceNote("Straight midi skirt"), practiceNote("Boxy blazer, sleeves pushed")],
  proportions: [practiceNote("Volume on one half only"), practiceNote("Tops ending at the waist")],
  fabrics: [practiceNote("Fine-gauge knits"), practiceNote("Crisp cotton poplin"), practiceNote("Washed denim")],
  patterns: [practiceNote("Fine stripes"), practiceNote("Small, tonal checks")],
  accessories: [practiceNote("Structured shoulder bag"), practiceNote("Loafers"), practiceNote("Small hoops, dainty chains")],
  formulas: [
    { name: "Weekend easy", pieces: ["fitted knit top", "straight dark jeans", "loafers"], why: "Practice text." },
    { name: "Office soft", pieces: ["poplin shirt", "midi skirt", "flats", "structured bag"], why: "Practice text." },
    { name: "Evening", pieces: ["silky top", "wide-leg trousers", "heeled mules"], why: "Practice text." },
  ],
  exploreNext: [practiceNote("A cropped trench"), practiceNote("Tonal outfits in one color")],
  aesthetic: "Practice text: the overall aesthetic.",
  wardrobe: "Practice text: key pieces to build on.",
  look: { pieces: [], rationale: "" },
  confidence: "medium",
  limits: "Practice data: no photo was read.",
};

/** Personal Style Guide of the portrait, with a look from the person's closet when they have one. */
export async function analyzeStyle(portrait: { bytes: Uint8Array; mediaType: string }, closet: ClothingItem[], notes = ""): Promise<Analysis> {
  if (inPracticeMode()) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return { data: styleReport(PRACTICE_STYLE, closet.length >= 2 ? practiceLook(closet, null) : null), practice: true };
  }

  const message = await anthropic.messages.create({
    model: OUTFIT_MODEL,
    max_tokens: 10000,
    output_config: { format: { type: "json_schema", schema: STYLE_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: portrait.mediaType as "image/jpeg", data: Buffer.from(portrait.bytes).toString("base64") },
          },
          {
            type: "text",
            text: [
              RESPECT,
              ...(notes ? ["", notes] : []),
              "Never assume personality traits from appearance. Base style directions on their visible coloring, how they",
              "are styled in the photo, and the clothes they already own (their closet shows their preferences).",
              "",
              "Write a personal style guide that's specific to them, not a generic article: their main direction and 1-3",
              "complementary ones, each explained as what it means in their actual clothes; then silhouettes, proportions,",
              "fabrics and textures, patterns and details, accessories, 3 outfit formulas they can repeat, and what to",
              "explore next. Each with a short reason tied to them (their photo's styling, their closet). Colors and jewelry",
              "colors belong to their color analysis: don't repeat them here (when one is given, keep your advice consistent",
              "with it). Never judge their body; talk about fit and balance.",
              "",
              closet.length >= 2 ? LOOK_RULES : "Their closet has fewer than two pieces: return an empty pieces list and an empty rationale.",
              "",
              "Their closet, as JSON:",
              JSON.stringify(inventoryOf(closet)),
            ].join("\n"),
          },
        ],
      },
    ],
  });

  const answer = JSON.parse(firstText(message)) as StyleAnswer;
  if (!answer.photoUsable) throw new PortraitUnusableError(answer.photoIssue || "Your face isn't clear enough in this portrait. Try a front-facing photo in daylight.");
  const look = closet.length >= 2 ? cleanLook(answer.look, closet, null) : null;
  const { input_tokens, output_tokens } = message.usage;
  return { data: styleReport(answer, look), practice: false, inputTokens: input_tokens, outputTokens: output_tokens, costMicros: costMicros(input_tokens, output_tokens) };
}

/* ---------- Personal Makeup Guide ---------- */

const makeupShadeSchema = {
  type: "object",
  properties: {
    name: { type: "string", description: "A real product-style shade name" },
    hex: { type: "string", description: "#RRGGBB" },
    note: { type: "string", description: "Why it suits them, a few words" },
    undertone: { type: "string", enum: ["cool", "warm", "neutral"] },
    finish: { type: "string", description: "One word: matte, satin, sheer, gloss, cream, velvet, shimmer or metallic" },
    when: { type: "string", enum: ["everyday", "work", "evening", "special occasions"] },
  },
  required: ["name", "hex", "note", "undertone", "finish", "when"],
  additionalProperties: false,
};

const MAKEUP_SCHEMA = {
  type: "object",
  properties: {
    photoUsable: { type: "boolean", description: "False if the face isn't clearly visible" },
    photoIssue: { type: "string", description: "When not usable: what to change, kindly (else empty)" },
    headline: { type: "string", description: "A short editorial headline for their makeup direction, 3-6 words" },
    summary: { type: "string", description: "Two or three sentences: the recommended overall look and why" },
    keywords: { type: "array", items: { type: "string" }, description: "4 to 6 makeup aesthetic keywords" },
    features: {
      type: "object",
      description: "Neutral, respectful observations of what is visible; never a flaw, never something to fix",
      properties: {
        eyes: { type: "string", description: "Eye shape and appearance, one sentence" },
        brows: { type: "string", description: "Natural brow shape, one sentence" },
        lips: { type: "string", description: "Lip shape and natural lip color, one sentence" },
        proportions: { type: "string", description: "Overall facial proportions, one neutral sentence" },
        undertone: { type: "string", description: "Visible skin undertone where reasonably assessable, one sentence" },
      },
      required: ["eyes", "brows", "lips", "proportions", "undertone"],
      additionalProperties: false,
    },
    recommendations: {
      type: "object",
      properties: {
        brows: { type: "string" },
        eyes: { type: "string" },
        eyeliner: { type: "string" },
        blush: { type: "string", description: "Shade family and placement" },
        lips: { type: "string" },
        base: { type: "string", description: "Base makeup and finish (e.g. satin, dewy, matte)" },
      },
      required: ["brows", "eyes", "eyeliner", "blush", "lips", "base"],
      additionalProperties: false,
    },
    styles: {
      type: "array",
      description: "3 to 5 makeup styles that suit them (e.g. Clean girl, Soft glam, Natural, Korean-inspired, Classic, Editorial), best first",
      items: {
        type: "object",
        properties: { name: { type: "string" }, why: { type: "string", description: "One or two sentences" } },
        required: ["name", "why"],
        additionalProperties: false,
      },
    },
    eyeshadow: { type: "array", items: makeupShadeSchema, description: "4 to 5 eyeshadow shades" },
    blush: { type: "array", items: makeupShadeSchema, description: "3 blush shades" },
    lipstick: { type: "array", items: makeupShadeSchema, description: "4 to 5 lip shades, from everyday to evening" },
    brow: { type: "array", items: makeupShadeSchema, description: "2 brow product shades" },
    goEasy: { type: "array", items: swatchSchema, description: "2 to 4 lip, blush or eye shades that are less flattering on them, with why (never a rule)" },
    looks: {
      type: "array",
      description: "3 whole looks made from the shades above, named Everyday, Work and Evening",
      items: {
        type: "object",
        properties: { name: { type: "string" }, recipe: { type: "string", description: "One or two sentences naming the shades used, by name" } },
        required: ["name", "recipe"],
        additionalProperties: false,
      },
    },
    direction: { type: "string", description: "Two or three sentences: the personalized overall makeup direction" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    limits: { type: "string", description: "What may have affected the reading (lighting, existing makeup, filters), or empty" },
  },
  required: [
    "photoUsable",
    "photoIssue",
    "headline",
    "summary",
    "keywords",
    "features",
    "recommendations",
    "styles",
    "eyeshadow",
    "blush",
    "lipstick",
    "brow",
    "goEasy",
    "looks",
    "direction",
    "confidence",
    "limits",
  ],
  additionalProperties: false,
};

type MakeupAnswer = {
  photoUsable: boolean;
  photoIssue: string;
  headline: string;
  summary: string;
  keywords: string[];
  features: MakeupExtra["features"];
  recommendations: MakeupExtra["recommendations"];
  styles: { name: string; why: string }[];
  eyeshadow: MakeupShade[];
  blush: MakeupShade[];
  lipstick: MakeupShade[];
  brow: MakeupShade[];
  goEasy?: NotedSwatch[];
  looks?: { name: string; recipe: string }[];
  direction: string;
  confidence: "high" | "medium" | "low";
  limits: string;
};

const short = (v: string, max = 300) => v.slice(0, max);

/** Shades with their details kept (short), when the AI gave them. */
const cleanShades = (list: MakeupShade[], max: number): MakeupShade[] =>
  list
    .filter((s) => isHex(s.hex))
    .slice(0, max)
    .map((s) => ({
      name: s.name.slice(0, 40),
      hex: s.hex.toUpperCase(),
      note: s.note?.slice(0, 160) ?? "",
      ...(s.undertone ? { undertone: s.undertone.slice(0, 12) } : {}),
      ...(s.finish ? { finish: s.finish.toLowerCase().slice(0, 16) } : {}),
      ...(s.when ? { when: s.when.slice(0, 20) } : {}),
    }));

function makeupReport(a: MakeupAnswer): StudioReportData {
  const extra: MakeupExtra = {
    features: { eyes: short(a.features.eyes), brows: short(a.features.brows), lips: short(a.features.lips), proportions: short(a.features.proportions), undertone: short(a.features.undertone) },
    recommendations: {
      brows: short(a.recommendations.brows, 400),
      eyes: short(a.recommendations.eyes, 400),
      eyeliner: short(a.recommendations.eyeliner, 400),
      blush: short(a.recommendations.blush, 400),
      lips: short(a.recommendations.lips, 400),
      base: short(a.recommendations.base, 400),
    },
    styles: a.styles.slice(0, 5).map((s, i) => ({ name: s.name.slice(0, 30), best: i === 0, why: short(s.why) })),
    shades: { eyeshadow: cleanShades(a.eyeshadow, 5), blush: cleanShades(a.blush, 4), lipstick: cleanShades(a.lipstick, 5), brow: cleanShades(a.brow, 3) },
    direction: short(a.direction, 600),
    goEasy: clean(a.goEasy ?? [], 4),
    looks: (a.looks ?? []).slice(0, 3).map((l) => ({ name: l.name.slice(0, 24), recipe: short(l.recipe, 300) })),
  };
  return {
    headline: a.headline.slice(0, 80),
    summary: a.summary.slice(0, 600),
    keywords: a.keywords.slice(0, 6).map((k) => k.slice(0, 30)),
    palette: [...extra.shades.lipstick.slice(0, 3), ...extra.shades.blush.slice(0, 2), ...extra.shades.eyeshadow.slice(0, 3)],
    sections: [{ title: "Your makeup direction", body: extra.direction }],
    confidence: a.confidence,
    limits: a.limits.slice(0, 300),
    extra,
  };
}

const PRACTICE_MAKEUP: MakeupAnswer = {
  photoUsable: true,
  photoIssue: "",
  headline: "Fresh, rosy and softly defined",
  summary: "Practice report: no photo was read. With the real guide, this explains the overall makeup look that suits your features.",
  keywords: ["Soft", "Rosy", "Luminous", "Natural"],
  features: {
    eyes: "Practice text: your eye shape, described neutrally.",
    brows: "Practice text: your natural brow shape.",
    lips: "Practice text: your lip shape and natural lip color.",
    proportions: "Practice text: your facial proportions, described neutrally.",
    undertone: "Practice text: your visible undertone.",
  },
  recommendations: {
    brows: "Practice text.",
    eyes: "Practice text.",
    eyeliner: "Practice text.",
    blush: "Practice text.",
    lips: "Practice text.",
    base: "Practice text.",
  },
  styles: [
    { name: "Soft glam", why: "Practice text." },
    { name: "Natural", why: "Practice text." },
    { name: "Korean-inspired", why: "Practice text." },
  ],
  eyeshadow: [
    { name: "Champagne", hex: "#E8CFA9", note: "Practice: brightens the lid", undertone: "neutral", finish: "shimmer", when: "everyday" },
    { name: "Soft taupe", hex: "#9C8573", note: "Practice: soft definition", undertone: "cool", finish: "matte", when: "work" },
    { name: "Bronze", hex: "#9A6A3E", note: "Practice: warmth for the evening", undertone: "warm", finish: "metallic", when: "evening" },
    { name: "Plum smoke", hex: "#6A4A5A", note: "Practice: deeper, smoky", undertone: "cool", finish: "satin", when: "evening" },
  ],
  blush: [
    { name: "Peach", hex: "#F0A98C", note: "Practice: a fresh flush", undertone: "warm", finish: "satin", when: "everyday" },
    { name: "Soft rose", hex: "#D99A9A", note: "Practice: natural rosy color", undertone: "cool", finish: "matte", when: "work" },
    { name: "Apricot", hex: "#E89A6E", note: "Practice: sunny glow", undertone: "warm", finish: "cream", when: "everyday" },
  ],
  lipstick: [
    { name: "Rosewood", hex: "#A8636B", note: "Practice: your-lips-but-better", undertone: "neutral", finish: "satin", when: "everyday" },
    { name: "Coral nude", hex: "#D27D6B", note: "Practice: easy and bright", undertone: "warm", finish: "sheer", when: "everyday" },
    { name: "Brick", hex: "#9B3A2E", note: "Practice: polished", undertone: "warm", finish: "matte", when: "work" },
    { name: "Berry", hex: "#8E3A59", note: "Practice: a statement", undertone: "cool", finish: "velvet", when: "evening" },
  ],
  brow: [
    { name: "Soft brown", hex: "#6B5444", note: "Practice", undertone: "neutral", finish: "matte", when: "everyday" },
    { name: "Ash brown", hex: "#5B5048", note: "Practice", undertone: "cool", finish: "matte", when: "everyday" },
  ],
  goEasy: [
    { name: "Frosted pink", hex: "#F2B8C8", note: "Practice: can look chalky on you" },
    { name: "Orange red", hex: "#E0412B", note: "Practice: can overpower your coloring" },
  ],
  looks: [
    { name: "Everyday", recipe: "Practice: Champagne on the lid, Peach blush and Rosewood lips." },
    { name: "Work", recipe: "Practice: Soft taupe in the crease, Soft rose blush and Brick lips." },
    { name: "Evening", recipe: "Practice: Bronze and Plum smoke, a thin liner and Berry lips." },
  ],
  direction: "Practice text: your personalized overall makeup direction.",
  confidence: "medium",
  limits: "Practice data: no photo was read.",
};

/** Personal Makeup Guide of the portrait. */
export async function analyzeMakeup(portrait: { bytes: Uint8Array; mediaType: string }, notes = ""): Promise<Analysis> {
  if (inPracticeMode()) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return { data: makeupReport(PRACTICE_MAKEUP), practice: true };
  }

  const message = await anthropic.messages.create({
    model: OUTFIT_MODEL,
    max_tokens: 12000,
    output_config: { format: { type: "json_schema", schema: MAKEUP_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: portrait.mediaType as "image/jpeg", data: Buffer.from(portrait.bytes).toString("base64") },
          },
          {
            type: "text",
            text: [
              RESPECT,
              ...(notes ? ["", notes] : []),
              "You are writing as a makeup artist. Describe features neutrally and never as something to correct, hide,",
              "slim or make smaller; makeup here is about enhancing and expressing, not changing anyone's natural look.",
              "",
              "Write a personal makeup guide from this portrait: feature observations, recommendations for brows, eyes,",
              "eyeliner, blush, lips and base, makeup styles that suit them and why, and real product-style shade names",
              "with accurate HEX codes for eyeshadow, blush, lipstick and brows. For each shade give its undertone, finish",
              "and when to wear it, and why it suits them. Add a few shades to go easy on (gently, never a rule) and three",
              "whole looks (Everyday, Work, Evening) made from these shades, naming them.",
            ].join("\n"),
          },
        ],
      },
    ],
  });

  const answer = JSON.parse(firstText(message)) as MakeupAnswer;
  if (!answer.photoUsable) throw new PortraitUnusableError(answer.photoIssue || "Your face isn't clear enough in this portrait. Try a front-facing photo in daylight.");
  const { input_tokens, output_tokens } = message.usage;
  return { data: makeupReport(answer), practice: false, inputTokens: input_tokens, outputTokens: output_tokens, costMicros: costMicros(input_tokens, output_tokens) };
}

/* ---------- Hair & Color Guide ---------- */

const HAIR_OPTIONS = HAIR_DIMENSIONS.flatMap((d) => d.options.map((o) => `${d.id}: ${o}`));

const HAIR_SCHEMA = {
  type: "object",
  properties: {
    photoUsable: { type: "boolean", description: "False if the face and hair aren't clearly visible" },
    photoIssue: { type: "string", description: "When not usable: what to change, kindly (else empty)" },
    headline: { type: "string", description: "A short editorial headline for their best hair direction, 3-6 words" },
    summary: { type: "string", description: "Two or three sentences: the recommended direction and how it frames them" },
    keywords: { type: "array", items: { type: "string" }, description: "4 to 6 hair aesthetic keywords" },
    styles: {
      type: "array",
      description: `Every one of these options, each rated once: ${HAIR_OPTIONS.join("; ")}`,
      items: {
        type: "object",
        properties: {
          dimension: { type: "string", enum: HAIR_DIMENSIONS.map((d) => d.id) },
          option: { type: "string", description: "The option's name exactly as listed" },
          rating: { type: "string", enum: ["recommended", "alternative", "less"] },
          effect: { type: "string", description: "One sentence: how it changes the overall impression, balance and framing" },
        },
        required: ["dimension", "option", "rating", "effect"],
        additionalProperties: false,
      },
    },
    colors: {
      type: "array",
      description: `Every one of these hair color families (${HAIR_FAMILIES.join(", ")}), plus 2 or 3 bolder colors that could suit them, each with a representative shade`,
      items: {
        type: "object",
        properties: {
          family: { type: "string" },
          name: { type: "string", description: "A specific shade name" },
          hex: { type: "string", description: "#RRGGBB of the hair color as it looks on hair (mid-tone)" },
          rating: { type: "string", enum: ["recommended", "alternative", "less"] },
          note: { type: "string", description: "One sentence on how it works with their coloring" },
          kind: { type: "string", enum: ["natural", "bolder"], description: "natural: close to their own color; bolder: a clear change" },
          upkeep: { type: "string", enum: ["low", "medium", "high"], description: "How much upkeep it needs (root touch-ups, toning, fading)" },
        },
        required: ["family", "name", "hex", "rating", "note", "kind", "upkeep"],
        additionalProperties: false,
      },
    },
    finalStyle: { type: "string", description: "The single most suitable hairstyle, described in one line" },
    finalColor: { type: "string", description: "The single most suitable hair color, in one line" },
    finalWhy: { type: "string", description: "Two sentences on why together they suit them" },
    askFor: { type: "string", description: "What to tell their hairstylist, two or three sentences in plain words (cut, layers, bangs, parting, color)" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    limits: { type: "string", description: "What may have affected the reading (hair tied back, hats, lighting, dyed hair), or empty" },
  },
  required: ["photoUsable", "photoIssue", "headline", "summary", "keywords", "styles", "colors", "finalStyle", "finalColor", "finalWhy", "askFor", "confidence", "limits"],
  additionalProperties: false,
};

type HairAnswer = {
  photoUsable: boolean;
  photoIssue: string;
  headline: string;
  summary: string;
  keywords: string[];
  styles: HairExtra["styles"];
  colors: HairExtra["colors"];
  finalStyle: string;
  finalColor: string;
  finalWhy: string;
  askFor?: string;
  confidence: "high" | "medium" | "low";
  limits: string;
};

function hairReport(a: HairAnswer): StudioReportData {
  // Every listed option once, in the listed order; anything else is dropped.
  const styles = HAIR_DIMENSIONS.flatMap((d) =>
    d.options.flatMap((option) => {
      const found = a.styles.find((s) => s.dimension === d.id && s.option.toLowerCase() === option.toLowerCase());
      return found ? [{ dimension: d.id, option, rating: found.rating, effect: short(found.effect) }] : [];
    })
  );
  const colors = a.colors
    .filter((c) => isHex(c.hex))
    .slice(0, 9)
    .map((c) => ({
      family: c.family.slice(0, 40),
      name: c.name.slice(0, 40),
      hex: c.hex.toUpperCase(),
      rating: c.rating,
      note: short(c.note ?? "", 200),
      ...(c.kind === "natural" || c.kind === "bolder" ? { kind: c.kind } : {}),
      ...(c.upkeep === "low" || c.upkeep === "medium" || c.upkeep === "high" ? { upkeep: c.upkeep } : {}),
    }));
  const extra: HairExtra = {
    styles,
    colors,
    final: { style: short(a.finalStyle, 160), color: short(a.finalColor, 160), why: short(a.finalWhy, 500) },
    ...(a.askFor ? { askFor: short(a.askFor, 500) } : {}),
  };
  return {
    headline: a.headline.slice(0, 80),
    summary: a.summary.slice(0, 600),
    keywords: a.keywords.slice(0, 6).map((k) => k.slice(0, 30)),
    palette: colors.filter((c) => c.rating !== "less").slice(0, 8).map(({ name, hex }) => ({ name, hex })),
    sections: [{ title: "Your best direction", body: extra.final.why }],
    confidence: a.confidence,
    limits: a.limits.slice(0, 300),
    extra,
  };
}

const practiceStyle = (dimension: HairDimension, option: string, rating: HairRating) => ({ dimension, option, rating, effect: "Practice text: how this changes the overall impression and framing." });
const PRACTICE_HAIR: HairAnswer = {
  photoUsable: true,
  photoIssue: "",
  headline: "Long layers with soft movement",
  summary: "Practice report: no photo was read. With the real guide, this explains the hairstyle and color that suit you best.",
  keywords: ["Layered", "Soft movement", "Face-framing", "Warm depth"],
  styles: [
    practiceStyle("length", "Short", "less"),
    practiceStyle("length", "Medium", "alternative"),
    practiceStyle("length", "Long", "recommended"),
    practiceStyle("texture", "Straight", "alternative"),
    practiceStyle("texture", "Wavy", "recommended"),
    practiceStyle("texture", "Curly", "alternative"),
    practiceStyle("bangs", "With bangs", "alternative"),
    practiceStyle("bangs", "Curtain bangs", "recommended"),
    practiceStyle("bangs", "Without bangs", "recommended"),
    practiceStyle("parting", "Center part", "alternative"),
    practiceStyle("parting", "Side part", "recommended"),
    practiceStyle("parting", "Deep side part", "less"),
    practiceStyle("cut", "Layered", "recommended"),
    practiceStyle("cut", "Face-framing layers", "recommended"),
    practiceStyle("cut", "Blunt", "alternative"),
  ],
  colors: [
    { family: "Black / natural dark brown", name: "Soft black", hex: "#2B2420", rating: "recommended", note: "Practice", kind: "natural", upkeep: "low" },
    { family: "Cool brown", name: "Mocha", hex: "#4A3A33", rating: "alternative", note: "Practice", kind: "natural", upkeep: "low" },
    { family: "Warm brown", name: "Chestnut", hex: "#6E4B33", rating: "recommended", note: "Practice", kind: "natural", upkeep: "medium" },
    { family: "Ash brown", name: "Ash brown", hex: "#6B6157", rating: "less", note: "Practice", kind: "natural", upkeep: "medium" },
    { family: "Burgundy", name: "Black cherry", hex: "#4A1F2A", rating: "alternative", note: "Practice", kind: "bolder", upkeep: "medium" },
    { family: "Fashion", name: "Copper", hex: "#9A4F2A", rating: "alternative", note: "Practice", kind: "bolder", upkeep: "high" },
  ],
  finalStyle: "Practice: long, soft layers with a side part",
  finalColor: "Practice: chestnut brown",
  finalWhy: "Practice text: why this combination suits you.",
  askFor: "Practice: long layers starting at the chin, soft curtain bangs, a side part, and a warm chestnut gloss.",
  confidence: "medium",
  limits: "Practice data: no photo was read.",
};

/** Hair & Color Guide of the portrait. */
export async function analyzeHair(portrait: { bytes: Uint8Array; mediaType: string }, notes = ""): Promise<Analysis> {
  if (inPracticeMode()) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return { data: hairReport(PRACTICE_HAIR), practice: true };
  }

  const message = await anthropic.messages.create({
    model: OUTFIT_MODEL,
    max_tokens: 10000,
    output_config: { format: { type: "json_schema", schema: HAIR_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: portrait.mediaType as "image/jpeg", data: Buffer.from(portrait.bytes).toString("base64") },
          },
          {
            type: "text",
            text: [
              RESPECT,
              ...(notes ? ["", notes] : []),
              "You are writing as a hairstylist and colorist. Talk about framing, balance, movement and impression; never",
              "label a natural facial characteristic as a flaw, and never aim to make a face look smaller or slimmer.",
              "",
              "Write a personal hair guide from this portrait: rate every hairstyle option listed (recommended, alternative",
              "or less preferred) with how it changes their look, rate every hair color family with a realistic shade and",
              "accurate HEX code (say whether each is natural or bolder, and its upkeep), and give the single best hairstyle",
              "and color, plus what to tell their hairstylist in plain words.",
            ].join("\n"),
          },
        ],
      },
    ],
  });

  const answer = JSON.parse(firstText(message)) as HairAnswer;
  if (!answer.photoUsable) throw new PortraitUnusableError(answer.photoIssue || "Your face and hair aren't clear enough in this portrait. Try a front-facing photo with your hair down.");
  const { input_tokens, output_tokens } = message.usage;
  return { data: hairReport(answer), practice: false, inputTokens: input_tokens, outputTokens: output_tokens, costMicros: costMicros(input_tokens, output_tokens) };
}
