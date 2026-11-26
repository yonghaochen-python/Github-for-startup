import { NextResponse } from "next/server";
import { asResponse, requireUser } from "@/lib/auth";
import { track } from "@/lib/analytics";
import { isTour } from "@/lib/tours";

const noStore = { "cache-control": "no-store" };

/** A walkthrough was finished or skipped ({ id }): it won't show again for this account. { reset: true } brings them all back. */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  const body = ((await request.json().catch(() => ({}))) ?? {}) as { id?: unknown; reset?: unknown };
  if (body.reset === true) await track(user.id, "tours_reset");
  else if (isTour(body.id)) await track(user.id, `tour_done_${body.id}`);
  else return NextResponse.json({ error: "Unknown walkthrough." }, { status: 400, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
