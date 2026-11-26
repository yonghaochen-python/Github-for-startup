import { createHash, createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * One free Color Analysis per account: any account that has never had a real (not practice) color report gets its
 * first one without using a credit. It's given once, recorded in FirstReport (kept even when reports are deleted), and
 * only counted when a real report is made: a failure or a practice report gives it back. Reopening a saved report is
 * always free; updating it later uses credits as usual.
 *
 * Abuse limits, so many new accounts can't drain it, without blocking real people:
 * - the whole site gives at most SITE_PER_DAY a day (UTC);
 * - one network (a home, a café, a school) gets at most NETWORK_PER_DAY a day: generous, because people share Wi-Fi.
 * When a limit is reached nobody is blocked from Virm: they can try the free one tomorrow, or use a photo credit now.
 * The network is kept only as a keyed one-way hash, never the address itself.
 */
export const FREE_COLOR = { SITE_PER_DAY: 100, NETWORK_PER_DAY: 8 } as const;

const KIND = "color";
const startOfDay = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

/** A keyed one-way hash of the network a request came from (Cloudflare's connecting address), or null locally. */
export function networkOf(request: Request): string | null {
  const ip = request.headers.get("cf-connecting-ip");
  if (!ip) return null;
  const secret = process.env.TRIAL_FINGERPRINT_SECRET;
  const hash = secret ? createHmac("sha256", secret).update(`network:${ip}`).digest("hex") : createHash("sha256").update(`virm-network:${ip}`).digest("hex");
  return hash.slice(0, 32);
}

/** Whether this account still has its free Color Analysis (they've never had a real color report). */
export async function freeColorAvailable(userId: string): Promise<boolean> {
  const [first, real] = await Promise.all([
    prisma.firstReport.findUnique({ where: { userId_kind: { userId, kind: KIND } }, select: { id: true } }),
    prisma.studioReport.count({ where: { userId, module: KIND, status: "ready", practice: false } }),
  ]);
  return !first && real === 0;
}

export type FreeClaim = { state: "claimed"; id: string } | { state: "none" } | { state: "limit"; message: string };

/**
 * Takes the free report for this request, if the account still has it and today's limits allow. The database allows
 * one row per account, so two requests at once can't both get it.
 */
export async function claimFreeColor(userId: string, network: string | null): Promise<FreeClaim> {
  if (!(await freeColorAvailable(userId))) return { state: "none" };
  const since = startOfDay();
  const given = { kind: KIND, status: { in: ["free", "reserved"] }, createdAt: { gte: since } };
  const [site, net] = await Promise.all([
    prisma.firstReport.count({ where: given }),
    network ? prisma.firstReport.count({ where: { ...given, network } }) : Promise.resolve(0),
  ]);
  if (site >= FREE_COLOR.SITE_PER_DAY || net >= FREE_COLOR.NETWORK_PER_DAY) {
    return { state: "limit", message: "Today's free color analyses are all given out. Yours is saved for you: try again tomorrow, or use 1 photo credit now." };
  }
  try {
    const row = await prisma.firstReport.create({ data: { userId, kind: KIND, status: "reserved", network }, select: { id: true } });
    return { state: "claimed", id: row.id };
  } catch {
    // Another request took it a moment ago.
    return { state: "none" };
  }
}

/** The free report was made (real): it's used. */
export const spendFreeColor = (id: string) => prisma.firstReport.update({ where: { id }, data: { status: "free" } });

/** It failed or was only a practice report: given back. */
export const returnFreeColor = (id: string) => prisma.firstReport.deleteMany({ where: { id, status: "reserved" } });

/** Their first real color report was paid with a credit: remembered, so the free one isn't offered afterwards. */
export async function notePaidColor(userId: string): Promise<void> {
  await prisma.firstReport.create({ data: { userId, kind: KIND, status: "paid" } }).catch(() => {});
}
