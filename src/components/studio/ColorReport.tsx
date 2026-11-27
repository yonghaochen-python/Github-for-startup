"use client";

import { useState } from "react";
import { Checklist, Cover, Panel, Thumb, VerdictRow, Why, shortDay, useRecolored } from "@/components/studio/board";
import { FAMILY_NAMES, SEASON_INFO, type Adornment, type ClosetColorPick, type ColorExtra, type ColorRating, type RatedSwatch } from "@/lib/studioColor";
import type { StudioModule, StudioReportData } from "@/lib/studioModules";
import { topPicks } from "@/lib/studioPicks";
import { ChoiceButtons } from "@/components/studio/StyleChoiceButtons";

/** Pieces from the person's closet, whole (not cropped), with why (inside a VerdictRow's list). */
function ClosetPieces({ list }: { list: ClosetColorPick[] }) {
  return (
    <>
      {list.map((p) => (
        <li key={p.id} className="min-w-0" title={p.note}>
          <div className="aspect-square overflow-hidden rounded-[12px] bg-[#f4f6f8] p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- the person's own closet piece */}
            <img src={p.imageUrl} alt={p.name} className="h-full w-full object-contain" />
          </div>
          <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#4f5b66]">{p.note}</p>
        </li>
      ))}
    </>
  );
}

const RATING_MARK: Record<ColorRating, { mark: string; className: string; label: string }> = {
  best: { mark: "✓", className: "bg-emerald-500 text-white", label: "Best" },
  good: { mark: "", className: "", label: "Good" },
  less: { mark: "✕", className: "bg-rose-500 text-white", label: "Less near your face" },
};

/** One color: a round swatch with ✓ (best) or ✕ (less near the face), its name under it. Tap for why. */
function Chip({ color, onPick, picked }: { color: RatedSwatch; onPick: () => void; picked: boolean }) {
  const r = RATING_MARK[color.rating];
  return (
    <li className="w-[62px]">
      <button onClick={onPick} aria-pressed={picked} title={`${color.name}: ${r.label}${color.note ? `. ${color.note}` : ""}`} className="flex w-full flex-col items-center">
        <span
          className={`relative h-11 w-11 rounded-full shadow-[inset_0_0_0_1px_rgba(18,24,33,0.1)] ${picked ? "ring-2 ring-[#121821] ring-offset-2" : ""}`}
          style={{ background: color.hex }}
        >
          {r.mark && (
            <span className={`absolute -right-1 -top-1 flex h-4.5 w-4.5 items-center justify-center rounded-full text-[9px] font-bold ${r.className}`} aria-hidden>
              {r.mark}
            </span>
          )}
        </span>
        <span className="mt-1 line-clamp-2 text-center text-[10.5px] leading-tight text-[#4f5b66]">{color.name}</span>
      </button>
    </li>
  );
}

/** A metal or gemstone, drawn as a small polished stone in its own color. */
function Stone({ item, onPick, picked }: { item: Adornment; onPick: () => void; picked: boolean }) {
  const r = RATING_MARK[item.rating];
  return (
    <li>
      <button
        onClick={onPick}
        aria-pressed={picked}
        title={`${item.name}: ${r.label}. ${item.why}`}
        className={`flex w-full flex-col items-center rounded-[14px] bg-[#f6f7f8] px-2 py-3 ${picked ? "ring-2 ring-[#121821]" : ""}`}
      >
        <span
          className={`h-10 w-10 shadow-[0_3px_8px_rgba(18,24,33,0.18)] ${item.kind === "metal" ? "rounded-full" : "rotate-45 rounded-[10px]"}`}
          style={{ background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.9), ${item.hex} 42%, ${item.hex} 68%, rgba(0,0,0,0.35))` }}
        />
        <span className="mt-2 text-[12.5px] font-semibold text-[#121821]">{item.name}</span>
        <span className={`text-[10.5px] font-semibold ${item.rating === "best" ? "text-emerald-600" : item.rating === "less" ? "text-rose-600" : "text-[#5d6874]"}`}>{r.label}</span>
      </button>
    </li>
  );
}

/** The full palette, metals and gems, and hair colors: every kind of color, rated for them; tap one for why. */
function FullPalette({ module, x }: { module: StudioModule; x: ColorExtra }) {
  const [picked, setPicked] = useState<{ key: string; text: string; target: string; label: string } | null>(null);
  const pick = (key: string, text: string, target: string, label: string) => setPicked((p) => (p?.key === key ? null : { key, text, target, label }));
  // Why it works for them, and their own say: ♥ Love it / ✕ Not for me (saved; it always wins).
  const why = picked && (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[12px] bg-[#f6f7f8] px-3 py-2">
      <p className="min-w-0 flex-1 text-[12.5px] text-[#2b3540]">{picked.text}</p>
      <ChoiceButtons target={picked.target} label={picked.label} />
    </div>
  );
  return (
    <>
      {x.families && x.families.length > 0 && (
        <Panel module={module} title="Your full palette" note="✓ best · ✕ less near your face · tap for why">
          <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {x.families.map((f) => (
              <div key={f.family}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[1.6px] text-[#5d6874]">{FAMILY_NAMES[f.family]}</p>
                <ul className="flex flex-wrap gap-x-2 gap-y-3">
                  {f.colors.map((c) => {
                    const key = `${f.family}-${c.name}`;
                    return (
                      <Chip key={key} color={c} picked={picked?.key === key} onPick={() => pick(key, `${c.name}: ${RATING_MARK[c.rating].label}. ${c.note}`, `color:${c.name}|${c.hex}`, c.name)} />
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          {picked && !picked.key.startsWith("j-") && !picked.key.startsWith("h-") && why}
        </Panel>
      )}
      {((x.adornments && x.adornments.length > 0) || (x.hairColors && x.hairColors.length > 0)) && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          {x.adornments && x.adornments.length > 0 && (
            <Panel module={module} title="Metals & gems">
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {x.adornments.map((j) => {
                  const key = `j-${j.name}`;
                  return <Stone key={key} item={j} picked={picked?.key === key} onPick={() => pick(key, `${j.name}: ${RATING_MARK[j.rating].label}. ${j.why}`, `gem:${j.name}`, j.name)} />;
                })}
              </ul>
              {picked?.key.startsWith("j-") && why}
            </Panel>
          )}
          {x.hairColors && x.hairColors.length > 0 && (
            <Panel module={module} title="Hair colors">
              <ul className="flex flex-wrap gap-x-2 gap-y-3">
                {x.hairColors.map((c) => {
                  const key = `h-${c.name}`;
                  return <Chip key={key} color={c} picked={picked?.key === key} onPick={() => pick(key, `${c.name}: ${RATING_MARK[c.rating].label}. ${c.note}`, `hair:${c.name}|${c.hex}`, c.name)} />;
                })}
              </ul>
              {picked?.key.startsWith("h-") && why}
            </Panel>
          )}
        </div>
      )}
    </>
  );
}

/** The Seasonal Color Analysis as a board: verdict, the four seasons at a glance, and ✓ / ○ / ✗ rows on your photo. */
export function ColorReport({ module, data, portrait, createdAt }: { module: StudioModule; data: StudioReportData; portrait: string | null; createdAt: string }) {
  const x = data.extra as ColorExtra;
  const best = [...x.groups.clothing, ...x.groups.accents].slice(0, 6);
  const okay = x.groups.neutrals.slice(0, 4);
  const avoid = x.groups.lessHarmonious.slice(0, 4);
  // The same photo with only the top recolored, made on the device.
  const { pictures, of } = useRecolored(portrait, [...best, ...okay, ...avoid].map((s) => s.hex), "top");
  const quadrant = ["spring", "summer", "autumn", "winter"] as const;

  return (
    <div className="flex flex-col gap-4">
      <Cover
        module={module}
        portrait={portrait}
        date={shortDay(createdAt)}
        banner={{ label: "Your color type", value: x.primary.subtype, line: x.secondary ? `Also close to ${x.secondary.subtype}` : undefined }}
        keywords={data.keywords}
        picks={topPicks("color", data).slice(1)}
        after={best[0] ? { src: of(best[0].hex), label: `In ${best[0].name}` } : undefined}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {/* The four seasons */}
        <Panel module={module} title="Your season match">
          <div className="grid grid-cols-2 gap-2">
            {quadrant.map((season) => {
              const s = x.seasons.find((v) => v.season === season);
              const info = SEASON_INFO[season];
              const main = season === x.primary.season;
              return (
                <div key={season} className={`rounded-[14px] p-3 ${main ? "bg-[#121821] text-white" : "bg-[#f4f6f8]"}`}>
                  <p className="text-[13px] font-semibold">
                    {info.name} {main && <span className="text-[11px] font-normal opacity-80">· you</span>}
                  </p>
                  <p className={`text-[10.5px] ${main ? "text-white/70" : "text-[#5d6874]"}`}>{info.feel}</p>
                  <p className="mt-2 font-display text-[30px] leading-none">{s?.score ?? 0}%</p>
                  <div className="mt-2 flex h-2.5 overflow-hidden rounded-full">
                    {info.palette.map((c) => (
                      <span key={c.hex} className="flex-1" style={{ background: c.hex }} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
            {(
              [
                ["Undertone", x.characteristics.undertone],
                ["Depth", x.characteristics.value],
                ["Clarity", x.characteristics.chroma],
                ["Contrast", x.characteristics.contrast],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-[10px] bg-[#f4f6f8] px-1 py-2">
                <dt className="text-[10px] uppercase tracking-[1px] text-[#5d6874]">{k}</dt>
                <dd className="mt-0.5 truncate text-[12px] font-semibold text-[#121821]" title={v}>
                  {v}
                </dd>
              </div>
            ))}
          </dl>
          <Why text={x.explanation} label="Why this season?" />
        </Panel>

        {/* ✓ / ○ / ✗ on your photo */}
        <Panel module={module} title="Colors on you" note={pictures === null ? "shown as colors (your top wasn't found)" : undefined}>
          <div className="flex flex-col gap-4">
            {(
              [
                ["yes", best],
                ["ok", okay],
                ["no", avoid],
              ] as const
            ).map(([verdict, list]) =>
              list.length ? (
                <VerdictRow key={verdict} verdict={verdict}>
                  {list.map((s) => (
                    <Thumb key={s.hex + s.name} image={of(s.hex)} color={s.hex} label={s.name} />
                  ))}
                </VerdictRow>
              ) : null
            )}
          </div>
          <Why text={data.sections.find((s) => s.title === "How to wear it")?.body ?? ""} label="How to wear them" />
        </Panel>
      </div>

      <FullPalette module={module} x={x} />

      {x.closet && (x.closet.best.length > 0 || x.closet.nearFace.length > 0) && (
        <Panel module={module} title="From your closet">
          <div className="flex flex-col gap-4">
            {x.closet.best.length > 0 && (
              <VerdictRow verdict="yes">
                <ClosetPieces list={x.closet.best} />
              </VerdictRow>
            )}
            {x.closet.nearFace.length > 0 && (
              <VerdictRow verdict="no">
                <ClosetPieces list={x.closet.nearFace} />
              </VerdictRow>
            )}
          </div>
          {x.closet.nearFace.length > 0 && <p className="mt-3 text-[11.5px] text-[#5d6874]">✗ pieces still work away from your face: as bottoms, shoes or bags.</p>}
        </Panel>
      )}

      <Panel module={module} title="In a nutshell">
        <Checklist module={module} items={[data.summary]} />
        <Why text={x.lighting ?? ""} label="How the light in your photo was read" />
        <p className="mt-4 text-[11px] text-[#5d6874]">
          Confidence: {data.confidence}
          {data.limits ? ` · ${data.limits}` : ""} · A styling suggestion from one photo, not science.
        </p>
      </Panel>
    </div>
  );
}
