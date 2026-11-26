import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { asResponse, requireUser } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { SAMPLE_CLOSET } from "@/lib/sampleCloset";

const noStore = { "cache-control": "no-store" };
const PATHS = ["style", "wardrobe", "skip"] as const;
type Path = (typeof PATHS)[number];

/**
 * Finishes the welcome steps (once): the person chose Discover My Style, Explore My Wardrobe, or skipped the photo.
 * Skipping can add the sample clothes, to explore with, and only into an empty closet. Nothing paid runs here.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  const body = ((await request.json().catch(() => ({}))) ?? {}) as { path?: unknown; samples?: unknown };
  const path: Path = PATHS.includes(body.path as Path) ? (body.path as Path) : "skip";

  if (path === "skip" && body.samples === true) {
    const has = await prisma.clothingItem.count({ where: { userId: user.id } });
    if (has === 0) await prisma.clothingItem.createMany({ data: SAMPLE_CLOSET.map((item) => ({ ...item, userId: user.id })) });
  }
  if (!user.onboardedAt) {
    await prisma.user.update({ where: { id: user.id }, data: { onboardedAt: new Date() } });
    await track(user.id, `onboarding_${path}`).catch(() => {});
  }
  return NextResponse.json({ ok: true }, { headers: noStore });
}
