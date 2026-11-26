import { prisma } from "@/lib/prisma";

/**
 * The first-time walkthroughs of Studio (the mirror) and the AI Stylist: for new accounts only (those who came through
 * the welcome steps), shown once per account, on any device. Finishing or skipping one ends it for good. "Show tips
 * again" in Profile brings them back for anyone. Kept as events, so no table is needed.
 */
export const TOURS = ["studio-photo", "studio-clothes", "studio", "studio-save-share", "stylist"] as const;
export type TourId = (typeof TOURS)[number];
export const isTour = (v: unknown): v is TourId => TOURS.includes(v as TourId);

/** The walkthroughs this account still has to see (none for accounts from before the welcome steps). */
export async function pendingTours(userId: string): Promise<TourId[]> {
  const events = await prisma.analyticsEvent.findMany({
    where: { userId, OR: [{ name: { startsWith: "onboarding_" } }, { name: "tours_reset" }, { name: { startsWith: "tour_done_" } }] },
    orderBy: { createdAt: "asc" },
    select: { name: true, createdAt: true },
  });
  const reset = events.filter((e) => e.name === "tours_reset").at(-1)?.createdAt ?? null;
  const eligible = Boolean(reset) || events.some((e) => e.name.startsWith("onboarding_"));
  if (!eligible) return [];
  const done = new Set(events.filter((e) => e.name.startsWith("tour_done_") && (!reset || e.createdAt > reset)).map((e) => e.name.slice("tour_done_".length)));
  return TOURS.filter((t) => !done.has(t));
}
