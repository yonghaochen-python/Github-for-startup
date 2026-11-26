"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRightIcon, ClosetIcon, SparkleIcon } from "@/components/Icons";
import { SavedPhotoImage, SavedPhotoSetup } from "@/components/SavedPhoto";
import { ErrorNote, PageShell, btnText } from "@/components/ui";

type Screen = "photo" | "paths" | "skip";

/**
 * The welcome steps for a new account, shown once: a full-body photo first (it becomes their Studio photo), then two
 * equal ways in: Discover My Style (the AI Stylist) or Explore My Wardrobe (Virm finds the clothes in the photo).
 * Skipping the photo offers the sample clothes to look around with. Nothing paid runs on this page.
 */
export default function WelcomePage() {
  const { status, user, refreshUser } = useAuth();
  const router = useRouter();
  const [screen, setScreen] = useState<Screen>("photo");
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
    await refreshUser();
    router.push(next);
  }

  if (status !== "signedIn" || !user || (user.onboarded && !leaving)) return <main className="flex-1" />;

  return (
    <main className="flex-1 pb-24">
      <PageShell className="pt-8 sm:pt-12">
        {/* Where they are: the photo, then a way in. */}
        <ol className="mb-6 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[2px]" aria-label="Steps">
          <li className={screen === "photo" ? "text-[#b06f4f]" : "text-[#5d6874]"} aria-current={screen === "photo" ? "step" : undefined}>
            1 · Your photo
          </li>
          <li className="h-px w-6 bg-[#c9d0d6]" aria-hidden />
          <li className={screen !== "photo" ? "text-[#b06f4f]" : "text-[#5d6874]"} aria-current={screen !== "photo" ? "step" : undefined}>
            2 · Your way in
          </li>
        </ol>

        {screen === "photo" && (
          <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
            <div className="max-w-xl">
              <h1 className="font-display text-[42px] leading-[0.98] tracking-[-1.2px] text-[#121821] sm:text-[64px]">
                Welcome to VIRM. <span className="italic text-[#b06f4f]">Let&apos;s make your wardrobe yours.</span>
              </h1>
              <p className="mt-5 text-[16px] leading-relaxed text-[#4f5b66]">Start with a photo and discover a new way to explore your personal style.</p>
              <p className="mt-6 text-[13px] text-[#5d6874]">A full-length photo of you: your whole outfit, shoes too if you can, in good light.</p>
              <div className="mt-6 hidden lg:block">
                <button onClick={() => setScreen("skip")} className={`${btnText} text-[#5d6874]`}>
                  Skip the photo for now
                </button>
              </div>
            </div>
            <div className="min-w-0">
              {hasPhoto && !newPhoto ? (
                // A Studio photo already saved (from before): use it, or take a new one.
                <div className="flex flex-col items-center gap-4">
                  <div className="aspect-[3/4] w-full max-w-[340px] overflow-hidden rounded-[24px] bg-[#e9edf1] shadow-[0_18px_44px_rgba(18,30,45,0.14)]">
                    <SavedPhotoImage className="h-full w-full object-cover" alt="Your Studio photo" />
                  </div>
                  <div className="flex flex-wrap justify-center gap-3">
                    <button
                      onClick={() => setScreen("paths")}
                      className="btn-tactile min-h-[48px] rounded-full bg-[#121821] px-6 py-3 text-[14px] font-semibold text-white hover:bg-[#2a3542]"
                    >
                      Use this photo
                    </button>
                    <button onClick={() => setNewPhoto(true)} className={btnText}>
                      Take a new one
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
              {/* On phones, under the photo (the photo comes first). */}
              <div className="mt-6 text-center lg:hidden">
                <button onClick={() => setScreen("skip")} className={`${btnText} text-[#5d6874]`}>
                  Skip the photo for now
                </button>
              </div>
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
                <button onClick={() => setScreen("photo")} className={`${btnText} mt-2 text-[#5d6874]`}>
                  Change photo
                </button>
              </div>
            </div>

            {/* The two ways in, equally weighted. */}
            <div className="mt-8 grid gap-5 md:grid-cols-2">
              <PathCard
                icon={<SparkleIcon className="h-5 w-5" />}
                title="Discover My Style"
                text="Get to know your personal colors, style direction, and the looks that work with your wardrobe."
                cta="Discover My Style"
                disabled={busy}
                onClick={() => finish("style", "/stylist")}
              />
              <PathCard
                icon={<ClosetIcon className="h-5 w-5" />}
                title="Explore VIRM First"
                text="Skip the style consultation for now. Let VIRM identify the clothes in your photo and start building your digital closet."
                cta="Explore My Wardrobe"
                disabled={busy}
                onClick={() => finish("wardrobe", "/studio?closet=1&add=photo")}
              />
            </div>
            <p className="mt-5 text-center text-[12.5px] text-[#5d6874]">You can do the other anytime.</p>
            {error && <ErrorNote message={error} />}
          </section>
        )}

        {screen === "skip" && (
          <section className="max-w-2xl">
            <h1 className="font-display text-[34px] leading-[1] tracking-[-0.8px] text-[#121821] sm:text-[48px]">Look around first</h1>
            <p className="mt-3 text-[15px] text-[#4f5b66]">Add your photo whenever you&apos;re ready. Until then:</p>
            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              <PathCard
                title="Explore with sample clothes"
                text="A small sample closet to try Studio and styling with. Remove it anytime."
                cta="Use sample clothes"
                disabled={busy}
                onClick={() => finish("skip", "/studio", true)}
              />
              <PathCard
                title="Start with an empty closet"
                text="Add your own clothes when you're ready."
                cta="Start empty"
                disabled={busy}
                onClick={() => finish("skip", "/studio")}
              />
            </div>
            <button onClick={() => setScreen("photo")} className={`${btnText} mt-6`}>
              ← Add my photo instead
            </button>
            {error && <ErrorNote message={error} />}
          </section>
        )}
      </PageShell>
    </main>
  );
}

function PathCard({ icon, title, text, cta, onClick, disabled }: { icon?: React.ReactNode; title: string; text: string; cta: string; onClick: () => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col rounded-[24px] bg-white p-7 shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.07)] sm:p-8">
      {icon && <span className="mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#f3ebe6] text-[#b06f4f]">{icon}</span>}
      <h2 className="font-display text-[28px] leading-tight text-[#121821]">{title}</h2>
      <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-[#4f5b66]">{text}</p>
      <button
        onClick={onClick}
        disabled={disabled}
        className="btn-tactile mt-6 inline-flex min-h-[48px] items-center justify-center gap-1.5 self-start rounded-full bg-[#121821] px-6 py-3 text-[14px] font-semibold text-white hover:bg-[#2a3542] disabled:opacity-50"
      >
        {cta} <ArrowRightIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
