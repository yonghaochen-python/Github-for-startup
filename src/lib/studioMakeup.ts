/**
 * Personal Makeup Guide: the report's own part (StudioReportData.extra). Shared by the page and the server.
 */

import type { NotedSwatch } from "@/lib/studioColor";

/** A shade with its details (newer guides): undertone, finish, and when to wear it. */
export type MakeupShade = NotedSwatch & { undertone?: string; finish?: string; when?: string };

export type MakeupExtra = {
  /** Neutral, respectful notes on visible features (never criticism). */
  features: { eyes: string; brows: string; lips: string; proportions: string; undertone: string };
  recommendations: { brows: string; eyes: string; eyeliner: string; blush: string; lips: string; base: string };
  styles: { name: string; best: boolean; why: string }[];
  shades: { eyeshadow: MakeupShade[]; blush: MakeupShade[]; lipstick: MakeupShade[]; brow: MakeupShade[] };
  direction: string;
  /** Newer guides: shades to go easy on, with why. */
  goEasy?: NotedSwatch[];
  /** Newer guides: whole looks (everyday, work, evening) made from their shades. */
  looks?: { name: string; recipe: string }[];
};
