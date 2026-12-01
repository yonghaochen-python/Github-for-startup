import { NextResponse } from "next/server";
import { track } from "@/lib/analytics";
import { PHOTO_TRYON_MICROS } from "@/lib/aiCosts";
import { networkOf } from "@/lib/freeColorReport";
import { GUEST_LOOKS, GUEST_MEN_LOOKS } from "@/lib/guestLooks";
import { browserOf, claimGuestTry, finishGuestTry, guestCookie, guestTryOpen, releaseGuestTry } from "@/lib/guestTryOn";
import { orderedLayerEntries, type LayeringRole } from "@/lib/layering";
import { runTryOn, TryOnError, type TryOnInputItem } from "@/lib/tryOn";
import { tryOnErrorMessage, type ImageBytes } from "@/lib/tryOn/types";

const noStore = { "cache-control": "private, no-store" };
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const MAX_SHEET_BYTES = 4 * 1024 * 1024;

const withCookie = (res: NextResponse, browser: { id: string; isNew: boolean }) => {
  if (browser.isNew) res.headers.append("set-cookie", guestCookie(browser.id));
  return res;
};

async function readImage(entry: FormDataEntryValue | null, max: number): Promise<ImageBytes | null> {
  if (!(entry instanceof File) || !ACCEPTED.includes(entry.type) || entry.size > max) return null;
  return { bytes: new Uint8Array(await entry.arrayBuffer()), mediaType: entry.type };
}

/** Whether this browser may be offered its free try-on now (some left this month, and it hasn't had one). */
export async function GET(request: Request) {
  const browser = browserOf(request);
  const open = await guestTryOpen(browser.id, networkOf(request)).catch(() => false);
  return withCookie(NextResponse.json({ open }, { headers: noStore }), browser);
}

/**
 * The free try-on: the visitor's photo ("photo"), one of the demo outfits ("look", by name) and its pieces laid out on
 * one picture ("garmentSheet", made in the browser), so it's a single paid call. The photo and the picture made are
 * never stored: the picture goes straight back to the browser.
 */
export async function POST(request: Request) {
  const browser = browserOf(request);
  const reply = (body: unknown, status = 200) => withCookie(NextResponse.json(body, { status, headers: noStore }), browser);
  if (browser.isNew) return reply({ error: "Please reload the page and try again." }, 400);

  const form = await request.formData().catch(() => null);
  const slug = form?.get("look");
  const look = [...GUEST_LOOKS, ...GUEST_MEN_LOOKS].find((l) => l.slug === slug);
  const person = form ? await readImage(form.get("photo"), MAX_PHOTO_BYTES) : null;
  const sheet = form ? await readImage(form.get("garmentSheet"), MAX_SHEET_BYTES) : null;
  if (!look) return reply({ error: "Pick an outfit to try." }, 400);
  if (!person) return reply({ error: "That photo couldn't be used. Try a JPG or PNG under 6 MB." }, 400);
  if (!sheet) return reply({ error: "Couldn't prepare the outfit. Please try again." }, 400);

  const claim = await claimGuestTry(browser.id, networkOf(request));
  if (!claim.ok) return reply({ error: claim.message, code: "used" }, 429);

  const items: TryOnInputItem[] = look.items.map((p, i) => ({
    id: `guest-${i}`,
    imageUrl: p.imageUrl,
    description: p.description,
    layeringRole: p.layeringRole as LayeringRole,
    // The pieces travel together on the sheet; one by one isn't used for a guest.
    getImage: async () => sheet,
  }));
  try {
    const result = await runTryOn({ person, layers: orderedLayerEntries(items), garmentSheet: sheet }, `guest-${claim.id}`, "guest");
    if (!result.imageDataUrl) throw new TryOnError("provider_error", "No picture came back.");
    await finishGuestTry(claim.id);
    if (!result.isMock) await track(null, "guest_tryon", { costMicros: (result.calls ?? 1) * PHOTO_TRYON_MICROS });
    return reply({ image: result.imageDataUrl, look: look.name });
  } catch (err) {
    // It didn't work: the free try-on is given back.
    await releaseGuestTry(claim.id);
    if (err instanceof TryOnError) return reply({ error: tryOnErrorMessage(err) }, 502);
    console.error("Guest try-on failed:", err instanceof Error ? err.message : "unknown error");
    return reply({ error: "Couldn't make the try-on right now. Please try again." }, 500);
  }
}
