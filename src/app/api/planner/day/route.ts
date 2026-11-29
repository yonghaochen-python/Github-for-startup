import { NextResponse } from "next/server";
import { track } from "@/lib/analytics";
import { asResponse, requireUser } from "@/lib/auth";
import { DATE_RE, aroundMonth, closetFor, readMonth, saveMonth, tasteFor } from "@/lib/planner";
import { changePiece, outfitFor, outfitKey, weekOf, type DaySource } from "@/lib/planOutfits";

const noStore = { "cache-control": "no-store" };

/**
 * One day of the Planner (free: no AI). Never touches any other day.
 * - `generate: true` suggests a new outfit for the date (not saved): not the one shown (`current`), and not another
 *   outfit in the same Monday–Sunday week.
 * - `items` + `source` saves that day ("chosen" = a kept suggestion, "edited" = changed by hand); `items: []` clears it.
 */
export async function POST(request: Request) {
  let user;
  try {
    user = await requireUser(request);
  } catch (res) {
    return asResponse(res);
  }
  const body = ((await request.json().catch(() => ({}))) ?? {}) as {
    date?: unknown;
    generate?: unknown;
    current?: unknown;
    items?: unknown;
    source?: unknown;
    count?: unknown;
    lock?: unknown;
    change?: unknown;
    tried?: unknown;
  };
  const date = typeof body.date === "string" ? body.date : "";
  if (!DATE_RE.test(date)) return NextResponse.json({ error: "Choose a day." }, { status: 400, headers: noStore });
  const month = date.slice(0, 7);
  const closet = await closetFor(user.id);
  const ids = new Set(closet.map((p) => p.id));
  const listOf = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((id): id is string => typeof id === "string" && ids.has(id)))].slice(0, 8) : []);
  const [days, around] = await Promise.all([readMonth(user.id, month, ids), aroundMonth(user.id, month, ids)]);
  const plan = days ?? {};

  // Change one piece (change: its id) of the outfit on screen (current): another of its kind, not worn that week if possible.
  if (typeof body.change === "string") {
    const current = listOf(body.current);
    const week = weekOf(date);
    const weekIds = new Set(Object.entries({ ...around, ...plan }).filter(([d]) => d !== date && weekOf(d) === week).flatMap(([, day]) => day.items));
    const items = ids.has(body.change) && current.includes(body.change) ? changePiece(date, closet, await tasteFor(user.id), current, body.change, weekIds, new Set(listOf(body.tried))) : null;
    if (!items) return NextResponse.json({ error: "Nothing else of that kind in your closet yet." }, { status: 400, headers: noStore });
    return NextResponse.json({ items }, { headers: noStore });
  }

  if (body.generate === true) {
    const week = weekOf(date);
    const all = { ...around, ...plan };
    const avoid = new Set(Object.entries(all).filter(([d]) => d !== date && weekOf(d) === week).map(([, day]) => outfitKey(day.items)));
    const current = listOf(body.current);
    if (current.length) avoid.add(outfitKey(current));
    const uses = new Map<string, number>();
    for (const day of Object.values(plan)) for (const id of day.items) uses.set(id, (uses.get(id) ?? 0) + 1);
    // Up to three different looks (count), each new to the week and to the others; around a locked piece (lock).
    const count = typeof body.count === "number" ? Math.max(1, Math.min(3, Math.round(body.count))) : 1;
    const lock = typeof body.lock === "string" && ids.has(body.lock) ? body.lock : null;
    const taste = await tasteFor(user.id);
    const options: string[][] = [];
    let ranOut = false;
    for (let i = 0; i < count; i++) {
      const made = outfitFor(date, closet, taste, uses, avoid, lock);
      if (!made.items.length) break;
      ranOut ||= made.ranOut;
      if (options.some((o) => outfitKey(o) === outfitKey(made.items))) break;
      options.push(made.items);
      avoid.add(outfitKey(made.items));
      for (const id of made.items) uses.set(id, (uses.get(id) ?? 0) + 1);
    }
    if (!options.length) return NextResponse.json({ error: "Add more pieces to My Closet first." }, { status: 400, headers: noStore });
    await track(user.id, "planner_generated");
    return NextResponse.json({ items: options[0], options, ranOut }, { headers: noStore });
  }

  const items = listOf(body.items);
  const source: DaySource = body.source === "chosen" ? "chosen" : "edited";
  if (items.length) plan[date] = { items, source };
  else delete plan[date];
  await saveMonth(user.id, month, plan);
  return NextResponse.json({ date, day: plan[date] ?? null }, { headers: noStore });
}
