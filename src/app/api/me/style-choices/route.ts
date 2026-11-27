import { NextResponse } from "next/server";
import { asResponse, requireUser } from "@/lib/auth";
import { parseTarget, setChoice, setStyleNote, styleChoicesFor } from "@/lib/styleChoices";

const noStore = { "cache-control": "no-store" };

async function user(request: Request) {
  try {
    return { user: await requireUser(request) };
  } catch (res) {
    return { res: asResponse(res) };
  }
}

/** Their style choices: what they love, what they don't want, and their note. */
export async function GET(request: Request) {
  const { user: me, res } = await user(request);
  if (!me) return res;
  return NextResponse.json(await styleChoicesFor(me.id), { headers: noStore });
}

/** { target, label, verdict: "like" | "dislike" | null } marks one thing; { note } saves their own words. */
export async function POST(request: Request) {
  const { user: me, res } = await user(request);
  if (!me) return res;
  const body = ((await request.json().catch(() => ({}))) ?? {}) as { target?: unknown; label?: unknown; verdict?: unknown; note?: unknown };
  if (typeof body.note === "string") {
    await setStyleNote(me.id, body.note);
  } else {
    const target = parseTarget(body.target);
    const verdict = body.verdict === "like" || body.verdict === "dislike" ? body.verdict : null;
    if (!target) return NextResponse.json({ error: "Unknown choice." }, { status: 400, headers: noStore });
    await setChoice(me.id, String(body.target), typeof body.label === "string" ? body.label : target.name, verdict);
  }
  return NextResponse.json(await styleChoicesFor(me.id), { headers: noStore });
}
