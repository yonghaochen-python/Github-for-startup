import { prisma } from "@/lib/prisma";
import { withRetry } from "@/lib/dbRetry";
import { SAMPLE_CLOSET } from "@/lib/sampleCloset";

const SESSION_COOKIE = "session";
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100_000;

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return toHex(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt);
  return `${toHex(salt.buffer)}:${hash}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const candidate = await pbkdf2(password, fromHex(saltHex));
  return candidate === hashHex;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toHex(digest);
}

export function randomToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)).buffer);
}

export type SessionUser = { id: string; email: string; displayName: string | null; selfieUrl: string | null; role: string; onboardedAt: Date | null };

export async function createSession(userId: string): Promise<{ cookie: string; expiresAt: Date }> {
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.create({ data: { tokenHash, userId, expiresAt } });

  return { cookie: token, expiresAt };
}

export function sessionCookieHeader(token: string, expiresAt: Date): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Path=/",
    `Expires=${expiresAt.toUTCString()}`,
  ].join("; ");
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

function readCookie(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === cookieName) return rest.join("=");
  }
  return null;
}

export function readSessionToken(request: Request): string | null {
  return readCookie(request, SESSION_COOKIE);
}

// Dev-only: remembers an explicit logout so the local auto-login below doesn't
// silently sign the demo user straight back in (which made logout look broken).
const DEV_SIGNED_OUT_COOKIE = "dev_signed_out";

export function devSignedOutCookieHeader(signedOut: boolean): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return signedOut
    ? `${DEV_SIGNED_OUT_COOKIE}=1; SameSite=Lax; Path=/`
    : `${DEV_SIGNED_OUT_COOKIE}=; SameSite=Lax; Path=/; Max-Age=0`;
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const tokenHash = await sha256Hex(token);
  await prisma.session.deleteMany({ where: { tokenHash } });
}

const DEV_USER_EMAIL = "demo@localhost.dev";

/**
 * Local dev convenience only — gated on NODE_ENV so this never runs against the
 * production build. Finds (or creates, with a seeded sample closet) a fixed demo
 * account so the app never shows a login screen while developing locally. A real
 * session cookie, if present and valid, always takes priority over this.
 */
export const isDevMode = () => process.env.NODE_ENV !== "production";

export async function getOrCreateDevUser(): Promise<SessionUser> {
  const existing = await prisma.user.findUnique({ where: { email: DEV_USER_EMAIL } });
  if (existing) {
    await touchActivity(existing.id, existing.lastActiveAt);
    return { id: existing.id, email: existing.email, displayName: existing.displayName, selfieUrl: existing.selfieUrl, role: existing.role, onboardedAt: existing.onboardedAt };
  }

  const passwordHash = await hashPassword(randomToken());
  const user = await prisma.user.create({ data: { email: DEV_USER_EMAIL, passwordHash, onboardedAt: new Date() } });
  await prisma.clothingItem.createMany({
    data: SAMPLE_CLOSET.map((item) => ({ ...item, userId: user.id })),
  });
  return { id: user.id, email: user.email, displayName: user.displayName, selfieUrl: user.selfieUrl, role: user.role, onboardedAt: user.onboardedAt };
}

export async function getCurrentUser(request: Request): Promise<SessionUser | null> {
  const token = readSessionToken(request);
  if (token) {
    const tokenHash = await sha256Hex(token);
    const session = await withRetry(() => prisma.session.findUnique({ where: { tokenHash }, include: { user: true } }));
    if (session && session.expiresAt >= new Date()) {
      await touchActivity(session.user.id, session.user.lastActiveAt);
      return {
        id: session.user.id,
        email: session.user.email,
        displayName: session.user.displayName,
        selfieUrl: session.user.selfieUrl,
        role: session.user.role,
        onboardedAt: session.user.onboardedAt,
      };
    }
  }

  if (process.env.NODE_ENV !== "production" && !readCookie(request, DEV_SIGNED_OUT_COOKIE)) {
    return getOrCreateDevUser();
  }

  return null;
}

const ACTIVITY_INTERVAL_MS = 60 * 60 * 1000;

/** Records that the person used the app, at most once an hour (for active-user and retention stats). */
async function touchActivity(userId: string, lastActiveAt: Date | null): Promise<void> {
  if (lastActiveAt && Date.now() - lastActiveAt.getTime() < ACTIVITY_INTERVAL_MS) return;
  await prisma.user.update({ where: { id: userId }, data: { lastActiveAt: new Date() } }).catch(() => {});
}

/**
 * What a route returns from its sign-in check's catch: the Response that was thrown ("not signed in", "not found"),
 * or, for anything unexpected (a database error), a clean "try again" instead of crashing the whole request.
 */
export function asResponse(thrown: unknown): Response {
  if (thrown instanceof Response) return thrown;
  console.error("Request failed:", thrown instanceof Error ? thrown.message : thrown);
  return new Response(JSON.stringify({ error: "Virm is having trouble connecting. Please try again in a moment.", code: "unavailable" }), {
    status: 503,
    headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": "2" },
  });
}

/**
 * The signed-in user, or a clean "try again" Response (503) when the database can't be reached even after retries,
 * so a database hiccup never looks like being signed out or crashes the request.
 */
async function currentUserOr503(request: Request): Promise<SessionUser | null> {
  try {
    return await getCurrentUser(request);
  } catch (err) {
    console.error("Couldn't check the session:", err instanceof Error ? err.message : err);
    throw new Response(JSON.stringify({ error: "Virm is having trouble connecting. Please try again in a moment.", code: "unavailable" }), {
      status: 503,
      headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": "2" },
    });
  }
}

/**
 * Returns the signed-in admin, or throws a 404 Response. Admin is a role stored on the account and only ever set
 * directly in the database, so no request can grant it. Non-admins (and signed-out visitors) get "not found", so
 * they can't tell the admin area exists.
 */
export async function requireAdmin(request: Request): Promise<SessionUser> {
  const user = await currentUserOr503(request);
  if (!user || user.role !== "admin") {
    throw new Response(JSON.stringify({ error: "Not found." }), {
      status: 404,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  return user;
}

/** Returns the signed-in user, or throws a 401 Response for the route handler to return directly. */
export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await currentUserOr503(request);
  if (!user) {
    throw new Response(JSON.stringify({ error: "Not signed in." }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }
  return user;
}
