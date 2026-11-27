"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { CheckIcon } from "@/components/Icons";
import { useAuth } from "@/components/AuthProvider";
import { BackToMyStyle } from "@/components/BackToMyStyle";
import { ShareIcon } from "@/components/ShareLooks";
import { CreditsLine, refreshCredits } from "@/components/Credits";
import { ErrorNote, PageShell, btnPrimary, btnSecondary, btnText } from "@/components/ui";
import { ColorReport } from "@/components/studio/ColorReport";
import { HairReport } from "@/components/studio/HairReport";
import { MakeupReport } from "@/components/studio/MakeupReport";
import { Feedback } from "@/components/Feedback";
import { ConfirmButton } from "@/components/ConfirmButton";
import { ModuleVisual } from "@/components/studio/ModuleVisual";
import { StylistLoading } from "@/components/studio/StylistLoading";
import { PortraitControls } from "@/components/studio/PortraitPanel";
import { StyleReport } from "@/components/studio/StyleReport";
import type { StyledPiece } from "@/lib/closetLook";
import { drawReportCard } from "@/components/studio/reportCard";
import type { ColorMeasure } from "@/lib/colorMeasureTypes";
import { onboardingPath, setOnboardingPath } from "@/lib/onboardingPath";
import { portraitUrl, useStudio } from "@/components/studio/useStudio";
import { isStudioModule, portraitReadiness, studioModule, type ReportSummary, type StudioModule, type StudioReportData } from "@/lib/studioModules";

type Report = { id: string; data: StudioReportData; practice: boolean; createdAt: string; portraitVersion: string | null };
type Loaded = { report: Report | null; history: ReportSummary[]; generating: boolean };

/**
 * The portrait's colors measured on this device (free; nothing is sent anywhere for it), so the analysis isn't fooled
 * by the light. Without them (no face found, an old browser) the analysis reads the photo alone.
 */
async function measurePortrait(url: string | null): Promise<ColorMeasure | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const { measureColors } = await import("@/lib/colorMeasure");
    return await measureColors(await res.blob());
  } catch {
    return null;
  }
}

const longDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

function Swatch({ name, hex }: { name: string; hex: string }) {
  return (
    <li className="flex flex-col gap-2">
      <span className="aspect-square w-full rounded-full shadow-[inset_0_0_0_1px_rgba(18,24,33,0.1)]" style={{ background: /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#ccc" }} />
      <span className="text-[12.5px] font-medium leading-tight text-[#121821]">{name}</span>
      <span className="-mt-1.5 text-[11px] uppercase tracking-[1px] text-[#5d6874]">{hex}</span>
    </li>
  );
}

/** A finished report, laid out like a magazine page in the module's own colors. */
function ReportView({ module, report, portrait }: { module: StudioModule; report: Report; portrait: string | null }) {
  const d = report.data;
  return (
    <article className="overflow-hidden rounded-[28px] shadow-[0_24px_60px_rgba(18,30,45,0.1)]" style={{ background: module.tint }}>
      <div className="grid gap-10 p-7 sm:p-12 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[2.6px]" style={{ color: module.accent }}>
            AI Stylist · {module.label} · {longDay(report.createdAt)}
          </p>
          <h2 className="mt-6 font-display text-[46px] font-normal leading-[1] tracking-[-1px] text-[#121821] sm:text-[64px]">{d.headline}</h2>
          {d.keywords.length > 0 && (
            <ul className="mt-6 flex flex-wrap gap-x-4 gap-y-2">
              {d.keywords.map((k) => (
                <li key={k} className="text-[11.5px] font-medium uppercase tracking-[2px] text-[#4f5b66]">
                  {k}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-7 max-w-xl text-[16px] leading-relaxed text-[#2b3540]">{d.summary}</p>
        </div>
        <div className="mx-auto aspect-[4/5] w-full max-w-[360px] overflow-hidden rounded-t-full bg-white/60">
          {portrait && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={portrait} alt="Your portrait" className="h-full w-full object-cover" />
          )}
        </div>
      </div>

      {d.palette.length > 0 && (
        <section className="bg-white/70 px-7 py-9 sm:px-12">
          <p className="mb-5 text-[11px] font-medium uppercase tracking-[2.6px] text-[#5d6874]">Palette</p>
          <ul className="grid grid-cols-3 gap-5 sm:grid-cols-5 lg:grid-cols-8">
            {d.palette.map((s) => (
              <Swatch key={`${s.name}${s.hex}`} {...s} />
            ))}
          </ul>
        </section>
      )}

      {d.sections.length > 0 && (
        <section className="grid gap-x-12 gap-y-8 bg-white px-7 py-10 sm:px-12 md:grid-cols-2">
          {d.sections.map((s) => (
            <div key={s.title}>
              <h3 className="font-display text-[26px] leading-tight text-[#121821]">{s.title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-[#4f5b66]">{s.body}</p>
            </div>
          ))}
        </section>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3 bg-white px-7 pb-8 pt-2 text-[11.5px] text-[#5d6874] sm:px-12">
        <span>
          Confidence: <span className="font-semibold text-[#121821]">{d.confidence}</span>
          {d.limits ? ` · ${d.limits}` : ""}
        </span>
        <span>A styling suggestion from one photo, not a definitive assessment.</span>
      </footer>
    </article>
  );
}

/**
 * One Studio analysis: what it covers and an Analyze button until it's made, then the report, which opens again
 * for free. Regenerate makes a new one and keeps the old one in Earlier reports.
 */
export default function StudioModulePage() {
  const params = useParams<{ module: string }>();
  const id = params.module;
  const valid = isStudioModule(id);
  const mod = valid ? studioModule(id) : null;
  const { state, savePortrait } = useStudio();
  const { user, refreshUser } = useAuth();
  // Just made their first analysis on the guided way in: their clothes come next (like Explore My Wardrobe).
  const [clothesNext, setClothesNext] = useState(false);
  // The photo can be changed right here (opened from the report, or when the AI couldn't read it).
  const [changingPhoto, setChangingPhoto] = useState(false);
  const [photoProblem, setPhotoProblem] = useState(false);
  // Today's free color analyses ran out: offer to use a credit instead (theirs stays saved for another day).
  const [freeLimit, setFreeLimit] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  // One id per press of Analyze, so a repeated request is answered once, never made twice.
  const requestId = useRef<string | null>(null);
  // Opened from Start on the AI Stylist page (?start=1): the analysis begins by itself, once.
  const searchParams = useSearchParams();
  const router = useRouter();
  const autoStarted = useRef(false);

  async function load(reportId?: string) {
    const res = await fetch(`/api/studio/reports/${id}${reportId ? `?id=${reportId}` : ""}`).catch(() => null);
    if (res?.ok) setLoaded((await res.json()) as Loaded);
    else setError("This report didn't load. Please refresh the page.");
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once per mod
    if (valid) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mod
  }, [id, valid]);

  useEffect(() => {
    if (searchParams.get("start") !== "1" || autoStarted.current || !loaded || !state) return;
    autoStarted.current = true;
    router.replace(`/stylist/${id}`, { scroll: false });
    const current = state.portrait;
    const ready = Boolean(current) && portraitReadiness(current?.checks ?? null).ready;
    const made = loaded.report && (!loaded.report.portraitVersion || loaded.report.portraitVersion === current?.version);
    if (ready && !made && !loaded.generating) setTimeout(() => void analyze(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the report and photo have loaded
  }, [loaded, state]);

  // Being made elsewhere (a new photo, or before the page was left): check back until it's ready.
  const waiting = Boolean(loaded?.generating) && !busy;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => load(), 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load is the page's own fetch
  }, [waiting]);

  if (!mod) {
    return (
      <main className="flex-1 pb-20">
        <PageShell className="pt-12">
          <p className="text-[14px] text-[#4f5b66]">
            This analysis doesn&apos;t exist.{" "}
            <Link href="/stylist" className="font-semibold text-[#121821] underline underline-offset-4">
              Back to AI Stylist
            </Link>
          </p>
        </PageShell>
      </main>
    );
  }

  const portrait = state?.portrait ?? null;
  const picture = portraitUrl(portrait);
  const report = loaded?.report ?? null;
  const reportPicture = picture;
  // A report made from an earlier photo still opens; it says so and offers a new one.
  const fromEarlierPhoto = Boolean(report && portrait && report.portraitVersion && report.portraitVersion !== portrait.version);

  async function analyze(useCredit = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setPhotoProblem(false);
    setFreeLimit(false);
    setChangingPhoto(false);
    requestId.current ??= crypto.randomUUID();
    try {
      const measured = await measurePortrait(picture);
      const res = await fetch(`/api/studio/reports/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current, measured, ...(useCredit ? { useCredit: true } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as { report?: Report; error?: string; code?: string };
      setPhotoProblem(data.code === "unusable");
      setFreeLimit(data.code === "free_limit");
      // Already being made (e.g. started by a new photo): wait for that one instead.
      if (data.code === "busy") {
        requestId.current = null;
        await load();
        return;
      }
      if (!res.ok || !data.report) throw new Error(data.error ?? "This analysis couldn't be made. Please try again.");
      requestId.current = null;
      refreshCredits();
      // The first analysis ends the guided first steps: the app bar comes back, and their clothes are next.
      if (user?.onboarded === false || onboardingPath() === "style") {
        setOnboardingPath(null);
        setClothesNext(true);
        void refreshUser();
      }
      await load();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "This analysis couldn't be made. Please try again.");
      // A failed request can be retried with the same id; a fresh press after an error gets a new one.
      requestId.current = null;
    } finally {
      setBusy(false);
    }
  }

  async function card(): Promise<File | null> {
    if (!report) return null;
    setCardBusy(true);
    try {
      const blob = await drawReportCard(mod!, report.data, reportPicture, longDay(report.createdAt));
      return new File([blob], `virm-${mod!.id}-report.png`, { type: "image/png" });
    } catch {
      setError("Couldn't make the picture. Please try again.");
      return null;
    } finally {
      setCardBusy(false);
    }
  }

  async function download() {
    const file = await card();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function share() {
    const file = await card();
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: mod!.title }).catch(() => {});
    } else {
      const url = URL.createObjectURL(file);
      window.open(url, "_blank");
    }
  }

  /** Saves the closet look with a piece swapped or taken out (shown straight away). */
  async function changeLook(pieces: StyledPiece[]) {
    if (!report || !loaded) return;
    const extra = { ...(report.data.extra ?? {}), look: { ...(report.data.extra?.look as object), pieces } };
    setLoaded({ ...loaded, report: { ...report, data: { ...report.data, extra } } });
    const res = await fetch(`/api/studio/reports/${id}?id=${report.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pieces }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("Couldn't save that change. Please try again.");
      await load(report.id);
    }
  }

  async function deleteThis() {
    if (!report) return;
    const res = await fetch(`/api/studio/reports/${id}?id=${report.id}`, { method: "DELETE" });
    if (res.ok) await load();
    else setError("Couldn't delete it right now. Please try again.");
  }

  // A photo that isn't ready (too small, dark, no clear face) is never sent: change it first.
  const photoReady = Boolean(portrait) && portraitReadiness(portrait?.checks ?? null).ready;
  const canAnalyze = photoReady && !busy && !loaded?.generating;
  // Their first real Color Analysis is free (the server decides; this only changes what the button says).
  const freeHere = id === "color" && Boolean(state?.freeColor);

  return (
    <main className="flex-1 pb-20">
      {/* After their first analysis on the guided way in: on to their clothes, the way Explore My Wardrobe does it. */}
      {clothesNext && (
        <div className="fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-[20px] bg-[#121821] p-3 pl-4 text-white shadow-[0_18px_44px_rgba(18,30,45,0.3)] md:bottom-6">
          <p className="min-w-0 flex-1 text-[13.5px] leading-snug">
            <span className="font-semibold">Done ✓</span> Next: your clothes
          </p>
          <button onClick={() => setClothesNext(false)} className="shrink-0 px-1 text-[12.5px] font-semibold text-white/70">
            Later
          </button>
          <button
            onClick={() => {
              setClothesNext(false);
              // Their Studio photo's clothes, found and reviewed like on Explore My Wardrobe; without one, Studio asks for it.
              router.push(user?.photoVersion ? "/studio?closet=1&add=photo" : "/studio");
            }}
            className="shrink-0 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-[#121821]"
          >
            Add my clothes
          </button>
        </div>
      )}
      <PageShell className="pt-6 sm:pt-8">
        <BackToMyStyle className="mb-6" />

        {error && (
          <div className="mb-6">
            <ErrorNote message={error} />
            {freeLimit && (
              <button onClick={() => void analyze(true)} disabled={!canAnalyze} className={`${btnSecondary} mt-3`}>
                Use 1 photo credit
              </button>
            )}
            {photoProblem && (
              // The AI couldn't read this photo: change it right here, then press Analyze again.
              <div className="mt-4 rounded-[18px] bg-white p-5 shadow-[0_8px_22px_rgba(18,30,45,0.06)]">
                <p className="mb-3 text-[14px] font-semibold text-[#121821]">Try a different photo</p>
                <PortraitControls portrait={portrait} savePortrait={savePortrait} />
              </div>
            )}
          </div>
        )}

        {!loaded && !error && <p className="text-[13px] text-[#5d6874]">Loading…</p>}

        {/* Being made: a clear waiting state. */}
        {loaded && (busy || loaded.generating) && (
          <StylistLoading mod={mod} picture={picture} made={false} />
        )}

        {/* Not made yet: what it covers, and Analyze. */}
        {loaded && !report && !busy && !loaded.generating && (
          <section className="grid overflow-hidden rounded-[28px] bg-white shadow-[0_24px_60px_rgba(18,30,45,0.1)] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <ModuleVisual module={mod} portrait={picture} className="aspect-[4/3] w-full md:aspect-auto md:min-h-[460px]" />
            <div className="flex flex-col p-7 sm:p-10">
              <p className="text-[11px] font-medium uppercase tracking-[2.6px]" style={{ color: mod.accent }}>
                AI Stylist · {mod.label}
              </p>
              <h1 className="mt-3 font-display text-[42px] leading-[1] tracking-[-1px] text-[#121821] sm:text-[52px]">{mod.title}</h1>
              <p className="mt-4 text-[15px] leading-relaxed text-[#4f5b66]">{mod.description}</p>
              <ul className="mt-6 space-y-2.5">
                {mod.covers.map((c) => (
                  <li key={c} className="flex gap-2.5 text-[14px] text-[#2b3540]">
                    <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
                    {c}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-8">
                {/* The photo it will use, and a way to change it before analyzing. */}
                <div className="mb-6 flex gap-4">
                  <div className="h-24 w-[76px] shrink-0 overflow-hidden rounded-[12px] bg-[#e9edf1]">
                    {picture && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={picture} alt="The photo this analysis will use" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <PortraitControls portrait={portrait} savePortrait={savePortrait} />
                  </div>
                </div>
                {photoReady && (
                  <>
                    <button onClick={() => void analyze()} disabled={!canAnalyze} className={btnPrimary}>
                      Analyze
                    </button>
                    {freeHere ? (
                      <p className="mt-3 text-[12px] leading-relaxed text-[#5d6874]">
                        <span className="font-semibold text-[#2f6b45]">Free</span>: your first Color Analysis is on us. Your portrait goes to our AI provider for
                        this analysis; the report is saved to open again for free.
                      </p>
                    ) : (
                      <>
                        <div className="mt-3 max-w-sm">
                          <CreditsLine kind="photo" report={id} />
                        </div>
                        <p className="mt-2 text-[12px] leading-relaxed text-[#5d6874]">
                          Uses one photo credit, only if your report is made. Your portrait goes to our AI provider for this analysis; the report is saved to
                          open again for free.
                        </p>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>
        )}

        {/* The report. */}
        {loaded && report && !busy && !loaded.generating && (
          <>
            {report.practice && (
              <p className="mb-4 rounded-[14px] bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">Practice report: no AI was used and nothing was counted.</p>
            )}
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <h1 className="mr-auto font-display text-[30px] leading-none text-[#121821] sm:text-[36px]">{mod.title}</h1>
              <button onClick={() => setChangingPhoto((v) => !v)} className={btnSecondary}>
                {changingPhoto ? "Close" : "Change photo"}
              </button>
              <button
                onClick={download}
                disabled={cardBusy}
                aria-label="Download this report as a picture"
                title="Download"
                className="btn-tactile flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#121821] shadow-sm hover:bg-white disabled:opacity-50"
              >
                {/* The share icon's arrow turned down, so the two read as a pair. */}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                  <path d="M12 3.5V15" />
                  <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
                  <path d="M5 16v3.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V16" />
                </svg>
              </button>
              {/* The same round share button as Studio's. */}
              <button
                onClick={share}
                disabled={cardBusy}
                aria-label="Share this report"
                title="Share"
                className="btn-tactile flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#121821] shadow-sm hover:bg-white disabled:opacity-50"
              >
                <ShareIcon className="h-5 w-5" />
              </button>
            </div>
            {/* A new photo since this report: Refresh makes one for it (only when pressed). */}
            {fromEarlierPhoto && photoReady && (
              <div className="mb-5 flex items-center gap-4 rounded-[18px] bg-white p-4 text-[#121821] shadow-[0_8px_22px_rgba(18,30,45,0.12)]">
                {picture && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={picture} alt="Your current photo" className="h-16 w-[52px] shrink-0 rounded-[10px] object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-display text-[22px] leading-tight">From your earlier photo</p>
                  <p className="text-[12px] text-[#5d6874]">Refresh for your current photo · {freeHere ? "free (your first real one)" : "1 photo credit"}</p>
                </div>
                <button
                  onClick={() => void analyze()}
                  disabled={!canAnalyze}
                  className="btn-tactile shrink-0 rounded-full bg-[#121821] px-5 py-2.5 text-[14px] font-semibold text-white disabled:opacity-50"
                >
                  Refresh
                </button>
              </div>
            )}
            {changingPhoto && (
              <div className="mb-5 rounded-[18px] bg-white p-5 shadow-[0_8px_22px_rgba(18,30,45,0.06)]">
                <PortraitControls portrait={portrait} savePortrait={savePortrait} />
              </div>
            )}
            <div className={fromEarlierPhoto ? "opacity-45 saturate-50" : undefined}>
            {mod.id === "color" && report.data.extra ? (
              <ColorReport module={mod} data={report.data} portrait={reportPicture} createdAt={report.createdAt} />
            ) : mod.id === "hair" && report.data.extra ? (
              <HairReport module={mod} data={report.data} portrait={reportPicture} createdAt={report.createdAt} />
            ) : mod.id === "makeup" && report.data.extra ? (
              <MakeupReport module={mod} data={report.data} portrait={reportPicture} createdAt={report.createdAt} />
            ) : mod.id === "style" && report.data.extra ? (
              <StyleReport module={mod} data={report.data} portrait={reportPicture} createdAt={report.createdAt} onLookChange={changeLook} />
            ) : (
              <ReportView module={mod} report={report} portrait={reportPicture} />
            )}
            </div>
            <Feedback kind="stylist" targetId={report.id} className="mt-5 justify-center rounded-[16px] bg-white px-4 py-3" />
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
              {loaded.history.length > 1 && (
                <label className="flex items-center gap-2 text-[13px] text-[#4f5b66]">
                  Earlier reports
                  <select value={report.id} onChange={(e) => load(e.target.value)} className="rounded-full bg-white px-3 py-1.5 text-[13px] text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.14)]">
                    {loaded.history.map((h) => (
                      <option key={h.id} value={h.id}>
                        {longDay(h.createdAt)}
                        {h.practice ? " (practice)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {photoReady && (
                // A new report is paid AI work, so it asks first (this one stays in Earlier reports).
                <ConfirmButton label="Regenerate" question="Make a new report? This one stays saved." confirmLabel="Make it" onConfirm={() => analyze()} disabled={!canAnalyze} className={btnText} />
              )}
              <ConfirmButton label="Delete this report" question="Delete this report?" confirmLabel="Delete" onConfirm={deleteThis} className={`${btnText} text-[#5d6874]`} />
            </div>
          </>
        )}
      </PageShell>
    </main>
  );
}
