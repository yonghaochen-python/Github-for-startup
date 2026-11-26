import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { withRetry } from "@/lib/dbRetry";
import { track } from "@/lib/analytics";
import { prisma } from "@/lib/prisma";
import { saveUploadedImage } from "@/lib/images";
import { asResponse, requireUser } from "@/lib/auth";
import { CATEGORIES, FORMALITIES, SEASONS, LAYERING_ROLES, WARMTH_LEVELS, cleanBrand, type ClothingAttributes } from "@/lib/clothingTaxonomy";
import { removeBackground } from "@/lib/visualAssets";

/** "photo-fingerprint:x,y,w,h": a SHA-256 in hex and the piece's box as fractions of the photo. */
const SOURCE = /^[0-9a-f]{64}:[0-9.]{1,5},[0-9.]{1,5},[0-9.]{1,5},[0-9.]{1,5}$/;

function isValidItem(value: unknown): value is ClothingAttributes {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.category === "string" &&
    CATEGORIES.includes(v.category as (typeof CATEGORIES)[number]) &&
    typeof v.layeringRole === "string" &&
    LAYERING_ROLES.includes(v.layeringRole as (typeof LAYERING_ROLES)[number]) &&
    typeof v.warmth === "string" &&
    WARMTH_LEVELS.includes(v.warmth as (typeof WARMTH_LEVELS)[number]) &&
    typeof v.formality === "string" &&
    FORMALITIES.includes(v.formality as (typeof FORMALITIES)[number]) &&
    typeof v.season === "string" &&
    SEASONS.includes(v.season as (typeof SEASONS)[number]) &&
    typeof v.color === "string" &&
    v.color.trim().length > 0 &&
    typeof v.pattern === "string" &&
    v.pattern.trim().length > 0 &&
    typeof v.material === "string" &&
    v.material.trim().length > 0 &&
    typeof v.description === "string" &&
    v.description.trim().length > 0
  );
}

/**
 * Step 4 of the "Add Clothes" flow: persist the items the user reviewed and
 * confirmed (already-classified, no AI call here) as separate closet entries,
 * each with its own cropped image.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }

  const formData = await request.formData();
  const files = formData.getAll("images").filter((f): f is File => f instanceof File);
  const itemsRaw = formData.get("items");

  if (files.length === 0) {
    return NextResponse.json({ error: "No items to add." }, { status: 400 });
  }
  if (typeof itemsRaw !== "string") {
    return NextResponse.json({ error: "Missing item metadata." }, { status: 400 });
  }

  let parsedItems: unknown;
  try {
    parsedItems = JSON.parse(itemsRaw);
  } catch {
    return NextResponse.json({ error: "Malformed item metadata." }, { status: 400 });
  }

  if (!Array.isArray(parsedItems) || parsedItems.length !== files.length) {
    return NextResponse.json({ error: "Item metadata doesn't match the uploaded photos." }, { status: 400 });
  }
  if (!parsedItems.every(isValidItem)) {
    return NextResponse.json({ error: "One or more items has invalid or missing details." }, { status: 400 });
  }

  const results = await Promise.allSettled(
    files.map(async (file, i) => {
      const image = await withRetry(() => saveUploadedImage(file));
      const isolatedUrl = await removeBackground(image.url);
      const { source: rawSource, ...attributes } = parsedItems[i] as ClothingAttributes & { source?: unknown };
      // The photo it was found in (fingerprint and place), for spotting the same piece if that photo is read again.
      const source = typeof rawSource === "string" && SOURCE.test(rawSource) ? rawSource : null;
      // The id is chosen here, so retrying through a database hiccup can never save the piece twice: if an earlier
      // try did land, it's found instead of created again.
      const id = randomUUID();
      const data = { id, userId: user.id, imageUrl: isolatedUrl, ...attributes, brand: cleanBrand(attributes.brand), source };
      return withRetry(async () => {
        const existing = await prisma.clothingItem.findUnique({ where: { id } });
        return existing ?? (await prisma.clothingItem.create({ data }));
      });
    })
  );

  const items = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  // Which of the sent pieces each saved one is (a piece that couldn't be saved is skipped), so the app can match them.
  const indexes = results.flatMap((r, i) => (r.status === "fulfilled" ? [i] : []));
  const failedCount = results.length - items.length;
  for (const r of results) {
    if (r.status === "rejected") console.error("Failed to save a confirmed closet item:", r.reason);
  }

  if (items.length === 0) {
    return NextResponse.json({ error: "Couldn't add any of those items. Please try again." }, { status: 500 });
  }

  if (items.length > 0) await track(user.id, "clothes_added");

  return NextResponse.json(
    {
      items,
      indexes,
      ...(failedCount > 0 && {
        warning: `${failedCount} of ${results.length} items couldn't be saved and ${failedCount === 1 ? "was" : "were"} skipped.`,
      }),
    },
    { status: 201 }
  );
}
