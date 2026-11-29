import { colorOfWords } from "@/lib/colorMatch";
import type { ClothingItem } from "@/components/OutfitCard";

/**
 * Virm's styling brain, on the device (free, instant, no AI). It builds many possible outfits from the closet (always
 * keeping a chosen piece, when there is one), judges each like a stylist would, and returns a few looks that each take
 * a different direction (tonal, contrast, a statement color, off duty, polished…), never three near-copies.
 *
 * What it judges, from the closet's own tags (anything a tag doesn't say is left out, never guessed):
 * - color: tonal, contrast, a statement against neutrals, or neutrals alone; and how the colors sit with the person
 *   (their profile and their own ♥ / ✕, through a weight from lib/styleLean);
 * - shape: one relaxed piece with one fitted one, not volume on volume; cropped over high-waisted;
 * - texture and pattern: one busy pattern at most, fabrics that belong together;
 * - setting and season: pieces from the same general setting, not summer shorts with a winter coat;
 * - taste: pieces they've worn together before (saved outfits) count a little, without repeating them.
 * One look may be a little less safe on purpose (a tasteful stretch).
 */

export type Piece = ClothingItem & { color?: string; pattern?: string; material?: string; formality?: string; season?: string; warmth?: string };
export type Direction = "tonal" | "contrast" | "statement" | "neutral" | "offduty" | "polished" | "layered" | "mixed";
export type Look = { key: string; items: Piece[]; direction: Direction; name: string; line: string; score: number };

type Options = {
  /** A piece every look keeps (Style this piece). */
  lockedId?: string | null;
  /** How much each piece suits the person (lib/styleLean leanWeight; about 0.1 to 4, 1 = no view). */
  weight?: (piece: Piece) => number;
  /** Outfits they saved (closet ids): pairs worn together before count a little. */
  saved?: string[][];
  /** Looks to leave out ("Another direction"): their keys. */
  exclude?: string[];
  count?: number;
};

/* ---------- reading a piece ---------- */

const NEUTRAL_WORDS = /black|white|ivory|cream|off-white|ecru|oatmeal|beige|grey|gray|charcoal|silver|taupe|stone|sand|nude|navy|denim|indigo|camel|tan|khaki|chocolate|brown/;

type Hue = { h: number; s: number; l: number; neutral: boolean; name: string };

function hsl(hex: string): { h: number; s: number; l: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/** The piece's main color (from its color words), and whether it works as a neutral. */
function hueOf(p: Piece): Hue | null {
  const words = (p.color ?? "").toLowerCase();
  const hex = colorOfWords(words);
  if (!hex) return null;
  const c = hsl(hex);
  const first = words.split(/[,/]| and | with /)[0].trim();
  // Denim of any wash works as a neutral, like it does in real outfits.
  return { ...c, neutral: NEUTRAL_WORDS.test(first) || c.s < 0.18 || /denim/.test(p.material ?? ""), name: first || words };
}

const FORMAL: Record<string, number> = { athletic: 0, casual: 1, "smart-casual": 2, formal: 3 };
const RELAXED = /oversized|relaxed|wide|baggy|loose|boxy|slouch|puffer|volume|flared|flare|balloon|poncho/;
const FITTED = /fitted|slim|skinny|tailored|cropped|bodycon|straight|pencil|mock neck|ribbed/;
/** What can go over another top: sweaters, shirts, cardigans, hoodies (not a second fitted top or blouse). */
const LAYERABLE = /cardigan|sweater|sweatshirt|hoodie|overshirt|shirt jacket|button-up shirt|flannel|vest/;
const busy = (p: Piece) => !/^(solid|plain|none|)$/i.test((p.pattern ?? "").trim()) && !/distressed/i.test(p.pattern ?? "");
const text = (p: Piece) => `${p.description ?? ""} ${p.material ?? ""}`.toLowerCase();
const isTop = (p: Piece) => p.layeringRole === "base_layer" || p.layeringRole === "mid_layer";

/* ---------- making outfits ---------- */

function pick<T>(list: T[], w: (t: T) => number): T | undefined {
  if (!list.length) return undefined;
  const ws = list.map((t) => Math.max(0.05, w(t)));
  let roll = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) if ((roll -= ws[i]) <= 0) return list[i];
  return list[list.length - 1];
}

/** One outfit: a dress, or a top with a bottom; sometimes a layer over it; shoes; now and then an accessory. */
function assemble(closet: Piece[], locked: Piece | null, w: (p: Piece) => number): Piece[] {
  const of = (role: string) => closet.filter((p) => p.layeringRole === role);
  const lockedRole = locked?.layeringRole;
  const chance = (p: number) => Math.random() < p;
  const out: Piece[] = [];
  const dresses = of("one_piece");
  const useDress = lockedRole === "one_piece" || (!locked || lockedRole === "outer_layer" || lockedRole === "shoes" || lockedRole === "accessory") && dresses.length > 0 && chance(0.25);
  if (useDress) out.push(lockedRole === "one_piece" ? locked! : pick(dresses, w)!);
  else {
    const top = isTop(locked ?? ({} as Piece)) ? locked! : pick([...of("base_layer"), ...of("mid_layer")], w);
    const bottom = lockedRole === "bottom" ? locked! : pick(of("bottom"), w);
    if (top) out.push(top);
    // Now and then a sweater, shirt or cardigan over a simple base layer (never one top under another blouse or top).
    if (top?.layeringRole === "base_layer" && !/blouse|button/.test(text(top)) && chance(0.2)) {
      const mid = pick(
        of("mid_layer").filter((m) => LAYERABLE.test(text(m))),
        w
      );
      if (mid) out.push(mid);
    }
    if (bottom) out.push(bottom);
  }
  // No coat over something already bulky (a poncho, a puffer, an oversized knit).
  const bulky = out.some((p) => p.layeringRole === "mid_layer" && /poncho|puffer|oversized/.test(text(p)));
  const outer = lockedRole === "outer_layer" ? locked : !bulky && chance(0.35) ? pick(of("outer_layer"), w) : undefined;
  if (outer) out.push(outer);
  const shoes = lockedRole === "shoes" ? locked : pick(of("shoes"), w);
  if (shoes) out.push(shoes);
  const acc = lockedRole === "accessory" ? locked : chance(0.25) ? pick(of("accessory"), w) : undefined;
  if (acc) out.push(acc);
  return [...new Set(out)];
}

/* ---------- judging an outfit ---------- */

const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

type Judged = { items: Piece[]; score: number; direction: Direction; key: string };

function judge(items: Piece[], weight: (p: Piece) => number, savedPairs: Set<string>): Judged {
  const hues = items.map(hueOf);
  const known = hues.filter((h): h is Hue => Boolean(h));
  const colorful = known.filter((h) => !h.neutral);
  let color = 0.6;
  let direction: Direction = "mixed";
  if (!colorful.length) {
    // Neutrals alone: good, better with some light-and-dark contrast.
    const spread = known.length ? Math.max(...known.map((h) => h.l)) - Math.min(...known.map((h) => h.l)) : 0;
    color = 0.62 + Math.min(0.2, spread * 0.3);
    direction = spread > 0.45 ? "contrast" : "neutral";
  } else if (colorful.length === 1) {
    // One color against neutrals: a statement.
    color = 0.82;
    direction = "statement";
  } else {
    const gaps = colorful.flatMap((a, i) => colorful.slice(i + 1).map((b) => hueGap(a.h, b.h)));
    const widest = Math.max(...gaps);
    if (widest <= 35) {
      color = 0.88;
      direction = "tonal";
    } else if (widest >= 140 && colorful.length === 2) {
      color = 0.72; // complementary: bold, works as a deliberate contrast
      direction = "contrast";
    } else if (widest <= 70) {
      color = 0.78; // neighbors on the color wheel
      direction = "tonal";
    } else {
      color = colorful.length >= 3 ? 0.25 : 0.45; // unrelated colors competing
    }
  }
  // Tonal neutrals (cream on white, camel on beige) read as tonal too.
  if (direction === "neutral" && known.length >= 2 && known.every((h) => h.neutral && h.l > 0.6)) direction = "tonal";

  // How the pieces suit them (their colors, profile and ♥ / ✕): geometric mean of the weights, scaled 0–1.
  const personal = Math.exp(items.reduce((s, p) => s + Math.log(Math.max(0.05, weight(p))), 0) / items.length);
  const taste = Math.min(1, Math.log(personal + 1) / Math.log(4));

  // Setting: everything from roughly the same occasion.
  const levels = items.map((p) => FORMAL[p.formality ?? ""] ).filter((v): v is number => v !== undefined);
  const range = levels.length ? Math.max(...levels) - Math.min(...levels) : 0;
  const setting = range <= 1 ? 1 : range === 2 ? 0.5 : 0.1;

  // Season: no summer-only piece with a winter-only one.
  const seasons = new Set(items.map((p) => p.season));
  const season = seasons.has("summer") && seasons.has("winter") ? 0.2 : 1;

  // Shape: volume in one place, not everywhere; cropped over high-waisted works.
  const top = items.find(isTop);
  const bottom = items.find((p) => p.layeringRole === "bottom");
  let shape = 0.75;
  if (top && bottom) {
    const tRel = RELAXED.test(text(top));
    const bRel = RELAXED.test(text(bottom));
    const tFit = FITTED.test(text(top));
    const bFit = FITTED.test(text(bottom));
    if (tRel && bRel) shape = 0.45;
    else if ((tRel && bFit) || (tFit && bRel)) shape = 0.95;
    if (/cropped/.test(text(top)) && /high-waist|high-rise|high waisted/.test(text(bottom))) shape = Math.min(1, shape + 0.15);
  }

  // Pattern and texture: one busy pattern at most; denim on denim only when the washes differ a lot.
  const patterns = items.filter(busy).length;
  let texture = patterns <= 1 ? 1 : 0.35;
  const denims = items.filter((p) => /denim/.test(p.material ?? "") && p.layeringRole !== "shoes");
  if (denims.length >= 2) {
    const ls = denims.map((p) => hueOf(p)?.l ?? 0.5);
    texture *= Math.max(...ls) - Math.min(...ls) > 0.3 ? 0.85 : 0.5;
  }

  // Worn together before (saved outfits): a small nod, so new combinations still win.
  const ids = items.map((p) => p.id);
  const familiar = ids.some((a, i) => ids.slice(i + 1).some((b) => savedPairs.has([a, b].sort().join("|")))) ? 0.05 : 0;

  // A full outfit: something on top, something below (or a dress), and shoes.
  const complete = (items.some((p) => p.layeringRole === "one_piece") || (top && bottom) ? 1 : 0.3) * (items.some((p) => p.layeringRole === "shoes") ? 1 : 0.85);

  // Directions that come from the setting or layers, when color doesn't define the look.
  const formalAvg = levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : 1;
  if (direction === "mixed" || direction === "neutral") {
    if (formalAvg >= 1.8) direction = "polished";
    else if (items.some((p) => p.formality === "athletic") || items.some((p) => /denim|fleece|jersey/.test(p.material ?? ""))) direction = "offduty";
    else if (items.some((p) => p.layeringRole === "outer_layer")) direction = "layered";
  }

  const score = (color * 0.3 + taste * 0.25 + setting * 0.15 + shape * 0.12 + texture * 0.1 + season * 0.08 + familiar) * complete;
  return { items, score, direction, key: [...ids].sort().join(",") };
}

/* ---------- naming a look ---------- */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortColor = (p: Piece | undefined) => (p ? (hueOf(p)?.name ?? (p.color ?? "").split(/[,/]/)[0]).toLowerCase() : "");
const noun = (p: Piece | undefined) => {
  if (!p) return "";
  const d = (p.description ?? "").toLowerCase();
  if (p.layeringRole === "shoes") return d.match(/(boots|sneakers|loafers|heels|sandals|flats|mules|clogs)/)?.[1] ?? "shoes";
  const m = d.match(/(jeans|trousers|pants|shorts|skirt|dress|blazer|coat|jacket|puffer|cardigan|sweater|sweatshirt|hoodie|shirt|blouse|top|tee|tank|boots|sneakers|loafers|heels|sandals|bag)/);
  return m?.[1] ?? p.category;
};

function describe(look: Judged): { name: string; line: string } {
  const top = look.items.find((p) => p.layeringRole === "one_piece") ?? look.items.find(isTop);
  const bottom = look.items.find((p) => p.layeringRole === "bottom");
  const outer = look.items.find((p) => p.layeringRole === "outer_layer");
  const colorful = look.items.find((p) => hueOf(p) && !hueOf(p)!.neutral);
  const a = shortColor(top);
  const b = shortColor(bottom ?? outer);
  // The lightest and darkest pieces (for a contrast), and the colors that make a tonal look.
  const byLight = look.items.filter((p) => hueOf(p)).sort((x, y) => hueOf(x)!.l - hueOf(y)!.l);
  const dark = shortColor(byLight[0]);
  const light = shortColor(byLight[byLight.length - 1]);
  const tones = [...new Set(look.items.filter((p) => hueOf(p) && !hueOf(p)!.neutral).map(shortColor))];
  const family = tones.length ? tones : [...new Set(look.items.filter((p) => p.layeringRole !== "shoes").map(shortColor))];
  switch (look.direction) {
    case "tonal":
      return {
        name: `Tonal ${family[0] || "neutrals"}`,
        line: family.length > 1 ? `${cap(family[0])} with ${family.slice(1, 3).join(" and ")}, one soft family of color.` : `${cap(family[0] || a)}, kept soft and tonal.`,
      };
    case "contrast":
      return { name: "The contrast", line: light && dark && light !== dark ? `${cap(light)} against ${dark}, sharp and clean.` : "Light against dark, sharp and clean." };
    case "statement":
      // "The coral pants lift…", "The sage jacket lifts…".
      return {
        name: `A note of ${shortColor(colorful)}`,
        line: `The ${shortColor(colorful)} ${noun(colorful)} ${/(pants|jeans|trousers|shorts|boots|sneakers|loafers|heels|sandals|leggings)$/.test(noun(colorful)) ? "lift" : "lifts"} quiet neutrals.`,
      };
    case "polished":
      return { name: "Polished", line: `${cap(a)} ${noun(top)} with ${b} ${noun(bottom ?? outer)}, ready for a day out.`.replace(/\s+/g, " ") };
    case "offduty":
      return { name: "Off duty", line: `${cap(b || a)} ${noun(bottom ?? top)} and an easy ${noun(top)}, relaxed and real.`.replace(/\s+/g, " ") };
    case "layered":
      return { name: "Layered", line: `A ${shortColor(outer)} ${noun(outer)} over ${a} for cooler hours.`.replace(/\s+/g, " ") };
    case "neutral":
      return { name: "Quiet neutrals", line: `${cap(a)} and ${b}, easy to wear anywhere.` };
    default:
      return { name: "Something different", line: `${cap(a)} with ${b}: a little unexpected.` };
  }
}

/* ---------- one outfit, judged and named (the Planner, saved days) ---------- */

/** How strong an outfit is (0–1) and its direction, by the same judgment as the looks below. */
export function rateLook(items: Piece[], weight: (p: Piece) => number = () => 1): { score: number; direction: Direction } {
  const j = judge(items, weight, new Set());
  return { score: j.score, direction: j.direction };
}

/** A name and one line for an outfit (e.g. a Planner day): what it is, in a few words. Same every time for the same pieces. */
export function nameLook(items: Piece[]): { name: string; line: string } {
  return describe(judge(items, () => 1, new Set()));
}

/** Names for several looks shown together, never the same name twice (a repeat is named by its colors). */
export function nameLooks(looks: Piece[][]): { name: string; line: string }[] {
  const used = new Set<string>();
  return looks.map((items) => {
    const d = nameLook(items);
    const name = used.has(d.name) ? cap(d.line.split(/[,:.]/)[0].replace(/^The /, "")) : d.name;
    used.add(name);
    return { name, line: d.line };
  });
}

/* ---------- choosing the looks ---------- */

/**
 * A few looks, each a different direction. The first is the strongest; the next ones are the best of other directions
 * that don't share more than one piece (besides the locked one) with a look already chosen; the last may be a tasteful
 * stretch (a bolder color story that still scores well enough).
 */
export function styleLooks(closet: Piece[], options: Options = {}): Look[] {
  const count = options.count ?? 3;
  const locked = options.lockedId ? (closet.find((p) => p.id === options.lockedId) ?? null) : null;
  const weight = options.weight ?? (() => 1);
  const savedPairs = new Set((options.saved ?? []).flatMap((ids) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b].sort().join("|")))));
  const exclude = new Set(options.exclude ?? []);

  // Many candidates, gently leaning toward what suits them (the judge decides the rest).
  const seen = new Map<string, Judged>();
  for (let i = 0; i < 400 && seen.size < 160; i++) {
    const items = assemble(closet, locked, weight);
    if (items.length < 2 || (locked && !items.includes(locked))) continue;
    const j = judge(items, weight, savedPairs);
    if (!exclude.has(j.key) && !seen.has(j.key)) seen.set(j.key, j);
  }
  const ranked = [...seen.values()].sort((a, b) => b.score - a.score);
  if (!ranked.length) return [];

  const chosen: Judged[] = [];
  // Every look must be a sound outfit: close to the strongest one, never filler.
  const floor = ranked[0].score * 0.85;
  const overlaps = (a: Judged, b: Judged) => a.items.filter((p) => p !== locked && b.items.includes(p)).length;
  const fits = (j: Judged, sameDirectionOk: boolean) =>
    chosen.every((c) => overlaps(c, j) <= 1 && (sameDirectionOk || c.direction !== j.direction));
  for (const j of ranked) {
    if (chosen.length >= count) break;
    // The last look: allowed to be a bolder stretch (a contrast or statement), if it's still a sound outfit.
    if (chosen.length === count - 1 && count > 2) {
      const stretch = ranked.find((s) => (s.direction === "contrast" || s.direction === "statement") && s.score >= ranked[0].score * 0.8 && fits(s, false));
      if (stretch) {
        chosen.push(stretch);
        break;
      }
    }
    if (j.score >= floor && fits(j, false)) chosen.push(j);
  }
  // Not enough different directions in a small closet: fill with the next best that don't repeat pieces.
  for (const j of ranked) {
    if (chosen.length >= count) break;
    if (!chosen.includes(j) && j.score >= floor && fits(j, true)) chosen.push(j);
  }

  // Names stay distinct even when two looks share a direction.
  const used = new Set<string>();
  return chosen.map((j) => {
    const described = describe(j);
    const line = described.line;
    // Two looks with the same kind of name: the second is named by its colors ("Cream against black").
    const name = used.has(described.name) ? cap(described.line.split(/[,:.]/)[0].replace(/^The /, "")) : described.name;
    used.add(name);
    return { key: j.key, items: j.items, direction: j.direction, name, line, score: Math.round(j.score * 100) / 100 };
  });
}
