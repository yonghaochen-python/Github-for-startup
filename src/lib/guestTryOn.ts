import { createHash, createHmac, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * "See it on you": one free photo try-on for a visitor without an account, offered at random (about half the time)
 * when they tap Try It Free. Each one is a real paid AI call (about 4¢), so:
 * - the whole site gives at most PER_MONTH a calendar month (UTC); once they're gone the offer stops until next month;
 * - one browser gets one, ever;
 * - one network (a home, a café, a school) gets at most NETWORK_PER_DAY a day, generous because people share Wi-Fi.
 * Only one-way codes for the browser and network are kept, with the outcome and time. The photo is used for that one
 * try-on and never stored; neither is the picture made.
 */
export const GUEST_TRY = { PER_MONTH: 250, NETWORK_PER_DAY: 3 } as const;
/** The chance the offer shows when Try It Free is tapped (while any are left this month). */
export const GUEST_OFFER_CHANCE = 0.5;
/** The browser's id (a random code, set by the server; only its one-way code is stored). */
export const GUEST_COOKIE = "virm_guest";

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};
const dayStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
/**
 * What counts toward the limits: finished try-ons, and ones still being made. A "reserved" one older than 10 minutes
 * never finished (the server stopped partway), so it no longer counts: the month's 250 are only used by real try-ons.
 */
const counted = () => ({ OR: [{ status: "done" }, { status: "reserved", createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } }] });

const hash = (kind: string, value: string) => {
  const secret = process.env.TRIAL_FINGERPRINT_SECRET;
  return secret ? createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex") : createHash("sha256").update(`virm-${kind}:${value}`).digest("hex");
};

/** This browser's id from its cookie, or a new one (to set). */
export function browserOf(request: Request): { id: string; isNew: boolean } {
  const raw = request.headers.get("cookie")?.match(new RegExp(`(?:^|; )${GUEST_COOKIE}=([0-9a-f-]{36})`))?.[1];
  return raw ? { id: raw, isNew: false } : { id: randomUUID(), isNew: true };
}
export const guestCookie = (id: string) => `${GUEST_COOKIE}=${id}; Path=/; Max-Age=${60 * 60 * 24 * 365}; HttpOnly; SameSite=Lax; Secure`;

/**
 * Whether this browser could still have its free try-on: some left this month, it hasn't had one, and its network
 * hasn't used today's (so the offer never shows only to be turned down at the end).
 */
export async function guestTryOpen(browserId: string, network: string | null = null): Promise<boolean> {
  const [month, mine, net] = await Promise.all([
    prisma.guestTry.count({ where: { ...counted(), createdAt: { gte: monthStart() } } }),
    prisma.guestTry.count({ where: { ...counted(), browser: hash("browser", browserId) } }),
    network ? prisma.guestTry.count({ where: { ...counted(), network, createdAt: { gte: dayStart() } } }) : Promise.resolve(0),
  ]);
  return month < GUEST_TRY.PER_MONTH && mine === 0 && net < GUEST_TRY.NETWORK_PER_DAY;
}

export type GuestClaim = { ok: true; id: string } | { ok: false; message: string };

/** Takes this browser's free try-on, if every limit allows; give it back with releaseGuestTry if the try-on fails. */
export async function claimGuestTry(browserId: string, network: string | null): Promise<GuestClaim> {
  const browser = hash("browser", browserId);
  const [month, mine, net] = await Promise.all([
    prisma.guestTry.count({ where: { ...counted(), createdAt: { gte: monthStart() } } }),
    prisma.guestTry.count({ where: { ...counted(), browser } }),
    network ? prisma.guestTry.count({ where: { ...counted(), network, createdAt: { gte: dayStart() } } }) : Promise.resolve(0),
  ]);
  if (mine > 0) return { ok: false, message: "You've had your free try-on. Create an account to try more, with your own clothes." };
  if (month >= GUEST_TRY.PER_MONTH) return { ok: false, message: "The free try-ons are gone for this month. Create an account to try it on you." };
  if (net >= GUEST_TRY.NETWORK_PER_DAY) return { ok: false, message: "That's all the free try-ons for this network today. Try again tomorrow, or create an account." };
  const row = await prisma.guestTry.create({ data: { browser, network, status: "reserved" }, select: { id: true } });
  return { ok: true, id: row.id };
}

export const finishGuestTry = (id: string) => prisma.guestTry.update({ where: { id }, data: { status: "done" } }).catch(() => {});
export const releaseGuestTry = (id: string) => prisma.guestTry.delete({ where: { id } }).catch(() => {});
