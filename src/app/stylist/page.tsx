"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRightIcon, CameraIcon, CheckIcon, MirrorIcon } from "@/components/Icons";
import { PageShell, surface } from "@/components/ui";
import { BackToMyStyle } from "@/components/BackToMyStyle";
import { ModuleVisual } from "@/components/studio/ModuleVisual";
import { YourChoices } from "@/components/studio/StyleChoiceButtons";
import { PortraitControls } from "@/components/studio/PortraitPanel";
import { StyleProfileBoard } from "@/components/studio/StyleProfile";
import { portraitUrl, useStudio } from "@/components/studio/useStudio";
import { STUDIO_MODULES, portraitReadiness, studioModule, type StudioModuleId } from "@/lib/studioModules";
import { Tips, type Tip } from "@/components/Tips";

/** New accounts' first walkthrough of the AI Stylist (once per account). */
const STYLIST_TIPS: Tip[] = [
  { target: '[data-tip="stylist-photo"]', text: "Your photo." },
  { target: 'section[aria-label="Analyses"] ul', text: "Pick any one to start." },
];

/** The order the analyses are shown in, and their names in a few words. */
const ORDER: StudioModuleId[] = ["color", "style", "makeup", "hair"];
const LABEL: Record<StudioModuleId, string> = { color: "Seasonal color", style: "Style", makeup: "Makeup", hair: "Hair" };

type Status = "none" | "making" | "done" | "earlier";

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

  return (
    <main className="flex-1 pb-20">
      {/* After the guided first steps (the first analysis made), not during them. */}
      {state && photoReady && decoded >= 1 && <Tips id="stylist" tips={STYLIST_TIPS} delay={1200} account />}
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
            {!photoReady ? (
              // First the photo, alone.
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
                  <h2 className="mb-4 font-display text-[30px] leading-tight text-[#121821]">{portrait ? "Let's fix your photo" : "Add a photo of your face"}</h2>
                  <PortraitControls portrait={portrait} savePortrait={savePortrait} removePortrait={removePortrait} />
                </div>
              </section>
            ) : (
              <>
                {/* The photo, small; then the four analyses as small tiles: tap one to start it. */}
                <div className="mt-5 flex items-center gap-3" data-tip="stylist-photo">
                  <div className="h-14 w-11 shrink-0 overflow-hidden rounded-b-[10px] rounded-t-full bg-[#e9edf1]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {picture && <img src={picture} alt="Your photo" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1 text-[13px] font-semibold text-[#2f6b45]">
                      <CheckIcon className="h-3.5 w-3.5" /> Photo ready
                    </p>
                    {/* Cropped from a full-length photo: fine, but a close-up reads colors more truly. */}
                    {portrait?.checks?.zoomed && <p className="text-[11.5px] text-[#5d6874]">A close-up gives truer colors</p>}
                  </div>
                  <details className="ml-auto text-[12.5px]">
                    <summary className="cursor-pointer list-none font-semibold text-[#5d6874] underline underline-offset-4 [&::-webkit-details-marker]:hidden">
                      Change
                    </summary>
                    <div className="absolute left-4 right-4 z-10 mt-3 rounded-[18px] bg-white p-4 shadow-[0_18px_44px_rgba(18,30,45,0.14)] sm:left-auto sm:right-8 sm:w-[420px]">
                      <PortraitControls portrait={portrait} savePortrait={savePortrait} removePortrait={removePortrait} />
                    </div>
                  </details>
                </div>

                <section className="mt-6" aria-label="Analyses">
                  <h2 className="mb-3 font-display text-[26px] leading-tight text-[#121821]">Pick one to start</h2>
                  <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {ORDER.map((id) => {
                      const m = studioModule(id);
                      const status = statusOf(id);
                      // Only a new one starts right away; a saved one (even from an earlier photo) opens, with Refresh there.
                      const start = status === "none";
                      const note =
                        status === "making"
                          ? "Reading…"
                          : status === "done"
                            ? "Done"
                            : status === "earlier"
                              ? "Update"
                              : id === "color" && state.freeColor
                                ? "Free"
                                : id !== "color" && statusOf("color") === "none"
                                  ? "1 credit · best after colors"
                                  : "1 credit";
                      // The saved report's top picks: a name (season, style, look) and its colors.
                      const picks = state.reports[id]?.picks ?? [];
                      const summary = picks.find((p) => p.value) ?? null;
                      const swatches = (picks.find((p) => p.swatches?.length)?.swatches ?? []).slice(0, 5);
                      return (
                        <li key={id}>
                          <Link
                            href={`/stylist/${id}${start ? "?start=1" : ""}`}
                            className={`${surface} group flex h-full flex-col overflow-hidden transition-transform hover:-translate-y-0.5`}
                          >
                            {/* A picture of what it is, on their own photo. */}
                            <ModuleVisual module={m} portrait={picture} className="aspect-[16/10] w-full" />
                            <span className="min-w-0 px-4 pb-3 pt-2.5">
                              <span className="block font-display text-[21px] leading-tight text-[#121821]">{LABEL[id]}</span>
                              {/* Done (or from an earlier photo): their result in short, from the saved report. */}
                              {summary && (status === "done" || status === "earlier") ? (
                                <>
                                  {summary.value && (
                                    // Short on the card ("Soft Summer"); the "also close to…" part is in the report.
                                    <span className="mt-0.5 block truncate text-[13px] font-semibold text-[#121821]">{summary.value.replace(/\s*\(.*\)\s*$/, "")}</span>
                                  )}
                                  {swatches.length > 0 && (
                                    <span className="mt-1.5 flex gap-1" aria-label={swatches.map((w) => w.name).join(", ")}>
                                      {swatches.map((w) => (
                                        <span key={w.hex + w.name} className="h-4 w-4 rounded-full shadow-[inset_0_0_0_1px_rgba(18,24,33,0.1)]" style={{ background: w.hex }} />
                                      ))}
                                    </span>
                                  )}
                                  <span className={`mt-1 inline-flex items-center gap-1 text-[11.5px] font-semibold ${status === "done" ? "text-[#2f6b45]" : "text-amber-800"}`}>
                                    {status === "done" ? (
                                      <>
                                        <CheckIcon className="h-3 w-3" /> Done
                                      </>
                                    ) : (
                                      "From your earlier photo · Update"
                                    )}
                                  </span>
                                </>
                              ) : (
                                <span
                                  className={`mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold ${
                                    status === "done" ? "text-[#2f6b45]" : status === "making" ? "animate-pulse text-[#b06f4f]" : note === "Free" ? "text-[#2f6b45]" : "text-[#5d6874]"
                                  }`}
                                >
                                  {status === "done" && <CheckIcon className="h-3 w-3" />}
                                  {note}
                                </span>
                              )}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>

                {/* Their own say: what they love and don't want (always wins over the AI). */}
                <YourChoices />

                {/* Everything so far in one place, once there's at least one report. */}
                {state.profile && state.profile.sources.length > 0 && <StyleProfileBoard profile={state.profile} portrait={portrait} />}
              </>
            )}
          </>
        )}

        {/* Trying clothes on: Studio, one tap away. */}
        {photoReady && user?.onboarded !== false && (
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
