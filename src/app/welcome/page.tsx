"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRightIcon, ClosetIcon, SparkleIcon } from "@/components/Icons";
import { SavedPhotoImage, SavedPhotoSetup } from "@/components/SavedPhoto";
import { ErrorNote, PageShell } from "@/components/ui";
import { SAMPLE_CLOSET } from "@/lib/sampleCloset";
import { setOnboardingPath } from "@/lib/onboardingPath";

type Screen = "photo" | "paths" | "skip";

/** The welcome steps' small choices: all the same size and look, so none stands out oddly. */
const choice =
  "btn-tactile min-h-[46px] rounded-full bg-white px-3 text-[14px] font-semibold text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.14)] hover:bg-[#f4f5f6]";

/**
 * The welcome steps for a new account, shown once: a full-body photo first (it becomes their Studio photo), then two
 * equal ways in: Discover My Style (the AI Stylist) or Explore My Wardrobe (Virm finds the clothes in the photo).
 * Skipping the photo offers the sample clothes to look around with. Nothing paid runs on this page.
 */
export default function WelcomePage() {
  const { status, user, refreshUser } = useAuth();
  const router = useRouter();
  // ?step=paths: back from a way in (AI Stylist's Back), straight to the choice.
  const searchParams = useSearchParams();
  const [screen, setScreen] = useState<Screen>(() => (searchParams.get("step") === "paths" ? "paths" : "photo"));
  const [newPhoto, setNewPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set once a way in is chosen, so the "already done" redirect below doesn't race the chosen page.
  const [leaving, setLeaving] = useState(false);
  const hasPhoto = Boolean(user?.photoVersion);

  // Each step starts at the top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [screen]);

  // Already through the welcome steps: straight to Studio.
  useEffect(() => {
    if (status === "signedIn" && user?.onboarded && !leaving) router.replace("/studio");
  }, [status, user?.onboarded, router, leaving]);

  async function finish(path: "style" | "wardrobe" | "skip", next: string, samples = false) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/me/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, samples }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      return setError("Couldn't continue right now. Please try again.");
    }
    setLeaving(true);
    // On a way in, the guide continues there (no app bar, Back returns here) until it's done; skipping ends it now.
    setOnboardingPath(path === "skip" ? null : path);
    await refreshUser();
    router.push(next);
  }

  if (status !== "signedIn" || !user || (user.onboarded && !leaving)) return <main className="flex-1" />;

  return (
    <main className="flex-1 pb-24">
      <PageShell className="pt-4 sm:pt-6">
        {/* Back, top left: to the photo from the next screens, or from a new photo to the one they had. Nothing to go
            back to on the very first screen. */}
        {(screen !== "photo" || (newPhoto && hasPhoto)) && (
          <button
            onClick={() => (screen !== "photo" ? setScreen("photo") : setNewPhoto(false))}
            className="mb-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#3b4850] hover:text-[#121821]"
          >
            <span aria-hidden>←</span> Back
          </button>
        )}
        {screen === "photo" && (
          <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
            <div className="max-w-xl">
              <h1 className="font-display text-[42px] leading-[0.98] tracking-[-1.2px] text-[#121821] sm:text-[64px]">
                Welcome to VIRM. <span className="italic text-[#b06f4f]">Let&apos;s make your wardrobe yours.</span>
              </h1>
            </div>
            <div className="min-w-0">
              {hasPhoto && !newPhoto ? (
                // A Studio photo already saved (from before): use it, or take a new one.
                <div className="flex flex-col items-center gap-4">
                  <div className="aspect-[3/4] w-full max-w-[340px] overflow-hidden rounded-[24px] bg-[#e9edf1] shadow-[0_18px_44px_rgba(18,30,45,0.14)]">
                    <SavedPhotoImage className="h-full w-full object-cover" alt="Your Studio photo" />
                  </div>
                  {/* Three matching buttons in one row. */}
                  <div className="grid w-full max-w-[340px] grid-cols-3 gap-2">
                    <button onClick={() => setScreen("paths")} className={choice}>
                      Use photo
                    </button>
                    <button onClick={() => setNewPhoto(true)} className={choice}>
                      New photo
                    </button>
                    <button onClick={() => setScreen("skip")} className={choice}>
                      Skip photo
                    </button>
                  </div>
                </div>
              ) : (
                <SavedPhotoSetup
                  onSaved={() => {
                    setNewPhoto(false);
                    setScreen("paths");
                  }}
                  onCancel={hasPhoto ? () => setNewPhoto(false) : undefined}
                />
              )}
              {/* No photo at all yet: Skip sits under the photo step (with a photo, Cancel goes back to the row with Skip). */}
              {!hasPhoto && (
                <div className="mx-auto mt-3 w-full max-w-[340px]">
                  <button onClick={() => setScreen("skip")} className={`${choice} w-full`}>
                    Skip photo
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {screen === "paths" && (
          <section>
            <div className="flex items-end gap-5">
              <div className="h-[132px] w-[99px] shrink-0 overflow-hidden rounded-[16px] bg-[#e9edf1] sm:h-[176px] sm:w-[132px]">
                <SavedPhotoImage className="h-full w-full object-cover" alt="Your photo" />
              </div>
              <div className="min-w-0 pb-1">
                <h1 className="font-display text-[34px] leading-[1] tracking-[-0.8px] text-[#121821] sm:text-[48px]">Where would you like to start?</h1>
              </div>
            </div>

            {/* The two ways in, equally weighted. */}
            <div className="mt-8 grid gap-5 md:grid-cols-2">
              <PathCard icon={<SparkleIcon className="h-5 w-5" />} title="Discover My Style" disabled={busy} onClick={() => finish("style", "/stylist")} />
              <PathCard icon={<ClosetIcon className="h-5 w-5" />} title="Explore My Wardrobe" disabled={busy} onClick={() => finish("wardrobe", "/studio?closet=1&add=photo")} />
            </div>
            {/* Or no guide at all. */}
            <div className="mt-5 text-center">
              <button onClick={() => setScreen("skip")} className={choice}>
                <span className="px-4">Explore on my own</span>
              </button>
            </div>
            {error && <ErrorNote message={error} />}
          </section>
        )}

        {screen === "skip" && (
          // In the middle of the screen: the title and its two choices.
          <section className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col justify-center text-center">
            <h1 className="font-display text-[36px] leading-[1] tracking-[-0.8px] text-[#121821] sm:text-[48px]">Start with wardrobe</h1>
            <div className="mt-8 grid gap-4">
              <PathCard title={`${SAMPLE_CLOSET.length} sample clothes`} disabled={busy} onClick={() => finish("skip", "/studio", true)} />
              <PathCard title="Empty closet" disabled={busy} onClick={() => finish("skip", "/studio")} />
            </div>
            {error && <ErrorNote message={error} />}
          </section>
        )}
      </PageShell>
    </main>
  );
}

function PathCard({ icon, title, onClick, disabled }: { icon?: React.ReactNode; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="btn-tactile group flex items-center gap-4 rounded-[24px] bg-white p-6 text-left shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.07)] hover:shadow-[0_1px_0_rgba(18,24,33,0.03),0_18px_44px_rgba(18,30,45,0.12)] disabled:opacity-50 sm:p-8"
    >
      {icon && <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f3ebe6] text-[#b06f4f]">{icon}</span>}
      <span className="min-w-0 flex-1 font-display text-[26px] leading-tight text-[#121821] sm:text-[30px]">{title}</span>
      <ArrowRightIcon className="h-5 w-5 shrink-0 text-[#121821] transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}
