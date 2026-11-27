/**
 * Seasonal Color Analysis: the shapes, the four seasons' reference palettes (drawn by the page, no AI needed), and
 * how a report's `extra` part is laid out. Shared by the page and the server.
 */

import type { Swatch } from "@/lib/studioModules";

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const SEASON_INFO: Record<Season, { name: string; feel: string; palette: Swatch[] }> = {
  spring: {
    name: "Spring",
    feel: "Warm, clear and light",
    palette: [
      { name: "Coral", hex: "#F27B5B" },
      { name: "Peach", hex: "#FFB38A" },
      { name: "Buttercup", hex: "#F6C945" },
      { name: "Turquoise", hex: "#30C5B5" },
      { name: "Kelly green", hex: "#4CBB17" },
      { name: "Light camel", hex: "#C8A165" },
    ],
  },
  summer: {
    name: "Summer",
    feel: "Cool, soft and light",
    palette: [
      { name: "Powder blue", hex: "#A7C7E7" },
      { name: "Lavender", hex: "#B8A9D9" },
      { name: "Dusty rose", hex: "#D8A1B0" },
      { name: "Soft teal", hex: "#6FA8A6" },
      { name: "Slate", hex: "#708090" },
      { name: "Mauve", hex: "#B784A7" },
    ],
  },
  autumn: {
    name: "Autumn",
    feel: "Warm, muted and deep",
    palette: [
      { name: "Rust", hex: "#B7410E" },
      { name: "Olive", hex: "#708238" },
      { name: "Mustard", hex: "#D9A404" },
      { name: "Deep teal", hex: "#0F7C7C" },
      { name: "Chocolate", hex: "#5C3A21" },
      { name: "Terracotta", hex: "#C8603F" },
    ],
  },
  winter: {
    name: "Winter",
    feel: "Cool, clear and high-contrast",
    palette: [
      { name: "True red", hex: "#C8102E" },
      { name: "Emerald", hex: "#046307" },
      { name: "Royal blue", hex: "#2E5AAC" },
      { name: "Black", hex: "#111111" },
      { name: "Optic white", hex: "#FAFAFA" },
      { name: "Fuchsia", hex: "#D1349B" },
    ],
  },
};

export type NotedSwatch = Swatch & { note?: string };

/** The full palette, family by family, so every kind of color is covered (not only a few favorites). */
export const COLOR_FAMILIES = ["reds", "pinks", "oranges", "yellows", "greens", "blues", "purples", "browns", "neutrals"] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];
export const FAMILY_NAMES: Record<ColorFamily, string> = {
  reds: "Reds",
  pinks: "Pinks",
  oranges: "Oranges",
  yellows: "Yellows",
  greens: "Greens",
  blues: "Blues",
  purples: "Purples",
  browns: "Browns",
  neutrals: "Black, white, grey & beige",
};
/** How a color, metal or gem works on them: best, fine, or less flattering near the face. */
export const COLOR_RATINGS = ["best", "good", "less"] as const;
export type ColorRating = (typeof COLOR_RATINGS)[number];
export type RatedSwatch = NotedSwatch & { rating: ColorRating };
/** A jewelry metal or gemstone, any kind (not a fixed list), with its color and how it works on them. */
export type Adornment = { name: string; kind: "metal" | "gem"; hex: string; rating: ColorRating; why: string };

/** The color report's own part (StudioReportData.extra). */
export type ColorExtra = {
  seasons: { season: Season; score: number; note: string }[];
  primary: { season: Season; subtype: string };
  secondary: { season: Season; subtype: string } | null;
  characteristics: { undertone: string; value: string; chroma: string; contrast: string };
  explanation: string;
  groups: { clothing: NotedSwatch[]; neutrals: NotedSwatch[]; accents: NotedSwatch[]; lessHarmonious: NotedSwatch[] };
  /** Pieces from their closet in their best colors, and those to keep away from the face (when they have pieces). */
  closet?: { best: ClosetColorPick[]; nearFace: ClosetColorPick[] };
  /** How the light in the photo was read and allowed for. */
  lighting?: string;
  /** The full palette by family (reports from before this have none). */
  families?: { family: ColorFamily; colors: RatedSwatch[] }[];
  /** Metals and gemstones, rated for them. */
  adornments?: Adornment[];
  /** Hair-color directions, rated for them. */
  hairColors?: RatedSwatch[];
};

export type ClosetColorPick = { id: string; imageUrl: string; name: string; note: string };

export const isHex = (hex: string) => /^#[0-9a-f]{6}$/i.test(hex);
