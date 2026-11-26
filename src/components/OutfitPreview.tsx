"use client";

import type { ClothingItem, Outfit } from "@/components/OutfitCard";
import type { LayeringRole } from "@/lib/layering";
import { retryImage } from "@/lib/retryImage";
import { PersonPicture } from "@/components/PersonPicture";

/** Top layers first, then what's below them: the order the pieces are numbered in. */
const ORDER: LayeringRole[] = ["outer_layer", "mid_layer", "base_layer", "one_piece", "bottom", "shoes", "accessory"];

const isCutout = (p: ClothingItem) => p.imageUrl.startsWith("/uploads/cut-");

function Piece({ piece, className = "" }: { piece: ClothingItem; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={piece.imageUrl}
      alt={piece.description}
      onError={retryImage}
      loading="lazy"
      className={`h-full w-full object-contain ${isCutout(piece) ? "drop-shadow-[0_8px_12px_rgba(18,24,33,0.14)]" : "rounded-[10px]"} ${className}`}
    />
  );
}

/** The pieces numbered down a narrow column (01, 02, 03 …), top layers first, as on Saved Looks; past `max`, "+N PIECES". */
export function NumberedPieces({
  pieces,
  max = 4,
  className = "",
  numbered = true,
}: {
  pieces: ClothingItem[];
  max?: number;
  className?: string;
  /** Off on small cards that carry their own number. */
  numbered?: boolean;
}) {
  const sorted = [...pieces].sort((a, b) => ORDER.indexOf(a.layeringRole) - ORDER.indexOf(b.layeringRole));
  const listed = sorted.slice(0, max);
  const more = sorted.length - listed.length;
  return (
    <ol className={`flex min-h-0 flex-col gap-4 ${className}`}>
      {listed.map((p, i) => (
        <li key={p.id} className={`grid min-h-0 flex-1 items-center gap-2 ${numbered ? "grid-cols-[20px_minmax(0,1fr)]" : "grid-cols-1"}`}>
          {numbered && <span className="self-start pt-1 text-[10px] font-bold tracking-widest text-[#29343a]">{String(i + 1).padStart(2, "0")}</span>}
          <div className="relative h-full min-h-[40px] w-full">
            <Piece piece={p} className="absolute inset-0" />
          </div>
        </li>
      ))}
      {more > 0 && <li className="text-right text-[10.5px] font-bold tracking-wider text-[#5d6874]">+{more} PIECE{more === 1 ? "" : "S"}</li>}
    </ol>
  );
}

/**
 * A recommended look before it's used: its pieces numbered down the left (01, 02, 03 …) and, when the person has
 * tried it on, their try-on on the right. Without a try-on, the numbered pieces fill the card on their own, each in
 * its own proportions (tall boots stay tall), rather than squeezed into one standing figure.
 */
export function OutfitPreview({ outfit, className = "", lookOnly = false }: { outfit: Outfit; className?: string; /** Only the whole look (small cards). */ lookOnly?: boolean }) {
  const pieces = outfit.layers.flatMap((l) => l.items).sort((a, b) => ORDER.indexOf(a.layeringRole) - ORDER.indexOf(b.layeringRole));

  if (!outfit.tryOn) {
    return (
      <div className={`grid bg-white ${className}`}>
        <NumberedPieces pieces={pieces} numbered={!lookOnly} className={lookOnly ? "gap-2 px-3 pb-3 pt-10" : "px-4 py-5"} />
      </div>
    );
  }

  return (
    <div className={`grid bg-white ${lookOnly ? "grid-cols-1" : "grid-cols-[minmax(84px,32%)_minmax(0,1fr)]"} ${className}`}>
      {!lookOnly && <NumberedPieces pieces={pieces} className="border-r border-black/[0.07] px-3 py-5" />}
      <div className="relative min-h-0 bg-[#f7f7f5]">
        <PersonPicture src={`/api/outfits/${outfit.id}/try-on/image?v=${outfit.tryOn}`} alt="You wearing this look" className="absolute inset-0 h-full w-full object-contain" />
      </div>
    </div>
  );
}
