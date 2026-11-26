"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "@/components/Icons";
import { ModuleVisual } from "@/components/studio/ModuleVisual";
import { SEASON_INFO, SEASONS } from "@/lib/studioColor";
import type { StudioModule, StudioModuleId } from "@/lib/studioModules";

/** What happens while a report is made, in a few words, ticked off one by one. */
const STEPS: Record<StudioModuleId, string[]> = {
  color: ["Checking the light", "Reading your skin, hair and eyes", "Trying colors on you", "Picking your palette"],
  style: ["Looking at your photo", "Reading your closet", "Finding your style", "Putting a look together"],
  makeup: ["Looking at your features", "Matching your coloring", "Picking your shades", "Writing your guide"],
  hair: ["Looking at your face shape", "Matching your coloring", "Picking cuts and colors", "Writing your guide"],
};

/** Colors to try on while waiting: the four seasons for color analysis; for the others, their own tones in turn. */
function tonesAt(mod: StudioModule, tick: number): { tones: string[]; label: string | null } {
  if (mod.id === "color") {
    const season = SEASONS[tick % SEASONS.length];
    return { tones: SEASON_INFO[season].palette.slice(0, 5).map((s) => s.hex), label: `Trying ${SEASON_INFO[season].name}…` };
  }
  const t = mod.tones;
  const shift = tick % t.length;
  return { tones: [...t.slice(shift), ...t.slice(0, shift)], label: null };
}

/**
 * The waiting screen while an AI Stylist report is made (usually under a minute): the person's photo with colors
 * being tried on it in turn and a soft light passing over, the steps ticking off, and a bar filling slowly.
 * Nothing flashes.
 */
export function StylistLoading({ mod, picture, made }: { mod: StudioModule; picture: string | null; made: boolean }) {
  const [tick, setTick] = useState(0);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const colors = setInterval(() => setTick((t) => t + 1), 1800);
    const steps = setInterval(() => setStep((s) => Math.min(s + 1, STEPS[mod.id].length - 1)), 9000);
    return () => {
      clearInterval(colors);
      clearInterval(steps);
    };
  }, [mod.id]);
  const { tones, label } = tonesAt(mod, tick);
  const steps = STEPS[mod.id];

  return (
    <section className="overflow-hidden rounded-[28px] shadow-[0_24px_60px_rgba(18,30,45,0.1)]" style={{ background: mod.tint }} role="status" aria-live="polite">
      <div className="relative">
        <ModuleVisual module={{ ...mod, tones }} portrait={picture} className="aspect-[16/7] w-full" />
        {/* A soft light passing over, like a scan. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="stylist-scan absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
        </div>
        {label && (
          <span className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-[12px] font-semibold text-[#121821] shadow-sm">
            {label}
          </span>
        )}
      </div>
      <div className="px-6 pb-7 pt-6 sm:px-10">
        <p className="text-center text-[11px] font-medium uppercase tracking-[2.6px]" style={{ color: mod.accent }}>
          {mod.title}
        </p>
        <ol className="mx-auto mt-4 w-fit space-y-2">
          {steps.map((s, i) => {
            const done = made || i < step;
            const now = !made && i === step;
            return (
              <li key={s} className={`flex items-center gap-2.5 text-[14px] ${done ? "text-[#2f6b45]" : now ? "font-semibold text-[#121821]" : "text-[#9aa4ad]"}`}>
                <span className="flex h-5 w-5 items-center justify-center">
                  {done ? (
                    <CheckIcon className="h-4 w-4" />
                  ) : now ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#e3e7eb] border-t-[#b06f4f]" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  )}
                </span>
                {s}
              </li>
            );
          })}
        </ol>
        <div className="mx-auto mt-5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-black/[0.06]">
          <div className="stylist-progress h-full rounded-full" style={{ background: mod.accent }} />
        </div>
        <p className="mt-2 text-center text-[12px] text-[#5d6874]">Usually under a minute</p>
      </div>
    </section>
  );
}
