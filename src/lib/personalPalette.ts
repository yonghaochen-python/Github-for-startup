import { colorOfWords, distance } from "@/lib/colorMatch";
import { profileColors, type StyleProfile } from "@/lib/styleProfile";
import type { StyleChoices } from "@/lib/styleChoices";
import type { Swatch } from "@/lib/studioModules";

/**
 * The final personalized colors: the AI's color assessment (from the saved reports) combined with the person's own
 * ♥ / ✕ choices, which always win. A color they love is one of their colors (never "go easy on"), even when the AI
 * rated it less; a color they don't want is never recommended, even when the AI rated it best.
 *
 * The three stay separate: the AI's assessment lives in the reports (StudioReport), their choices in StyleFeedback,
 * and this is only worked out when needed (never stored), so refreshing a report never touches their choices.
 * Every place that recommends colors uses this: the Mirror, Style it, the Planner, Ask Virm and wardrobe insights.
 */
export type PersonalColors = {
  /** Colors to wear: theirs first (♥), then the AI's best and neutrals, without anything they ✕. */
  wear: Swatch[];
  /** Colors to go easy on: what they ✕ first, then the AI's less flattering ones, without anything they ♥. */
  avoid: Swatch[];
  /** The full palette by name (newer color reports), with their choices applied the same way. */
  best: string[];
  less: string[];
  loved: Swatch[];
  skipped: Swatch[];
};

const key = (s: string) => s.trim().toLowerCase();

/** A chosen color as a swatch: its saved hex, or one guessed from its name ("Sapphire" → a blue). */
function swatchOf(c: { label: string; hex?: string }): Swatch | null {
  const hex = c.hex ?? colorOfWords(c.label);
  return hex ? { name: c.label, hex: hex.toUpperCase() } : null;
}

/** Whether two colors are the same one: the same name, or (nearly) the same shade. */
const same = (a: Swatch, b: Swatch) => key(a.name) === key(b.name) || a.hex.toUpperCase() === b.hex.toUpperCase() || distance(a.hex, b.hex) < 0.06;

export function personalColors(profile: StyleProfile | null | undefined, choices: StyleChoices | null | undefined): PersonalColors {
  const ai = profile ? profileColors(profile) : { wear: [], avoid: [] };
  const loved = (choices?.likes ?? []).filter((c) => c.kind === "color").flatMap((c) => swatchOf(c) ?? []);
  const skipped = (choices?.dislikes ?? []).filter((c) => c.kind === "color").flatMap((c) => swatchOf(c) ?? []);
  const lovedNames = new Set((choices?.likes ?? []).filter((c) => c.kind === "color").map((c) => key(c.label)));
  const skippedNames = new Set((choices?.dislikes ?? []).filter((c) => c.kind === "color").map((c) => key(c.label)));
  const notIn = (list: Swatch[]) => (s: Swatch) => !list.some((o) => same(s, o));
  const palette = profile?.color?.palette;
  return {
    wear: [...loved, ...ai.wear.filter(notIn(skipped)).filter(notIn(loved))],
    avoid: [...skipped, ...ai.avoid.filter(notIn(loved)).filter(notIn(skipped))],
    best: [...loved.map((s) => s.name), ...(palette?.best ?? []).filter((n) => !skippedNames.has(key(n)) && !lovedNames.has(key(n)))],
    less: [...skipped.map((s) => s.name), ...(palette?.less ?? []).filter((n) => !lovedNames.has(key(n)) && !skippedNames.has(key(n)))],
    loved,
    skipped,
  };
}
