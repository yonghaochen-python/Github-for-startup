import { NextResponse } from "next/server";
import { asResponse, requireUser } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { askAllowance, askVirm, cleanTurns } from "@/lib/askVirm";

const noStore = { "cache-control": "no-store" };

/** How many questions are left this month (for the panel's small counter). */
export async function GET(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  return NextResponse.json(await askAllowance(user.id), { headers: noStore });
}

/**
 * One question to Ask Virm: { turns: [{ role, text }…] (the chat so far, newest last, from the person),
 * outfit?: [closet piece ids worn in Studio], photo?: true (look at their AI Stylist portrait) }.
 * Counted only when an answer comes back; a failure costs nothing.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "Ask Virm isn't available right now." }, { status: 503, headers: noStore });
  const body = (await request.json().catch(() => ({}))) as { turns?: unknown; outfit?: unknown; photo?: unknown; mirror?: unknown; focus?: unknown };
  const turns = cleanTurns(body.turns);
  if (!turns) return NextResponse.json({ error: "Write a question first." }, { status: 400, headers: noStore });
  const allowance = await askAllowance(user.id);
  if (allowance.left === 0) {
    return NextResponse.json(
      { error: `That's all ${allowance.limit} questions for this month. They come back on ${new Date(allowance.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.`, code: "no_questions" },
      { status: 402, headers: noStore }
    );
  }
  const outfit = Array.isArray(body.outfit) ? body.outfit.filter((id): id is string => typeof id === "string").slice(0, 12) : [];
  try {
    const m = body.mirror as { outfitId?: unknown; photo?: unknown } | null | undefined;
    const mirror = m && typeof m.outfitId === "string" ? { outfitId: m.outfitId.slice(0, 40) } : m && m.photo === true ? ({ photo: true } as const) : null;
    const focus = typeof body.focus === "string" ? body.focus.slice(0, 60) : null;
    const answer = await askVirm(user.id, turns, outfit, body.photo === true, mirror, focus);
    await track(user.id, "ask_used");
    await track(user.id, "ai_cost_ask", { costMicros: answer.meter.costMicros });
    return NextResponse.json(
      { reply: answer.reply, pieceIds: answer.pieceIds, outfits: answer.outfits, left: allowance.left === null ? null : allowance.left - 1 },
      { headers: noStore }
    );
  } catch (err) {
    console.error("Ask Virm failed:", err);
    return NextResponse.json({ error: "Couldn't answer right now. Please try again." }, { status: 502, headers: noStore });
  }
}
