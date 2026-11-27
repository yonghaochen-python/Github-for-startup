import { prisma } from "@/lib/prisma";
import { styleProfileFor } from "@/lib/studioReports";
import { CATEGORIES } from "@/lib/clothingTaxonomy";
import { personalColors } from "@/lib/personalPalette";
import { styleChoicesFor } from "@/lib/styleChoices";

/**
 * Wardrobe insights: free, made from the closet's own tags (no AI, no credits). What they own by kind, color family
 * and formality, how much is in their best colors, what's missing, and roughly how many outfits it makes.
 *
 * A snapshot of the mix is saved when they look (User.wardrobeSnapshot), so a REAL change can be noticed: not a few
 * more of the same, but many new pieces, a new kind, or a clear shift in the mix. Only then is a refresh offered.
 */

export const COLOR_FAMILIES = ["red", "pink", "orange", "yellow", "green", "blue", "purple", "brown", "neutral"] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** Words in a color tag → family. Checked in order, so "navy blue" is a neutral and "olive green" is green. */
const FAMILY_WORDS: [ColorFamily, RegExp][] = [
  ["neutral", /\b(black|white|ivory|cream|off[- ]?white|grey|gray|charcoal|silver|beige|ecru|oatmeal|stone|taupe|navy|denim|nude|sand)\b/],
  ["pink", /\b(pink|blush|rose|fuchsia|magenta|salmon|coral pink|mauve)\b/],
  ["red", /\b(red|burgundy|maroon|wine|crimson|scarlet|cherry|oxblood)\b/],
  ["orange", /\b(orange|coral|rust|terracotta|peach|apricot|tangerine|copper)\b/],
  ["yellow", /\b(yellow|mustard|gold|lemon|butter|ochre)\b/],
  ["green", /\b(green|olive|sage|mint|khaki|emerald|forest|teal|lime|jade)\b/],
  ["blue", /\b(blue|cobalt|azure|sky|turquoise|aqua|indigo|cyan|periwinkle)\b/],
  ["purple", /\b(purple|lilac|lavender|violet|plum|eggplant|aubergine)\b/],
  ["brown", /\b(brown|camel|tan|chocolate|cognac|caramel|mocha|coffee|chestnut|tobacco)\b/],
];

/** The family of a color tag ("light wash denim blue" → neutral, "sage" → green), or null when it can't tell. */
export function colorFamily(color: string): ColorFamily | null {
  const c = color.toLowerCase();
  for (const [family, words] of FAMILY_WORDS) if (words.test(c)) return family;
  return null;
}

type Piece = { category: string; color: string; pattern: string; formality: string; season: string };

export type WardrobeInsights = {
  total: number;
  /** Pieces of each kind (top, bottom…), only kinds they have. */
  kinds: { kind: string; count: number }[];
  /** Color families, most owned first, as a share of the closet (0–1). */
  colors: { family: ColorFamily; share: number }[];
  formality: { level: string; count: number }[];
  patterned: number;
  /** From their Seasonal Color Analysis: pieces in their best colors, and in their less-flattering ones. */
  palette: { best: number; less: number } | null;
  /** What's missing, in a few words each ("No shoes yet"). */
  gaps: string[];
  /** Roughly how many outfits their closet makes (a top and a bottom, or a dress, with shoes when they have them). */
  outfits: number;
};

/** Snapshot of the mix: how many pieces, and the share of each kind, color family and formality. */
type Snapshot = { total: number; kinds: Record<string, number>; colors: Record<string, number>; formality: Record<string, number>; at: string };

const shares = (list: string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const k of list) out[k] = (out[k] ?? 0) + 1;
  for (const k in out) out[k] = Math.round((out[k] / Math.max(1, list.length)) * 1000) / 1000;
  return out;
};

/** The largest change in any one share between two mixes (0–1). */
const shift = (a: Record<string, number>, b: Record<string, number>) =>
  Math.max(0, ...[...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0))));

/** Whether a color tag matches one of the palette's names (by its words, so "soft navy" matches "navy"). */
const matches = (color: string, names: string[]) => {
  const c = color.toLowerCase();
  return names.some((n) => {
    const words = n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
    return words.length > 0 && words.every((w) => c.includes(w));
  });
};

function insightsOf(pieces: Piece[], palette: { best: string[]; less: string[] } | null): WardrobeInsights {
  const count = (pick: (p: Piece) => string) => {
    const m = new Map<string, number>();
    for (const p of pieces) m.set(pick(p), (m.get(pick(p)) ?? 0) + 1);
    return m;
  };
  const kindCount = count((p) => p.category);
  const kinds = CATEGORIES.filter((k) => kindCount.has(k)).map((kind) => ({ kind, count: kindCount.get(kind)! }));
  const famCount = new Map<ColorFamily, number>();
  for (const p of pieces) {
    const f = colorFamily(p.color);
    if (f) famCount.set(f, (famCount.get(f) ?? 0) + 1);
  }
  const colors = [...famCount.entries()].sort((a, b) => b[1] - a[1]).map(([family, n]) => ({ family, share: n / Math.max(1, pieces.length) }));
  const formality = [...count((p) => p.formality).entries()].sort((a, b) => b[1] - a[1]).map(([level, count]) => ({ level, count }));
  const patterned = pieces.filter((p) => p.pattern && !/^(solid|none|plain)$/i.test(p.pattern.trim())).length;

  const gaps: string[] = [];
  if (pieces.length) {
    const has = (k: string) => kindCount.has(k);
    if (!has("top") && !has("dress")) gaps.push("No tops yet");
    if (!has("bottom") && !has("dress")) gaps.push("No bottoms yet");
    if (!has("shoes")) gaps.push("No shoes yet");
    if (!has("outerwear")) gaps.push("No jacket or coat");
    if (pieces.length >= 8 && !pieces.some((p) => p.formality === "formal" || p.formality === "smart-casual")) gaps.push("Nothing dressy");
  }

  const tops = kindCount.get("top") ?? 0;
  const outfits = (tops * (kindCount.get("bottom") ?? 0) + (kindCount.get("dress") ?? 0)) * Math.max(1, kindCount.get("shoes") ?? 0);

  return {
    total: pieces.length,
    kinds,
    colors,
    formality,
    patterned,
    palette:
      palette && (palette.best.length || palette.less.length)
        ? { best: pieces.filter((p) => matches(p.color, palette.best)).length, less: pieces.filter((p) => !matches(p.color, palette.best) && matches(p.color, palette.less)).length }
        : null,
    gaps,
    outfits,
  };
}

function snapshotOf(pieces: Piece[]): Snapshot {
  return {
    total: pieces.length,
    kinds: shares(pieces.map((p) => p.category)),
    colors: shares(pieces.map((p) => colorFamily(p.color) ?? "other")),
    formality: shares(pieces.map((p) => p.formality)),
    at: new Date().toISOString(),
  };
}

function readSnapshot(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<Snapshot>;
    return typeof s.total === "number" && s.kinds && s.colors && s.formality ? (s as Snapshot) : null;
  } catch {
    return null;
  }
}

export type WardrobeChange = { offer: boolean; added: number; reason: "many-new" | "new-kind" | "new-mix" | null };

/**
 * Whether the closet has REALLY changed since they last looked: 100+ new pieces; a kind they didn't have; 20+ new
 * with a clear shift in the mix; or 10+ new with a big shift. A few more of the same is not a change.
 */
export function changeSince(before: Snapshot | null, now: Snapshot): WardrobeChange {
  if (!before) return { offer: false, added: 0, reason: null };
  const added = Math.max(0, now.total - before.total);
  if (added >= 100) return { offer: true, added, reason: "many-new" };
  if (added >= 3 && Object.keys(now.kinds).some((k) => !(k in before.kinds))) return { offer: true, added, reason: "new-kind" };
  const moved = Math.max(shift(before.kinds, now.kinds), shift(before.colors, now.colors), shift(before.formality, now.formality));
  if ((added >= 20 && moved >= 0.1) || (added >= 10 && moved >= 0.15)) return { offer: true, added, reason: "new-mix" };
  return { offer: false, added, reason: null };
}

const PIECE = { category: true, color: true, pattern: true, formality: true, season: true } as const;

/** Their insights and whether a refresh is worth offering. The first time, today's mix is kept as the starting point. */
export async function wardrobeFor(userId: string): Promise<{ insights: WardrobeInsights; change: WardrobeChange; styleReport: boolean }> {
  const [pieces, profile, user, choices] = await Promise.all([
    prisma.clothingItem.findMany({ where: { userId }, select: PIECE }),
    styleProfileFor(userId).catch(() => null),
    prisma.user.findUnique({ where: { id: userId }, select: { wardrobeSnapshot: true } }),
    styleChoicesFor(userId).catch(() => null),
  ]);
  // Their colors with their own ♥ / ✕ applied (theirs always win): the full palette's names when there is one.
  const mine = personalColors(profile, choices);
  const palette = profile?.color || mine.loved.length || mine.skipped.length
    ? profile?.color?.palette
      ? { best: mine.best, less: mine.less }
      : { best: mine.wear.map((s) => s.name), less: mine.avoid.map((s) => s.name) }
    : null;
  const now = snapshotOf(pieces);
  const before = readSnapshot(user?.wardrobeSnapshot ?? null);
  // A closet with a few pieces is the starting point once it has some, so the first real growth can be noticed.
  if (!before && pieces.length >= 3) await saveSnapshot(userId, now);
  return { insights: insightsOf(pieces, palette), change: changeSince(before, now), styleReport: Boolean(profile?.style) };
}

async function saveSnapshot(userId: string, snap: Snapshot) {
  await prisma.user.update({ where: { id: userId }, data: { wardrobeSnapshot: JSON.stringify(snap) } });
}

/** Seen (Refresh my insights, or Not now): today's mix becomes the one to compare with next. */
export async function acknowledgeWardrobe(userId: string): Promise<void> {
  const pieces = await prisma.clothingItem.findMany({ where: { userId }, select: PIECE });
  await saveSnapshot(userId, snapshotOf(pieces));
}
