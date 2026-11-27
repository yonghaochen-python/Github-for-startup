import { prisma } from "@/lib/prisma";

/**
 * The person's own style choices: what they love or don't want (colors, gems, styles, silhouettes, fabrics, patterns,
 * outfit formulas) and a short note in their own words. These are what they TOLD us, kept apart from what the AI saw
 * or suggested, and they always win: the analyses and (later) Studio and Ask Virm follow them.
 */
export const CHOICE_KINDS = ["color", "gem", "style", "silhouette", "fabric", "pattern", "formula", "accessory", "makeup", "hair"] as const;
export type ChoiceKind = (typeof CHOICE_KINDS)[number];
export type Verdict = "like" | "dislike";
export type StyleChoice = { target: string; kind: ChoiceKind; label: string; verdict: Verdict; hex?: string };
export type StyleChoices = { likes: StyleChoice[]; dislikes: StyleChoice[]; note: string };

const MAX_NOTE = 300;

/** "kind:name" or, for colors, "color:name|#hex". Checked loosely: only kinds we know, short names. */
export function parseTarget(target: unknown): { kind: ChoiceKind; name: string; hex?: string } | null {
  if (typeof target !== "string" || target.length > 120) return null;
  const at = target.indexOf(":");
  const kind = target.slice(0, at) as ChoiceKind;
  if (at < 1 || !CHOICE_KINDS.includes(kind)) return null;
  const [name, hex] = target.slice(at + 1).split("|");
  if (!name?.trim()) return null;
  return { kind, name: name.trim().slice(0, 60), ...(hex && /^#[0-9a-f]{6}$/i.test(hex) ? { hex: hex.toUpperCase() } : {}) };
}

export async function styleChoicesFor(userId: string): Promise<StyleChoices> {
  const [rows, user] = await Promise.all([
    prisma.styleFeedback.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 200 }),
    prisma.user.findUnique({ where: { id: userId }, select: { styleNote: true } }),
  ]);
  const choices = rows.flatMap((r) => {
    const t = parseTarget(r.target);
    return t ? [{ target: r.target, kind: t.kind, label: r.label, verdict: r.verdict as Verdict, ...(t.hex ? { hex: t.hex } : {}) }] : [];
  });
  return { likes: choices.filter((c) => c.verdict === "like"), dislikes: choices.filter((c) => c.verdict === "dislike"), note: user?.styleNote ?? "" };
}

/** Love it / Not for me (or null to take the choice back). */
export async function setChoice(userId: string, target: string, label: string, verdict: Verdict | null): Promise<void> {
  if (!verdict) {
    await prisma.styleFeedback.deleteMany({ where: { userId, target } });
    return;
  }
  const clean = label.replace(/\s+/g, " ").trim().slice(0, 60) || target;
  await prisma.styleFeedback.upsert({
    where: { userId_target: { userId, target } },
    create: { userId, target, label: clean, verdict },
    update: { label: clean, verdict },
  });
}

export async function setStyleNote(userId: string, note: string): Promise<void> {
  const clean = note.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, MAX_NOTE);
  await prisma.user.update({ where: { id: userId }, data: { styleNote: clean || null } });
}

/** Their choices as a few lines for the AI: what they told us, which always wins. Empty when there are none. */
export function describeChoices(c: StyleChoices): string {
  const list = (items: StyleChoice[]) => items.slice(0, 40).map((i) => `${i.label} (${i.kind})`).join(", ");
  const lines = [
    c.likes.length ? `They love: ${list(c.likes)}.` : "",
    c.dislikes.length ? `They don't want: ${list(c.dislikes)}.` : "",
    c.note ? `In their own words: "${c.note.replace(/"/g, "'")}"` : "",
  ].filter(Boolean);
  return lines.length
    ? `What they told us themselves (this always wins over what you see or suggest; never recommend what they don't want, and build on what they love):\n${lines.join("\n")}`
    : "";
}
