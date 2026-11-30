"use client";

import type { Outfit } from "@/components/OutfitCard";
import { OutfitPreview } from "@/components/OutfitPreview";

/**
 * The Studio's picks, shown like an editorial page: the outfit first, then a name that says what it is (its
 * occasion: "The contrast", "Off duty", or a Style it search) and one short line (its rationale). No numbers and no
 * "best": the order is quietly by fit, and every look is a real option. Tapping a pick puts it in the mirror (trying
 * it on is its own step).
 */
export function OutfitPicks({
  picks,
  activeId,
  title,
  note,
  lead,
  onPick,
  layout = "row",
  size = "large",
  className = "",
}: {
  picks: Outfit[];
  /** The pick now in the mirror, if any. */
  activeId: string | null;
  title: string;
  /** A small line or action beside the title (e.g. For you | Explore, or New ideas). */
  note?: React.ReactNode;
  /** A short answer above the looks (Ask Virm's reply to a question). */
  lead?: string;
  onPick: (outfit: Outfit) => void;
  /** "row": three cards side by side (below the mirror). "column": stacked small, beside the photo in the mirror. */
  layout?: "row" | "column";
  /** "small": compact swipe cards (phones, under Try On). */
  size?: "large" | "small";
  className?: string;
}) {
  if (!picks.length && !lead) return null;
  const leadLine = lead ? <p className="mb-3 whitespace-pre-line text-[13px] leading-relaxed text-[#2b3540]">{lead}</p> : null;
  // A name only when the looks have their own (a Style it search gives all three the same label: the line says more).
  const names = new Set(picks.slice(0, 3).map((p) => p.occasion ?? ""));
  const ownNames = names.size > 1;
  const caption = (pick: Outfit, compact: boolean) => (
    <>
      {ownNames && pick.occasion && (
        <span className={`mt-1.5 block font-display leading-tight text-[#121821] ${compact ? "line-clamp-2 text-[13px]" : "truncate text-[20px]"}`}>{pick.occasion}</span>
      )}
      {pick.rationale && (
        // Phones: the line is left out (the cards are narrow); the name says what the look is.
        <span className={`block text-[#5d6874] ${compact ? "hidden" : "mt-0.5 line-clamp-2 text-[12.5px] leading-snug"}`}>{pick.rationale}</span>
      )}
    </>
  );

  if (layout === "column") {
    return (
      <section aria-label="Top picks" className={`flex-col gap-2 ${className}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-1">
          <h2 className="text-[11px] font-semibold uppercase tracking-[1.6px] text-[#5d6874]">{title}</h2>
          {note}
        </div>
        {leadLine}
        <ul className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {picks.slice(0, 3).map((pick) => {
            const active = pick.id === activeId;
            return (
              <li key={pick.id} className="min-h-0 flex-1">
                <button onClick={() => onPick(pick)} aria-pressed={active} aria-label={pick.occasion ?? "Pick"} className="group flex h-full w-full flex-col text-left">
                  <span
                    className={`block min-h-[90px] flex-1 overflow-hidden rounded-[14px] bg-white transition ${active ? "ring-1 ring-[#121821]" : "group-hover:-translate-y-0.5"}`}
                  >
                    <OutfitPreview outfit={pick} className="h-full w-full" />
                  </span>
                  {ownNames && pick.occasion && <span className="mt-1 block truncate px-0.5 font-display text-[14px] leading-tight text-[#121821]">{pick.occasion}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  const small = size === "small";
  return (
    <section aria-label="Top picks" className={className}>
      <div className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 ${small ? "mb-2" : "mb-3"}`}>
        {small ? (
          // One line, however long the theme ("Small formal, like dress for party picks" is cut short).
          <h2 className="min-w-0 max-w-full truncate text-[11px] font-semibold uppercase tracking-[1.6px] text-[#5d6874]">{title}</h2>
        ) : (
          <h2 className="font-display text-[26px] leading-tight text-[#121821]">{title}</h2>
        )}
        {note}
      </div>
      {leadLine}
      <ul
        className={
          small
            ? // Phones: all three side by side, so every look is in view (no hidden swipe).
              "grid grid-cols-3 gap-2"
            : "-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
        }
      >
        {picks.slice(0, 3).map((pick) => {
          const active = pick.id === activeId;
          return (
            <li key={pick.id} className={small ? "min-w-0" : "w-[min(72vw,280px)] shrink-0 snap-start sm:w-auto"}>
              <button onClick={() => onPick(pick)} aria-pressed={active} aria-label={pick.occasion ?? "Pick"} className="group block w-full text-left">
                <span
                  className={`block overflow-hidden ${small ? "rounded-[14px]" : "rounded-[18px]"} bg-white transition ${active ? "ring-1 ring-[#121821]" : "group-hover:-translate-y-0.5"} ${small ? "aspect-[3/4]" : "aspect-[4/5]"}`}
                >
                  {/* Phones: the whole look; larger cards: its pieces numbered beside it, as before. */}
                  <OutfitPreview outfit={pick} lookOnly={small} className={`h-full w-full ${small ? "p-2" : ""}`} />
                </span>
                {caption(pick, small)}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
