"use client";

import { useState } from "react";

/** Before / after: a square split down the middle, the left half filled. */
export function BeforeAfterIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 4v16" />
      <path d="M7 4h5v16H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The round Before / After button (the same circle as like and comments). */
export function BeforeAfterButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-pressed={on}
      aria-label={on ? "Show after" : "Show before"}
      title={on ? "After" : "Before"}
      className={`flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition-transform active:scale-90 ${on ? "bg-white text-[#121821]" : "bg-black/35 text-white"}`}
    >
      <BeforeAfterIcon />
    </button>
  );
}

/**
 * A before/after post: the After picture, or the Before while it's switched on (the round Before / After button).
 * The feed puts that button with like and comments (pass `showBefore`); elsewhere it sits on the picture's corner.
 */
export function BeforeAfter({
  before,
  after,
  alt,
  width,
  height,
  className = "",
  style,
  labelsAt = "top-3",
  showBefore,
}: {
  before: string;
  after: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Where the small Before / After label sits (lower in the feed, clear of its header). */
  labelsAt?: string;
  /** Controlled from outside (the feed's button); left out, the picture has its own button. */
  showBefore?: boolean;
}) {
  const [own, setOwn] = useState(false);
  const shown = showBefore ?? own;
  const img = "absolute inset-0 h-full w-full object-contain";
  return (
    <div style={style} className={`relative select-none ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img src={after} alt={alt} width={width} height={height} loading="lazy" draggable={false} className={img} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img
        src={before}
        alt={`${alt} (before)`}
        loading="lazy"
        draggable={false}
        aria-hidden={!shown}
        className={`${img} transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`}
      />
      <span className={`pointer-events-none absolute left-3 ${labelsAt} rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm`}>
        {shown ? "Before" : "After"}
      </span>
      {showBefore === undefined && (
        <div className="absolute bottom-3 right-3">
          <BeforeAfterButton on={own} onToggle={() => setOwn((v) => !v)} />
        </div>
      )}
    </div>
  );
}
