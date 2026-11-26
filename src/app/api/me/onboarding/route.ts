import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { asResponse, requireUser } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { SAMPLE_CLOSET } from "@/lib/sampleCloset";

const noStore = { "cache-control": "no-store" };
const PATHS = ["style", "wardrobe", "skip"] as const;
type Path = (typeof PATHS)[number];

/**
 * The welcome steps: the way in the person chose (Discover My Style, Explore My Wardrobe), and their end (done, or
 * exploring on their own). Exploring on their own can add the sample clothes, only into an empty closet. Nothing paid
 * runs here.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  const body = ((await request.json().catch(() => ({}))) ?? {}) as { path?: unknown; samples?: unknown; done?: unknown };
  const path: Path = PATHS.includes(body.path as Path) ? (body.path as Path) : "skip";

  if (path === "skip" && body.samples === true) {
    const has = await prisma.clothingItem.count({ where: { userId: user.id } });
    if (has === 0) await prisma.clothingItem.createMany({ data: SAMPLE_CLOSET.map((item) => ({ ...item, userId: user.id })) });
  }
  // The chosen way in is recorded once (it also starts the first-time walkthroughs). Choosing Discover My Style or
  // Explore My Wardrobe doesn't end the guided steps: they end when the AI Stylist's first analysis is made, when the
  // clothes from their photo are reviewed ({ done: true }), or when they explore on their own (skip).
  if (!user.onboardedAt) {
    const chosen = await prisma.analyticsEvent.count({ where: { userId: user.id, name: { startsWith: "onboarding_" } } });
    if (!chosen) await track(user.id, `onboarding_${path}`).catch(() => {});
    if (path === "skip" || body.done === true) await prisma.user.update({ where: { id: user.id }, data: { onboardedAt: new Date() } });
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
