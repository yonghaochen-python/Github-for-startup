"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRightIcon, CameraIcon, CheckIcon, MirrorIcon } from "@/components/Icons";
import { PageShell, surface } from "@/components/ui";
import { BackToMyStyle } from "@/components/BackToMyStyle";
import { ModuleVisual } from "@/components/studio/ModuleVisual";
import { PortraitControls } from "@/components/studio/PortraitPanel";
import { PickSwatches } from "@/components/studio/TopPicks";
import { StyleProfileBoard } from "@/components/studio/StyleProfile";
import { portraitUrl, useStudio } from "@/components/studio/useStudio";
import { STUDIO_MODULES, portraitReadiness, studioModule, type StudioModuleId } from "@/lib/studioModules";
import { Tips, type Tip } from "@/components/Tips";

/** New accounts' first walkthrough of the AI Stylist (once per account). */
const STYLIST_TIPS: Tip[] = [
  { target: 'ol[aria-label="Steps"]', text: "Your steps." },
  { target: '[data-tip="stylist-next"]', text: "Your next step. Press Start." },
  { target: '[data-tip="stylist-photo"]', text: "Your photo." },
  { target: 'section[aria-label="Analyses"] li', text: "All your analyses." },
];

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** One line each, for the cards (the full descriptions are on each analysis). */
const SHORT: Record<StudioModuleId, string> = {
  color: "Your season, and the palette that lights you up.",
  makeup: "Shades and finishes for brows, eyes, cheeks and lips.",
  hair: "Cuts, lengths and hair colors that frame your face.",
  style: "Your style direction, jewelry, and a look from your closet.",
};

type Status = "none" | "making" | "done" | "earlier";

/** The order the analyses are suggested in: colors first, since the others build on them. */
const ORDER: StudioModuleId[] = ["color", "style", "makeup", "hair"];

const STATUS: Record<Status, { chip: string; action: string }> = {
  none: { chip: "Not started", action: "Open" },
  making: { chip: "Analyzing…", action: "Analyzing" },
  done: { chip: "Completed", action: "View report" },
  earlier: { chip: "From earlier photo", action: "View report" },
};

/**
 * AI Stylist: a personal beauty and fashion consultation. The person's photo, and four analyses made from it
 * (color, makeup, hair, style), each made only when they press Analyze and kept to reopen for free.
 */
export default function StylistPage() {
  const { state, failed, reload, savePortrait, removePortrait } = useStudio();
  const { user } = useAuth();
  const portrait = state?.portrait ?? null;
  // In the guided first steps, the photo they just added is used here too: their face is found in it on the device
  // (free) and saved as the AI Stylist photo, once, so step 1 is already done when they arrive.
  const [usingStudioPhoto, setUsingStudioPhoto] = useState(false);
  const triedStudioPhoto = useRef(false);
  useEffect(() => {
    if (!state || state.portrait || !user?.photoVersion || user.onboarded !== false || triedStudioPhoto.current) return;
    triedStudioPhoto.current = true;
    const t = setTimeout(async () => {
      setUsingStudioPhoto(true);
      try {
        const photo = await fetch(`/api/me/photo?v=${user.photoVersion}`).then((r) => (r.ok ? r.blob() : null));
        if (photo) await savePortrait(photo, true);
      } catch {
        // No face found in it: step 1 stays, to take or upload a close-up.
      } finally {
        setUsingStudioPhoto(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [state, user?.photoVersion, user?.onboarded, savePortrait]);
  const picture = portraitUrl(portrait);
  const statusOf = (id: StudioModuleId): Status => {
    if (state?.generating?.includes(id)) return "making";
    const r = state?.reports[id];
    if (!r) return "none";
    return portrait && r.portraitVersion && r.portraitVersion !== portrait.version ? "earlier" : "done";
  };
  const decoded = STUDIO_MODULES.filter((m) => statusOf(m.id) === "done").length;
  const photoReady = Boolean(portrait) && portraitReadiness(portrait?.checks ?? null).ready;
  // Where they are: 1 the photo, 2 their colors, 3 the rest, then done.
  const making = ORDER.find((id) => statusOf(id) === "making") ?? null;
  const next = ORDER.find((id) => statusOf(id) === "none" || statusOf(id) === "earlier") ?? null;
  const step = !photoReady ? 1 : statusOf("color") !== "done" ? 2 : next ? 3 : 4;

  return (
    <main className="flex-1 pb-20">
      {/* After the guided first steps (photo, then colors), not during them. */}
      {state && step >= 3 && <Tips id="stylist" tips={STYLIST_TIPS} delay={1200} account />}
      <PageShell className="pt-5 sm:pt-8">
        <BackToMyStyle className="mb-4" />
        <h1 className="font-display text-[40px] font-normal leading-[0.95] tracking-[-1.2px] text-[#121821] sm:text-[60px]">
          Your Style, <span className="italic text-[#b06f4f]">Decoded.</span>
        </h1>

        {(state === null || usingStudioPhoto) && !failed && <p className="mt-6 text-[13px] text-[#5d6874]">{usingStudioPhoto ? "Getting your photo ready…" : "Loading…"}</p>}
        {failed && (
          <p className="mt-6 text-[13px] text-[#5d6874]">
            This page didn&apos;t load.{" "}
            <button onClick={reload} className="font-semibold text-[#121821] underline underline-offset-4">
              Try again
            </button>
          </p>
        )}

        {state && !usingStudioPhoto && (
          <>
            {/* The three steps, the current one lit. */}
            <ol className="mt-5 flex items-center gap-2 text-[12px] font-semibold" aria-label="Steps">
              {(["Your photo", "Your colors", "The rest"] as const).map((label, i) => {
                const n = i + 1;
                const done = step > n;
                const now = step === n;
                return (
                  <li key={label} className="flex items-center gap-2" aria-current={now ? "step" : undefined}>
                    {i > 0 && <span className="h-px w-4 bg-[#c9d0d6] sm:w-8" aria-hidden />}
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                        done ? "bg-[#2f6b45] text-white" : now ? "bg-[#b06f4f] text-white" : "bg-[#e3e7eb] text-[#5d6874]"
                      }`}
                    >
                      {done ? <CheckIcon className="h-3 w-3" /> : n}
                    </span>
                    <span className={now ? "text-[#121821]" : "text-[#5d6874]"}>{label}</span>
                  </li>
                );
              })}
            </ol>

            {/* Step 1: the photo comes first, and alone. */}
            {!photoReady ? (
              <section className={`${surface} mt-5 grid gap-6 p-6 sm:grid-cols-[180px_minmax(0,1fr)] sm:p-8`} data-tip="stylist-photo">
                <div className="mx-auto aspect-[4/5] w-full max-w-[180px] overflow-hidden rounded-b-[20px] rounded-t-full bg-[#e9edf1]">
                  {picture ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={picture} alt="Your photo" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[13px] text-[#4f5b66]">
                      <CameraIcon className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[2px] text-[#b06f4f]">Step 1</p>
                  <h2 className="mt-1 font-display text-[30px] leading-tight text-[#121821]">{portrait ? "Let's fix your photo" : "Add a photo of your face"}</h2>
                  <div className="mb-4" />
                  <PortraitControls portrait={portrait} savePortrait={savePortrait} removePortrait={removePortrait} />
                </div>
              </section>
            ) : (
              <>
                {/* The photo, small, once it's good; and the one thing to do next. */}
                <section className={`${surface} mt-5 flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6`}>
                  <div className="flex items-center gap-4 sm:w-[260px] sm:shrink-0" data-tip="stylist-photo">
                    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-b-[12px] rounded-t-full bg-[#e9edf1]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {picture && <img src={picture} alt="Your photo" className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-[13px] font-semibold text-[#2f6b45]">
                        <CheckIcon className="h-3.5 w-3.5" /> Photo ready
                      </p>
                      <details className="mt-1 text-[12.5px]">
                        <summary className="cursor-pointer list-none font-semibold text-[#5d6874] underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                          Change photo
                        </summary>
                        <div className="mt-3">
                          <PortraitControls portrait={portrait} savePortrait={savePortrait} removePortrait={removePortrait} />
                        </div>
                      </details>
                    </div>
                  </div>

                  <div data-tip="stylist-next" className="min-w-0 flex-1 border-t border-black/[0.06] pt-5 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                    {making ? (
                      <Link href={`/stylist/${making}`} className="group flex items-center gap-4" role="status">
                        <span className="h-9 w-9 shrink-0 animate-spin rounded-full border-[3px] border-[#e3e7eb] border-t-[#b06f4f]" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block font-display text-[24px] leading-tight text-[#121821]">Reading your {studioModule(making).label.toLowerCase()}…</span>
                          <span className="block text-[13px] text-[#5d6874]">Usually under a minute. Tap to watch.</span>
                        </span>
                      </Link>
                    ) : next ? (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[2px] text-[#b06f4f]">{step === 2 ? "Step 2" : "Next"}</p>
                        <h2 className="mt-1 font-display text-[28px] leading-tight text-[#121821]">
                          {next === "color" ? "Find your colors" : studioModule(next).title}
                        </h2>
                        <Link
                          href={`/stylist/${next}?start=1`}
                          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#121821] px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-[#252d38]"
                        >
                          {statusOf(next) === "earlier" ? "Update for my new photo" : "Start"} <ArrowRightIcon className="h-4 w-4" />
                        </Link>
                        <p className="mt-2 text-[11.5px] text-[#5d6874]">
                          {next === "color" && state.freeColor ? (
                            <>
                              <span className="font-semibold text-[#2f6b45]">Free</span> · your first one · under a minute
                            </>
                          ) : (
                            "1 photo credit · under a minute"
                          )}
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="flex items-center gap-1.5 font-display text-[26px] leading-tight text-[#121821]">All 4 done</p>
                        <p className="mt-1 text-[14px] text-[#4f5b66]">Your profile is below. Try your best colors on in Studio.</p>
                      </div>
                    )}
                  </div>
                </section>

                {/* Everything so far in one place, once there's at least one report. */}
                {state.profile && state.profile.sources.length > 0 && <StyleProfileBoard profile={state.profile} portrait={portrait} />}

                {/* All four analyses, to open any of them. */}
                <section className="mt-10" aria-label="Analyses">
                  <div className="mb-4 flex items-baseline justify-between">
                    <h2 className="font-display text-[26px] text-[#121821]">Your analyses</h2>
                    <span className="text-[12px] font-medium text-[#5d6874]">{decoded} of 4</span>
                  </div>
                  <ul className="grid gap-5 sm:grid-cols-2">
                    {ORDER.map((id, i) => {
                      const m = studioModule(id);
                      const status = statusOf(m.id);
                      const report = state.reports[m.id];
                      const { chip, action } = STATUS[status];
                      return (
                        <li key={m.id}>
                          <Link href={`/stylist/${m.id}`} className={`${surface} group flex h-full flex-col overflow-hidden transition-transform hover:-translate-y-0.5`}>
                            <div className="relative">
                              <ModuleVisual module={m} portrait={picture} className="aspect-[16/9] w-full" />
                              <span
                                className={`absolute left-4 top-4 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur ${
                                  status === "done"
                                    ? "bg-[#121821] text-white"
                                    : status === "making"
                                      ? "animate-pulse bg-white/90 text-[#121821]"
                                      : status === "earlier"
                                        ? "bg-amber-50/95 text-amber-800"
                                        : "bg-white/85 text-[#5d6874]"
                                }`}
                              >
                                {status === "done" && <CheckIcon className="h-3 w-3" />}
                                {chip}
                                {status === "done" && report && <span className="font-normal text-white/70">· {day(report.createdAt)}</span>}
                              </span>
                            </div>
                            <div className="flex flex-1 flex-col p-5">
                              <p className="text-[11px] font-medium uppercase tracking-[2.2px]" style={{ color: m.accent }}>
                                {String(i + 1).padStart(2, "0")} · {m.label}
                              </p>
                              <h3 className="mt-1.5 font-display text-[24px] leading-tight text-[#121821]">{m.title}</h3>
                              {status === "done" && report?.picks?.length ? (
                                <div className="mt-3 flex flex-col gap-2">
                                  {report.picks.map((p) =>
                                    p.swatches?.length ? (
                                      <PickSwatches key={p.label} pick={p} size="sm" />
                                    ) : p.value ? (
                                      <p key={p.label} className="text-[13.5px] font-medium text-[#121821]">
                                        {p.value}
                                      </p>
                                    ) : null
                                  )}
                                </div>
                              ) : (
                                <p className="mt-1 text-[13.5px] leading-relaxed text-[#4f5b66]">{SHORT[m.id]}</p>
                              )}
                              <span className="mt-auto inline-flex items-center gap-1.5 self-start pt-4 text-[13px] font-semibold text-[#121821]">
                                {action}
                                {status !== "making" && <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
                              </span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </>
            )}
          </>
        )}

        {/* Trying clothes on: Studio, one tap away. */}
        {photoReady && (
        <Link href="/studio" className={`${surface} group mt-5 flex items-center gap-5 p-6 transition-transform hover:-translate-y-0.5`}>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#121821] text-white">
            <MirrorIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-[26px] leading-tight text-[#121821]">Try on in Studio</span>
          </span>
          <ArrowRightIcon className="h-5 w-5 shrink-0 text-[#121821] transition-transform group-hover:translate-x-0.5" />
        </Link>
        )}
      </PageShell>
    </main>
  );
}
