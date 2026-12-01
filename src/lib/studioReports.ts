import { prisma } from "@/lib/prisma";
import { loadPortrait, portraitInfo } from "@/lib/portrait";
import { CreditError, trialCoversReport, withCredit } from "@/lib/credits";
import { PortraitUnusableError, analyzeColor, analyzeHair, analyzeMakeup, analyzeStyle, type Analysis } from "@/lib/studioAnalysis";
import type { StyledLook, StyledPiece } from "@/lib/closetLook";
import { topPicks } from "@/lib/studioPicks";
import { buildStyleProfile, type StyleProfile } from "@/lib/styleProfile";
import { describeMeasure, lightingProblem, type ColorMeasure } from "@/lib/colorMeasureTypes";
import { describeChoices, styleChoicesFor } from "@/lib/styleChoices";
import { claimFreeColor, notePaidColor, returnFreeColor, spendFreeColor } from "@/lib/freeColorReport";
import { portraitReadiness, type ReportSummary, type StudioModuleId, type StudioReportData } from "@/lib/studioModules";

/**
 * AI Stylist reports: made one module at a time, only when the person asks, and kept so opening one again is free.
 * A request id makes a repeated tap answer once, and a module that's already being made can't be started again
 * until it finishes (or is clearly stuck).
 *
 * A real analysis uses one photo credit, counted only when a real report comes back (a failure gives it back).
 */

/** Earlier reports kept per module, so people can look back. Older ones are deleted. */
const KEEP_PER_MODULE = 10;
/** A report still "generating" after this long is treated as failed, so the module can be tried again. */
const STUCK_MS = 3 * 60 * 1000;

export class ReportError extends Error {
  constructor(
    public code: "no_portrait" | "not_ready" | "unusable" | "no_credits" | "busy" | "failed" | "free_limit",
    message: string
  ) {
    super(message);
  }
}


const parse = (json: string | null): StudioReportData | null => {
  try {
    return json ? (JSON.parse(json) as StudioReportData) : null;
  } catch {
    return null;
  }
};

export type StoredReport = { id: string; module: StudioModuleId; data: StudioReportData; practice: boolean; createdAt: string; portraitVersion: string | null };

function toStored(row: { id: string; module: string; data: string | null; practice: boolean; createdAt: Date; portraitVersion: string | null }): StoredReport | null {
  const data = parse(row.data);
  return data ? { id: row.id, module: row.module as StudioModuleId, data, practice: row.practice, createdAt: row.createdAt.toISOString(), portraitVersion: row.portraitVersion } : null;
}

/** The newest finished report of each module (for the Studio home). */
export async function latestReports(userId: string): Promise<Partial<Record<StudioModuleId, ReportSummary>>> {
  const rows = await prisma.studioReport.findMany({
    where: { userId, status: "ready" },
    orderBy: { createdAt: "desc" },
    select: { id: true, module: true, createdAt: true, practice: true, portraitVersion: true },
  });
  const out: Partial<Record<StudioModuleId, ReportSummary>> = {};
  for (const r of rows) {
    const m = r.module as StudioModuleId;
    if (!out[m]) out[m] = { id: r.id, createdAt: r.createdAt.toISOString(), practice: r.practice, portraitVersion: r.portraitVersion };
  }
  // Only the newest of each module needs its data, for the first top picks on its card.
  const newest = await prisma.studioReport.findMany({ where: { id: { in: Object.values(out).map((r) => r!.id) } }, select: { id: true, module: true, data: true } });
  for (const r of newest) {
    const data = parse(r.data);
    if (data) out[r.module as StudioModuleId]!.picks = topPicks(r.module as StudioModuleId, data).slice(0, 2);
  }
  return out;
}

/** The Unified Style Profile, from each kind's newest finished report (reads saved reports only; no AI). */
export async function styleProfileFor(userId: string): Promise<StyleProfile> {
  const rows = await prisma.studioReport.findMany({
    where: { userId, status: "ready" },
    orderBy: { createdAt: "desc" },
    select: { id: true, module: true, data: true, createdAt: true, portraitVersion: true },
  });
  return buildStyleProfile(rows);
}

/** The modules being made right now (not stuck), so pages can show them as on their way. */
export async function generatingModules(userId: string): Promise<StudioModuleId[]> {
  const rows = await prisma.studioReport.findMany({
    where: { userId, status: "generating", createdAt: { gt: new Date(Date.now() - STUCK_MS) } },
    select: { module: true },
  });
  return [...new Set(rows.map((r) => r.module as StudioModuleId))];
}

/** One module's report (the newest, or the one asked for) and its history. */
export async function moduleReports(userId: string, module: StudioModuleId, id?: string) {
  const rows = await prisma.studioReport.findMany({
    where: { userId, module, status: "ready" },
    orderBy: { createdAt: "desc" },
    take: KEEP_PER_MODULE,
  });
  const chosen = (id ? rows.find((r) => r.id === id) : rows[0]) ?? null;
  const generating = await prisma.studioReport.findFirst({
    where: { userId, module, status: "generating", createdAt: { gt: new Date(Date.now() - STUCK_MS) } },
    select: { id: true },
  });
  return {
    report: chosen ? toStored(chosen) : null,
    history: rows.map((r): ReportSummary => ({ id: r.id, createdAt: r.createdAt.toISOString(), practice: r.practice })),
    generating: Boolean(generating),
  };
}

/** Makes a new report for one module. A repeat of the same request returns the same report instead of a new one. */
export async function generateReport(
  account: { id: string; role: string },
  module: StudioModuleId,
  requestId: string,
  measure: ColorMeasure | null = null,
  /** Where the request came from (a keyed hash), and whether they chose to use a credit instead of the free one. */
  options: { network?: string | null; useCredit?: boolean } = {}
): Promise<StoredReport> {
  const userId = account.id;
  const repeat = await prisma.studioReport.findUnique({ where: { userId_requestId: { userId, requestId } } });
  if (repeat) {
    const stored = repeat.status === "ready" ? toStored(repeat) : null;
    if (stored) return stored;
    throw new ReportError("busy", "This analysis is already being made. It'll be ready in a moment.");
  }

  const portrait = await loadPortrait(userId);
  if (!portrait) throw new ReportError("no_portrait", "Add your photo first.");
  // A photo the device check flagged (too small, dark, no clear face) isn't sent to the AI: no cost, no credit.
  const readiness = portraitReadiness((await portraitInfo(userId))?.checks ?? null);
  if (!readiness.ready) throw new ReportError("not_ready", `${readiness.note} Change your photo to analyze.`);

  // Clear anything stuck, then make sure this module isn't already being made.
  await prisma.studioReport.updateMany({
    where: { userId, module, status: "generating", createdAt: { lt: new Date(Date.now() - STUCK_MS) } },
    data: { status: "failed", finishedAt: new Date() },
  });
  const busy = await prisma.studioReport.findFirst({ where: { userId, module, status: "generating" }, select: { id: true } });
  if (busy) throw new ReportError("busy", "This analysis is already being made. It'll be ready in a moment.");

  // A photo whose colors can't be read well isn't sent to the AI (no cost, no credit): sunglasses over the eyes hide
  // the eyes and the light check, which makes skin read warmer than it is.
  if (measure?.lighting.eyesCovered) {
    throw new ReportError("unusable", "Your sunglasses hide your eyes, so your colors can't be read well. Use a photo without them, in daylight.");
  }
  // Light clearly too poor to read colors from (too dark, washed out, or a strong tint): asked again, free.
  const badLight = module === "color" && measure ? lightingProblem(measure) : null;
  if (badLight) throw new ReportError("unusable", badLight);

  // The account's first real Color Analysis is free (lib/freeColorReport), unless they chose to use a credit.
  const free = module === "color" && !options.useCredit ? await claimFreeColor(userId, options.network ?? null) : ({ state: "none" } as const);
  if (free.state === "limit") throw new ReportError("free_limit", free.message);

  const row = await prisma.studioReport
    .create({ data: { userId, module, status: "generating", requestId, portraitVersion: portrait.version } })
    .catch(() => null);
  if (!row) {
    if (free.state === "claimed") await returnFreeColor(free.id).catch(() => {});
    throw new ReportError("busy", "This analysis is already being made. It'll be ready in a moment.");
  }

  try {
    let made: Analysis;
    if (free.state === "claimed") {
      // Free: no credit is touched. Used only if a real report comes back; otherwise given back.
      made = await makeReport(userId, module, portrait, measure).catch(async (err) => {
        await returnFreeColor(free.id).catch(() => {});
        throw err;
      });
      if (made.practice) await returnFreeColor(free.id).catch(() => {});
      else await spendFreeColor(free.id);
    } else {
      // One photo credit for a real analysis, counted only when a real report comes back.
      // The trial covers one report of each type; any other report uses a photo credit, as always.
      const covered = await trialCoversReport(userId, module).catch(() => false);
      made = await withCredit(account, "photo", `studio-${requestId}`, () => makeReport(userId, module, portrait, measure), (r) => !r.practice, {
        trial: { kind: "report", note: module, allowed: covered },
      });
      // Their first real color report was paid: remembered, so the free one isn't offered after it.
      if (module === "color" && !made.practice) await notePaidColor(userId);
    }
    const done = await prisma.studioReport.update({
      where: { id: row.id },
      data: {
        status: "ready",
        data: JSON.stringify(made.data),
        practice: made.practice,
        inputTokens: made.inputTokens ?? null,
        outputTokens: made.outputTokens ?? null,
        costMicros: made.costMicros ?? null,
        finishedAt: new Date(),
      },
    });
    await pruneHistory(userId, module);
    // The first analysis made ends the guided first steps (onboarding), if they were still in them.
    await prisma.user.updateMany({ where: { id: userId, onboardedAt: null }, data: { onboardedAt: new Date() } }).catch(() => {});
    return toStored(done)!;
  } catch (err) {
    await prisma.studioReport.update({ where: { id: row.id }, data: { status: "failed", finishedAt: new Date() } }).catch(() => {});
    if (err instanceof ReportError) throw err;
    if (err instanceof PortraitUnusableError) throw new ReportError("unusable", err.message);
    if (err instanceof CreditError && err.code === "no_credits") throw new ReportError("no_credits", err.message);
    console.error(`Studio ${module} report failed:`, err instanceof Error ? err.message : "unknown");
    throw new ReportError("failed", "This analysis couldn't be made right now. Please try again in a moment.");
  }
}

async function pruneHistory(userId: string, module: StudioModuleId) {
  const old = await prisma.studioReport.findMany({
    where: { userId, module },
    orderBy: { createdAt: "desc" },
    skip: KEEP_PER_MODULE,
    select: { id: true },
  });
  if (old.length) await prisma.studioReport.deleteMany({ where: { id: { in: old.map((r) => r.id) } } });
}

export async function deleteReport(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.studioReport.deleteMany({ where: { userId, id } });
  return count === 1;
}


async function makeReport(userId: string, module: StudioModuleId, portrait: { bytes: Uint8Array; mediaType: string }, measure: ColorMeasure | null): Promise<Analysis> {
  const closet = module === "color" || module === "style" ? await prisma.clothingItem.findMany({ where: { userId, owned: true }, orderBy: { createdAt: "desc" } }) : [];
  if (module === "color") return analyzeColor(portrait, measure, closet, Boolean((await portraitInfo(userId))?.checks?.zoomed));
  const notes = await coloringNotes(userId, measure);
  if (module === "makeup") return analyzeMakeup(portrait, notes);
  if (module === "hair") return analyzeHair(portrait, notes);
  return analyzeStyle(portrait, closet, notes);
}

/**
 * What the other analyses should know about the person's coloring, so every report agrees: their saved color
 * analysis (when they have one) and the colors measured on their device for this photo.
 */
async function coloringNotes(userId: string, measure: ColorMeasure | null): Promise<string> {
  const [profile, choices] = await Promise.all([styleProfileFor(userId).catch(() => null), styleChoicesFor(userId).catch(() => null)]);
  const color = profile?.color ?? null;
  const parts: string[] = [];
  // What they told us themselves comes first: it always wins.
  const told = choices ? describeChoices(choices) : "";
  if (told) parts.push(told);
  if (color) {
    parts.push(
      `Their color analysis is already made: ${color.season}${color.secondary ? ` (also ${color.secondary})` : ""}, ${color.undertone} undertone. Best colors: ${color.best.map((s) => s.name).join(", ")}. Neutrals: ${color.neutrals.map((s) => s.name).join(", ")}. Less flattering: ${color.avoid.map((s) => s.name).join(", ")}. Build on it so the reports agree; only depart from it when the photo clearly shows otherwise, and then say why.`
    );
  }
  if (!color) {
    // No color analysis yet: read their coloring as carefully as it does, instead of trusting the photo's colors.
    parts.push(
      [
        "Their color analysis isn't made yet, so judge their coloring carefully before recommending any colors:",
        "first the light (warm lamps make almost anyone look warm and golden, shade and screens look cool, filters",
        "flatten everything; check neutral references like the whites of the eyes, teeth or white clothing), then",
        "the undertone under any surface redness or tan, depth, softness and contrast, and only then the colors.",
        "Don't default to warm, earthy palettes: dark hair with lighter skin is often cool or high contrast, and cool",
        "or neutral undertones are often read as warm in yellowish light. Recommend colors that make the face look",
        "brighter and clearer, never dull. When the photo can't be trusted (indoor light, sunglasses, filters), say so",
        "in the limits and keep color advice cautious.",
      ].join(" ")
    );
  }
  if (measure) parts.push(`Measured on their device from the photo's real pixels (corrected for the light when possible); use as evidence for their actual colors:\n${describeMeasure(measure)}`);
  return parts.join("\n\n");
}

/**
 * Saves the Style report's closet look after a piece is swapped or taken out. The page sends the look as it now
 * stands; only this person's own pieces are kept, and alternates must be the same kind.
 */
export async function updateStyleLook(userId: string, id: string, sent: unknown[]): Promise<StoredReport | null> {
  const row = await prisma.studioReport.findFirst({ where: { id, userId, module: "style", status: "ready" } });
  const data = row ? parse(row.data) : null;
  const extra = data?.extra as { look?: StyledLook | null } | undefined;
  if (!row || !data || !extra?.look) return null;

  const pieces = sent.slice(0, 8).filter((p): p is StyledPiece => typeof (p as StyledPiece)?.itemId === "string" && Array.isArray((p as StyledPiece)?.alternates));
  const ids = [...new Set(pieces.flatMap((p) => [p.itemId, ...p.alternates]))].filter((v) => typeof v === "string");
  const owned = await prisma.clothingItem.findMany({ where: { userId, id: { in: ids } }, select: { id: true, category: true } });
  const category = new Map(owned.map((i) => [i.id, i.category]));
  const look: StyledLook = {
    ...extra.look,
    pieces: pieces
      .filter((p) => category.has(p.itemId))
      .map((p) => ({
        itemId: p.itemId,
        why: typeof p.why === "string" ? p.why.slice(0, 240) : "",
        alternates: [...new Set(p.alternates)].filter((a) => a !== p.itemId && category.get(a) === category.get(p.itemId)).slice(0, 4),
      })),
  };
  const updated = await prisma.studioReport.update({ where: { id }, data: { data: JSON.stringify({ ...data, extra: { ...extra, look } }) } });
  return toStored(updated);
}
