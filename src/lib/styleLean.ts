import { distance, colorOfWords, paletteWeight } from "@/lib/colorMatch";
import type { StyleProfile } from "@/lib/styleProfile";
import { personalColors } from "@/lib/personalPalette";
import type { StyleChoices } from "@/lib/styleChoices";
import type { Swatch } from "@/lib/studioModules";

/**
 * How the person's whole profile leans the Mirror's outfit ideas (on the device, free): their colors (AI Stylist),
 * the silhouettes, fabrics and patterns their Style report suggests, and above all their own ♥ / ✕ choices.
 * A lean, never a rule: every piece can still come up, just more or less often. Nothing is ever hidden.
 */
export type Lean = {
  palette: { wear: Swatch[]; avoid: Swatch[] } | null;
  /** From the Style report: words for what suits them ("wide-leg", "linen", "stripes"). */
  suggested: string[][];
  /** Their own choices: colors (with hex when known) and words for styles, silhouettes, fabrics, patterns… */
  loveColors: { hex?: string; words: string[]; name: string }[];
  skipColors: { hex?: string; words: string[]; name: string }[];
  love: string[][];
  skip: string[][];
};

// Words that say nothing about the look on their own ("wide-leg trousers": only "wide-leg" tells us anything).
const GENERIC = new Set(
  "with over under that this your their them they into from and the for are pieces piece look looks outfit outfits wear wearing clothes clothing style styles top tops bottom bottoms trousers pants shirt shirts dress dresses jacket jackets coat coats shoes shoe skirt skirts jeans sweater sweaters knit layer layers layering fit fits fitted cut cuts more less very some well good great best works work every day everyday light dark soft denim cotton knit knits wash washed sleeve sleeves push pushed rolled small fine tonal simple clean".split(
    " "
  )
);

/** The telling words of a phrase, roughly stemmed ("Striped shirts" → ["strip"]). */
export function keyWords(phrase: string): string[] {
  return [
    ...new Set(
      phrase
        .toLowerCase()
        .split(/[^a-z-]+/)
        .map((w) => w.replace(/^-+|-+$/g, ""))
        .filter((w) => w.length > 3 && !GENERIC.has(w))
        .map((w) => w.replace(/(ed|es|s)$/, ""))
        .filter((w) => w.length > 3)
    ),
  ];
}

const hasWord = (text: string, word: string) => text.split(/[^a-z-]+/).some((t) => t.length > 3 && (t.startsWith(word) || word.startsWith(t.replace(/(ed|es|s)$/, ""))));
const hits = (text: string, words: string[]) => words.length > 0 && words.some((w) => hasWord(text, w));

/** The lean for this person, or null when there's nothing to lean on (no reports, no choices). */
export function leanFrom(profile: StyleProfile | null | undefined, choices: StyleChoices | null | undefined): Lean | null {
  // The AI's colors with their own ♥ / ✕ applied (theirs always win).
  const palette = personalColors(profile, choices);
  const style = profile?.style;
  const suggested = [...(style?.silhouettes ?? []), ...(style?.fabrics ?? []), ...(style?.patterns ?? [])].map(keyWords).filter((w) => w.length);
  const colorOf = (c: { label: string; hex?: string }) => ({ hex: c.hex, words: keyWords(c.label), name: c.label.trim().toLowerCase() });
  const likes = choices?.likes ?? [];
  const dislikes = choices?.dislikes ?? [];
  const wordsOf = (list: typeof likes) => list.filter((c) => c.kind !== "color" && c.kind !== "gem" && c.kind !== "makeup" && c.kind !== "hair").map((c) => keyWords(c.label)).filter((w) => w.length);
  const lean: Lean = {
    palette: palette.wear.length ? { wear: palette.wear, avoid: palette.avoid } : null,
    suggested,
    loveColors: likes.filter((c) => c.kind === "color").map(colorOf),
    skipColors: dislikes.filter((c) => c.kind === "color").map(colorOf),
    love: wordsOf(likes),
    skip: wordsOf(dislikes),
  };
  const empty = !lean.palette && !suggested.length && !lean.loveColors.length && !lean.skipColors.length && !lean.love.length && !lean.skip.length;
  return empty ? null : lean;
}

type PieceText = { color?: string; material?: string; pattern?: string; description?: string };

/**
 * A weight for picking this piece (about 0.1 to 4): their own choices count most (✕ makes a piece rare, ♥ common),
 * then their colors, then what the Style report suggests. 1 when nothing is known about it.
 */
export function leanWeight(lean: Lean): (piece: object) => number {
  return (piece) => {
    const p = piece as PieceText;
    const colorText = (p.color ?? "").toLowerCase();
    const text = [p.description, p.material, p.pattern].join(" ").toLowerCase();
    let w = lean.palette ? paletteWeight(p.color, lean.palette) : 1;
    const hex = colorOfWords(p.color);
    // The same color: its full name in the piece's color ("icy blue"), or a close shade; without a shade, its words.
    const colorMatch = (c: { hex?: string; words: string[]; name: string }) =>
      (c.name.length > 2 && colorText.includes(c.name)) || (hex && c.hex ? distance(hex, c.hex) < 0.12 : hits(colorText, c.words));
    // Their own choices decide, whatever the AI rated: ✕ makes it rare, ♥ makes it one of the most likely.
    if (lean.skipColors.some(colorMatch)) w = Math.min(w, 0.12);
    else if (lean.loveColors.some(colorMatch)) w = Math.max(w, 3);
    if (lean.skip.some((words) => hits(text, words))) w *= 0.2;
    else if (lean.love.some((words) => hits(text, words))) w *= 2;
    else if (lean.suggested.some((words) => hits(text, words))) w *= 1.4;
    return Math.min(4, Math.max(0.1, w));
  };
}

/** Their profile as a few lines for Style it's AI (silhouettes, fabrics, patterns, their choices): a lean, not a rule. */
export function describeLean(profile: StyleProfile | null | undefined): string {
  const s = profile?.style;
  if (!s) return "";
  const list = (l?: string[]) => (l ?? []).slice(0, 5).join("; ");
  return [
    s.silhouettes?.length ? `Silhouettes that suit them: ${list(s.silhouettes)}.` : "",
    s.fabrics?.length ? `Fabrics and textures: ${list(s.fabrics)}.` : "",
    s.patterns?.length ? `Patterns and details: ${list(s.patterns)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
