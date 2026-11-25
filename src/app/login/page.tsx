"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { clearPendingInvite, pendingInvite } from "@/lib/pendingInvite";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { fetchWithRetry } from "@/lib/fetchRetry";

const MODELS = {
  female: {
    src: "https://images.unsplash.com/photo-1585685674190-5b11f080af33?auto=format&fit=crop&w=900&q=80",
    alt: "A woman in a white shirt and black denim jeans, seated in a soft studio",
    index: "01",
    pieces: "White shirt · Black denim",
  },
  male: {
    src: "https://images.unsplash.com/photo-1788500304887-6711fead4b54?auto=format&fit=crop&w=900&q=80",
    alt: "A man in a rust tee and stone shorts with a jacket over his shoulders, in a soft studio",
    index: "02",
    pieces: "Rust tee · Stone shorts",
  },
};

function ModelPanel({ model, className = "" }: { model: (typeof MODELS)[keyof typeof MODELS]; className?: string }) {
  return (
    <figure className={`group relative ${className}`}>
      <div
        className="relative aspect-[4/5.4] h-[min(calc(100vh-250px),640px)] overflow-hidden border bg-[#e9e6e1]"
        style={{ borderColor: "#ffffffb0", boxShadow: "0 28px 60px rgba(20,32,40,0.16)" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={model.src}
          alt={model.alt}
          className="h-full w-full object-cover object-top saturate-[.9] transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        />
      </div>
      <figcaption className="mt-3 flex items-baseline gap-3 text-[11px] font-semibold tracking-[1.4px] text-[#4f5b66]">
        <span className="text-[#29343a]">{model.index}</span>
        <span className="uppercase">{model.pieces}</span>
      </figcaption>
    </figure>
  );
}

export default function LoginPage() {
  const { completeLogin } = useAuth();
  const [devLogin, setDevLogin] = useState(false);
  // "Create your closet" links open straight on sign-up (?create=1).
  const searchParams = useSearchParams();
  const [creating, setCreating] = useState(searchParams.get("create") === "1");
  const [displayName, setDisplayName] = useState("");
  // A friend's code from a /join link (read after hydration); the box only shows when there is one.
  const savedCode = useSyncExternalStore(
    () => () => {},
    () => pendingInvite(),
    () => null
  );
  const [typedCode, setTypedCode] = useState<string | null>(null);
  const inviteCode = typedCode ?? savedCode ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Coming back from a Google sign-in that didn't work: its plain reason.
  const [error, setError] = useState<string | null>(() => searchParams.get("error")?.slice(0, 200) ?? null);
  const [googleOn, setGoogleOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchWithRetry("/api/config")
      .then((res) => (res.ok ? (res.json() as Promise<{ devLogin?: boolean; googleSignIn?: boolean }>) : null))
      .then((data) => {
        if (!data) return;
        setDevLogin(Boolean(data.devLogin));
        setGoogleOn(Boolean(data.googleSignIn));
      })
      .catch(() => {});
  }, []);

  async function handleDevLogin() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/dev-login", { method: "POST" });
      if (!res.ok) throw new Error("Dev login isn't available here.");
      completeLogin("Developer access enabled.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/auth/${creating ? "signup" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          creating ? { email, password, displayName: displayName || undefined, inviteCode: inviteCode.trim() || undefined } : { email, password }
        ),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't sign you in right now. Please try again.");
      if (creating) clearPendingInvite();
      completeLogin(creating ? "Welcome to Virm. Your closet is ready." : "Welcome back.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden">

      <header className="relative z-30 flex items-center justify-between px-6 pt-7 sm:px-10 lg:px-[42px] lg:pt-[31px]">
        <Link href="/" className="font-display text-[28px] leading-none tracking-[-0.7px] text-[#202529] lg:text-[32px]">
          Vir<em className="font-normal">m</em>
        </Link>
        <Link href="/" className="text-[12px] font-semibold text-[#3b4850] hover:text-[#121821]">
          ← Back to explore
        </Link>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-[1480px] flex-1 items-center gap-x-[clamp(24px,4vw,72px)] gap-y-8 px-6 pb-10 pt-8 sm:px-10 lg:grid-cols-[1fr_minmax(340px,430px)_1fr] lg:pt-14">
        {/* Phone/tablet: both models as a cropped strip above the form, never covering it. */}
        <div className="grid grid-cols-2 gap-3 lg:hidden">
          {[MODELS.female, MODELS.male].map((m) => (
            <div key={m.index} className="relative h-44 overflow-hidden border border-white/70 bg-[#e9e6e1] sm:h-60">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.src} alt={m.alt} className="h-full w-full object-cover object-top saturate-[.9]" />
            </div>
          ))}
        </div>

        <ModelPanel model={MODELS.female} className="hidden justify-self-end lg:block lg:-translate-y-3" />

        <form
          onSubmit={handleSubmit}
          className="mx-auto w-full max-w-[430px] rounded-[24px] bg-white p-7 shadow-[0_1px_0_rgba(18,24,33,0.03),0_18px_44px_rgba(18,30,45,0.10)] sm:p-9"
          style={{ borderColor: "#cbd7dcb0", boxShadow: "0 18px 44px rgba(20,32,40,0.07)" }}
        >
          <p className="text-[11px] font-semibold uppercase tracking-[2.2px] text-[#4f5b66]">
            {creating ? "Create your wardrobe" : "Member access"}
          </p>
          <h1 className="font-display mb-3 mt-4 text-[44px] font-normal leading-none tracking-[-1.4px] text-[#1c2328] sm:text-[52px]">
            {creating ? "Begin with your closet." : "Welcome back."}
          </h1>
          <p className="mb-8 text-[14px] leading-relaxed text-[#4f5b66]">
            {creating
              ? "Build your closet and see new ways to wear it."
              : "Sign in to your closet."}
          </p>

          {creating && (
            <label className="mb-5 flex flex-col gap-2.5 text-[11px] font-semibold tracking-[1.4px] text-[#3b4850]">
              YOUR NAME <span className="sr-only">(optional)</span>
              <input
                type="text"
                autoComplete="name"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Optional"
                className="h-12 w-full rounded-[12px] bg-white px-4 text-[14px] font-normal tracking-normal text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] outline-none placeholder:text-[#5d6874] focus:shadow-[inset_0_0_0_2px_#121821]"
              />
            </label>
          )}
          <label className="flex flex-col gap-2.5 text-[11px] font-semibold tracking-[1.4px] text-[#3b4850]">
            EMAIL ADDRESS
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-12 w-full rounded-[12px] bg-white px-4 text-[14px] font-normal tracking-normal text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] outline-none placeholder:text-[#5d6874] focus:shadow-[inset_0_0_0_2px_#121821]"
            />
          </label>
          <label className="mt-5 flex flex-col gap-2.5 text-[11px] font-semibold tracking-[1.4px] text-[#3b4850]">
            PASSWORD
            <input
              type="password"
              required
              minLength={8}
              autoComplete={creating ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={creating ? "At least 8 characters" : "Enter your password"}
              className="h-12 w-full rounded-[12px] bg-white px-4 text-[14px] font-normal tracking-normal text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] outline-none placeholder:text-[#5d6874] focus:shadow-[inset_0_0_0_2px_#121821]"
            />
          </label>

          {creating && savedCode && (
            <label className="mt-5 flex flex-col gap-2.5 text-[11px] font-semibold tracking-[1.4px] text-[#3b4850]">
              FRIEND&apos;S CODE · 14-DAY PLUS TRIAL
              <input
                type="text"
                autoCapitalize="characters"
                value={inviteCode}
                onChange={(e) => setTypedCode(e.target.value)}
                className="h-12 w-full rounded-[12px] bg-white px-4 text-[14px] font-normal uppercase tracking-normal text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] outline-none focus:shadow-[inset_0_0_0_2px_#121821]"
              />
            </label>
          )}

          {error && <p className="mt-4 text-xs text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="btn-tactile mt-7 flex h-[52px] w-full items-center justify-between rounded-full bg-[#121821] px-6 text-[14px] font-semibold text-white hover:bg-[#414d54] disabled:opacity-60"
          >
            {submitting ? "Please wait…" : creating ? "Create My Closet" : "Enter Virm"}
            <span aria-hidden className="text-base">
              →
            </span>
          </button>

          {creating && (
            <p className="mt-3 text-[12px] leading-relaxed text-[#4f5b66]">
              We record anonymous usage, like which pages are opened, to improve Virm. Never your photos, clothes or
              password.
            </p>
          )}

          {googleOn && (
            <>
              <div className="my-5 flex items-center gap-3 text-[11px] font-semibold tracking-[1.6px] text-[#5d6874]">
                <span className="h-px flex-1 bg-[#d3dbde]" />
                OR
                <span className="h-px flex-1 bg-[#d3dbde]" />
              </div>
              {/* One tap, no password: Google says who it is (a friend's invite code comes along). */}
              <a
                href={`/api/auth/google/start?${new URLSearchParams({ next: searchParams.get("next") ?? "/studio", ...(creating && inviteCode.trim() ? { invite: inviteCode.trim() } : {}) })}`}
                className="btn-tactile flex h-12 w-full items-center justify-center gap-3 rounded-full bg-white px-6 text-[14px] font-semibold text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] hover:bg-[#f4f5f6]"
              >
                <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
                  <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                  <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                  <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
                </svg>
                Continue with Google
              </a>
            </>
          )}

          {devLogin && (
            <>
              <div className="my-5 flex items-center gap-3 text-[11px] font-semibold tracking-[1.6px] text-[#5d6874]">
                <span className="h-px flex-1 bg-[#d3dbde]" />
                OR
                <span className="h-px flex-1 bg-[#d3dbde]" />
              </div>
              <button
                type="button"
                onClick={handleDevLogin}
                disabled={submitting}
                className="btn-tactile flex h-12 w-full items-center justify-between rounded-full bg-white px-6 text-[14px] font-semibold text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.18)] hover:bg-[#f4f5f6] disabled:opacity-60"
              >
                Continue with dev account
                <span className="text-[11px] tracking-[1.2px] text-[#4f5b66]">NO PASSWORD</span>
              </button>
            </>
          )}

          <div className="mt-6 flex justify-center gap-[7px] text-[13px] text-[#4f5b66]">
            <span>{creating ? "Already have an account?" : "New to Virm?"}</span>
            <button
              type="button"
              onClick={() => {
                setCreating((v) => !v);
                setError(null);
              }}
              className="border-0 border-b border-[#121821] pb-0.5 font-semibold text-[#121821]"
            >
              {creating ? "Sign in" : "Create an account"}
            </button>
          </div>
          <p className="mt-3 text-center text-[13px] text-[#4f5b66]">
            Just looking?{" "}
            <Link href="/try" className="font-semibold text-[#121821] underline-offset-4 hover:underline">
              Try it free
            </Link>
          </p>
        </form>

        <ModelPanel model={MODELS.male} className="hidden justify-self-start lg:block lg:translate-y-6" />
      </div>

    </main>
  );
}
