import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { limitMessage, requestIdFrom, reserveCredit, settleCredit } from "@/lib/credits";
import { newMeter } from "@/lib/anthropic";
import { trackAiCost, trackTimed } from "@/lib/analytics";
import { saveUploadedImage } from "@/lib/images";
import { detectClothingItems } from "@/lib/detectItems";
import { asResponse, requireUser } from "@/lib/auth";
import { isSavedPhotoKey, loadPersonalPhoto, photoVersion } from "@/lib/personalPhoto";
import type { SavedImage } from "@/lib/images";

const MAX_BYTES = 20 * 1024 * 1024; // 20MB

/**
 * Step 1-2 of the "Add Clothes" flow: save the photo and run detection over it.
 * Nothing is written to the closet yet — the client reviews/edits the detected
 * items and only persists them via POST /api/closet/items/bulk once confirmed.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }

  const formData = await request.formData();
  // source=studio: the person's own saved Studio photo (welcome steps, Explore My Wardrobe). It's read where it's kept,
  // privately, and no copy of it is saved anywhere; only the pieces they confirm are saved, as closet pictures.
  const fromStudio = formData.get("source") === "studio";
  const file = formData.get("photo");
  if (!fromStudio && !(file instanceof File)) {
    return NextResponse.json({ error: "No photo provided under the 'photo' field." }, { status: 400 });
  }
  if (file instanceof File && file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That photo is too large. Please use one under 20MB." }, { status: 400 });
  }
  if (fromStudio && !isSavedPhotoKey(user.selfieUrl)) {
    return NextResponse.json({ error: "Add your photo first." }, { status: 400 });
  }

  // One clothing photo from the person's allowance (the trial's first), before anything is saved or sent.
  const requestId = `closet-${requestIdFrom(formData.get("requestId"))}`;
  const reservation = await reserveCredit(user, "closet", requestId, { trial: { kind: "closet" } });
  if (!reservation.ok) return NextResponse.json({ error: limitMessage("closet", reservation), code: "no_credits" }, { status: 402 });

  let image: SavedImage;
  try {
    if (fromStudio) {
      const key = user.selfieUrl as string;
      const photo = await loadPersonalPhoto(key);
      if (!photo) throw new Error("photo");
      image = {
        url: `/api/me/photo?v=${photoVersion(key)}`,
        base64: Buffer.from(photo.bytes).toString("base64"),
        mediaType: photo.mediaType as SavedImage["mediaType"],
      };
    } else {
      image = await saveUploadedImage(file as File);
    }
  } catch (err) {
    console.error("Failed to save photo for detection:", err);
    await settleCredit(user.id, requestId, "released", "failed").catch(() => {});
    return NextResponse.json(
      { error: "Couldn't read that photo. Use a JPG, PNG, GIF, or WebP image." },
      { status: 400 }
    );
  }

  // The app sends the photo's size so the AI can mark each piece in exact pixels.
  const width = Number(formData.get("width"));
  const height = Number(formData.get("height"));
  const size = width > 0 && height > 0 ? { width: Math.round(width), height: Math.round(height) } : undefined;

  const meter = newMeter();
  try {
    // Their closet, so pieces already in it are recognized (same call; no extra AI call). And, when this exact photo
    // was read before (same fingerprint), the pieces saved from it and where they were.
    const sourceHash = String(formData.get("sourceHash") ?? "");
    const closetRows = await prisma.clothingItem.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { id: true, category: true, color: true, pattern: true, description: true, brand: true, imageUrl: true, source: true },
    });
    const items = await trackTimed(user.id, "clothes_detect", () => detectClothingItems(image, size, meter, closetRows));
    const fromThisPhoto = /^[0-9a-f]{64}$/.test(sourceHash)
      ? closetRows.filter((c) => c.source?.startsWith(`${sourceHash}:`)).map((c) => ({ id: c.id, box: c.source!.slice(65) }))
      : [];
    // What the app shows for a piece already in the closet: its picture and name.
    const matchedIds = new Set([...items.flatMap((i) => (i.closetMatch ? [i.closetMatch] : [])), ...fromThisPhoto.map((p) => p.id)]);
    const inCloset = Object.fromEntries(closetRows.filter((c) => matchedIds.has(c.id)).map((c) => [c.id, { description: c.description, imageUrl: c.imageUrl, category: c.category }]));
    await trackAiCost(user.id, "ai_cost_closet", meter);
    await settleCredit(user.id, requestId, "completed").catch(() => {});
    return NextResponse.json({ imageUrl: image.url, items, fromThisPhoto, inCloset });
  } catch (err) {
    await trackAiCost(user.id, "ai_cost_closet", meter, false);
    await settleCredit(user.id, requestId, "released", "failed").catch(() => {});
    console.error("Item detection failed:", err);
    return NextResponse.json(
      { error: "Couldn't analyze that photo right now. Please try again." },
      { status: 502 }
    );
  }
}
