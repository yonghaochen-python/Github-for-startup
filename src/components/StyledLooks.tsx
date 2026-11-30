"use client";

import type { ClothingItem, Outfit } from "@/components/OutfitCard";
import { OutfitPreview } from "@/components/OutfitPreview";
import type { Look } from "@/lib/stylingBrain";

/** A look as an outfit, for the flat-lay picture. */
const asOutfit = (look: Look): Outfit => ({
  id: `look-${look.key}`,
  rationale: look.line,
  isFavorite: false,
  occasion: look.name,
  layers: look.items.map((i) => ({ role: i.layeringRole, items: [i] })),
});

const shortName = (d: string) => d.split(/[,;(]/)[0].trim();

/**
 * Style this piece: a few looks built around one piece (it stays in every look), each a different direction, shown like
 * an editorial page: the outfit first, a name that says what it is, one short line. No numbers, no "best"; the order is
 * quietly by fit. Tap a look to wear it; Another direction asks for new ones. Made on the device (free, no AI).
 *
 * layout: "row" (three across, below the mirror), "column" (stacked, beside the photo), "small" (phones, under the mirror).
 */
export function StyledLooks({
  piece,
  looks,
  activeKey,
  onWear,
  onAnother,
  onClose,
  layout = "row",
  className = "",
}: {
  piece: ClothingItem;
  looks: Look[];
  activeKey: string | null;
  onWear: (look: Look) => void;
  onAnother: () => void;
  onClose: () => void;
  layout?: "row" | "column" | "small";
  className?: string;
}) {
  const column = layout === "column";
  const small = layout === "small";
  return (
    <section aria-label={`Styled around ${shortName(piece.description)}`} className={`flex min-h-0 flex-col ${className}`}>
      <div className={`flex items-center gap-2.5 ${small || column ? "mb-2" : "mb-4"}`}>
        <span className={`shrink-0 overflow-hidden rounded-[8px] bg-white ${column || small ? "h-9 w-8" : "h-12 w-10"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- their own closet piece */}
          <img src={piece.imageUrl} alt="" className="h-full w-full object-contain p-0.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10.5px] uppercase tracking-[1.4px] text-[#8a949e]">Styled around</span>
          <span className={`block truncate font-display leading-tight text-[#121821] ${column || small ? "text-[15px]" : "text-[20px]"}`}>{shortName(piece.description)}</span>
        </span>
        <button onClick={onClose} aria-label="Stop styling around this piece" title="Done" className="shrink-0 rounded-full px-2 py-1 text-[13px] text-[#5d6874] hover:text-[#121821]">
          ✕
        </button>
      </div>

      {looks.length === 0 ? (
        <p className="text-[13px] text-[#5d6874]">Add a few more pieces to style this one.</p>
      ) : (
        <ul
          className={
            column
              ? "flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              : small
                ? // Phones: all three side by side, so every look is in view.
                  "grid grid-cols-3 gap-2"
                : "-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-5 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
          }
        >
          {looks.map((look) => {
            const active = look.key === activeKey;
            return (
              <li key={look.key} className={column ? "" : small ? "min-w-0" : "w-[min(72vw,280px)] shrink-0 snap-start sm:w-auto"}>
                <button onClick={() => onWear(look)} aria-pressed={active} className="group block w-full text-left">
                  <span
                    className={`block overflow-hidden rounded-[18px] bg-white transition ${active ? "ring-1 ring-[#121821]" : "group-hover:-translate-y-0.5"} ${
                      column ? "aspect-[4/3]" : small ? "aspect-[3/4]" : "aspect-[4/5]"
                    }`}
                  >
                    {/* Phones: the whole look; larger cards: its pieces numbered beside it, like the picks. */}
                    <OutfitPreview outfit={asOutfit(look)} lookOnly={small} className={`h-full w-full ${small ? "p-2" : ""}`} />
                  </span>
                  <span className={`mt-1.5 block font-display leading-tight text-[#121821] ${small ? "line-clamp-2 text-[13px]" : column ? "text-[16px]" : "text-[21px]"}`}>{look.name}</span>
                  {/* Phones: the name only (the cards are narrow). */}
                  {!small && <span className={`mt-0.5 block text-[#5d6874] ${column ? "line-clamp-2 text-[11.5px] leading-snug" : "text-[13px] leading-snug"}`}>{look.line}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className={`flex items-center justify-end ${small || column ? "mt-2" : "mt-4"}`}>
        <button onClick={onAnother} className="text-[12.5px] font-semibold text-[#121821] underline underline-offset-4">
          Another direction
        </button>
      </div>
    </section>
  );
}
