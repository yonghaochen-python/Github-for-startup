import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { asResponse, requireUser } from "@/lib/auth";
import { deleteOutfitTryOns } from "@/lib/personalPhoto";
import { CATEGORIES, FORMALITIES, SEASONS, LAYERING_ROLES, WARMTH_LEVELS } from "@/lib/classify";
import { cleanBrand } from "@/lib/clothingTaxonomy";

const EDITABLE_STRING_FIELDS = ["color", "pattern", "material", "description"] as const;

export async function PATCH(request: Request, ctx: RouteContext<"/api/closet/items/[id]">) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }

  const { id } = await ctx.params;
  const body: unknown = await request.json().catch(() => ({}));
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const data: Record<string, string | boolean | null> = {};
  const b = body as Record<string, unknown>;

  if ("category" in b) {
    if (typeof b.category !== "string" || !CATEGORIES.includes(b.category as (typeof CATEGORIES)[number])) {
      return NextResponse.json({ error: "Invalid category." }, { status: 400 });
    }
    data.category = b.category;
  }
  if ("formality" in b) {
    if (typeof b.formality !== "string" || !FORMALITIES.includes(b.formality as (typeof FORMALITIES)[number])) {
      return NextResponse.json({ error: "Invalid formality." }, { status: 400 });
    }
    data.formality = b.formality;
  }
  if ("season" in b) {
    if (typeof b.season !== "string" || !SEASONS.includes(b.season as (typeof SEASONS)[number])) {
      return NextResponse.json({ error: "Invalid season." }, { status: 400 });
    }
    data.season = b.season;
  }
  if ("layeringRole" in b) {
    if (typeof b.layeringRole !== "string" || !LAYERING_ROLES.includes(b.layeringRole as (typeof LAYERING_ROLES)[number])) {
      return NextResponse.json({ error: "Invalid layering role." }, { status: 400 });
    }
    data.layeringRole = b.layeringRole;
  }
  if ("warmth" in b) {
    if (typeof b.warmth !== "string" || !WARMTH_LEVELS.includes(b.warmth as (typeof WARMTH_LEVELS)[number])) {
      return NextResponse.json({ error: "Invalid warmth level." }, { status: 400 });
    }
    data.warmth = b.warmth;
  }
  for (const field of EDITABLE_STRING_FIELDS) {
    if (field in b) {
      if (typeof b[field] !== "string" || !b[field].trim()) {
        return NextResponse.json({ error: `Invalid ${field}.` }, { status: 400 });
      }
      data[field] = b[field].trim();
    }
  }

  // My clothes (owned) or Unowned.
  if ("owned" in b) {
    if (typeof b.owned !== "boolean") return NextResponse.json({ error: "Invalid owned." }, { status: 400 });
    data.owned = b.owned;
  }

  // The brand is optional: an empty value clears it.
  if ("brand" in b) data.brand = cleanBrand(b.brand);

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No fields to update." }, { status: 400 });
  }

  const existing = await prisma.clothingItem.findUnique({ where: { id } });
  if (!existing || existing.userId !== user.id) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const item = await prisma.clothingItem.update({ where: { id }, data });
  return NextResponse.json({ item });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/closet/items/[id]">) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }

  const { id } = await ctx.params;
  await prisma.clothingItem.deleteMany({ where: { id, userId: user.id } });

  // Deleting the item cascades and drops it from any outfit that used it — an
  // outfit left with zero items is meaningless, so remove those too.
  const orphaned = await prisma.outfit.findMany({
    where: { userId: user.id, items: { none: {} } },
    select: { id: true },
  });
  if (orphaned.length > 0) {
    await prisma.outfit.deleteMany({ where: { id: { in: orphaned.map((o) => o.id) } } });
    await deleteOutfitTryOns(user.id, orphaned.map((o) => o.id)).catch(() => {});
  }

  return NextResponse.json({ ok: true });
}
