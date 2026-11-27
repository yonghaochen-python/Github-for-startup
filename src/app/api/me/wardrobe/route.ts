import { NextResponse } from "next/server";
import { asResponse, requireUser } from "@/lib/auth";
import { acknowledgeWardrobe, wardrobeFor } from "@/lib/wardrobeInsights";

const noStore = { "cache-control": "no-store" };

/** Their free wardrobe insights, and whether the closet has changed enough to offer a refresh. */
export async function GET(request: Request) {
  try {
    const me = await requireUser(request);
    return NextResponse.json(await wardrobeFor(me.id), { headers: noStore });
  } catch (res) {
    return asResponse(res);
  }
}

/** { action: "ack" }: seen (Refresh, or Not now). Free: today's mix is kept to compare with next time. */
export async function POST(request: Request) {
  try {
    const me = await requireUser(request);
    const body = ((await request.json().catch(() => ({}))) ?? {}) as { action?: unknown };
    if (body.action !== "ack") return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: noStore });
    await acknowledgeWardrobe(me.id);
    return NextResponse.json(await wardrobeFor(me.id), { headers: noStore });
  } catch (res) {
    return asResponse(res);
  }
}
