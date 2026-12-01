"use client";

import { useEffect, useRef, useState } from "react";

/** How long a press must last before the Before shows (shorter is a tap: like, show a piece, as usual). */
const HOLD_MS = 180;

/**
 * A before/after post: the After picture; press and hold it to see the Before (let go to go back). A quick tap still
 * does what a tap does on any post; only a hold shows the Before, and the tap that ends a hold is swallowed.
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
}: {
  before: string;
  after: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Where the small "Hold for Before" label sits (lower in the feed, clear of its header). */
  labelsAt?: string;
}) {
  const [showBefore, setShowBefore] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
    setShowBefore(false);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const img = "absolute inset-0 h-full w-full object-contain [-webkit-touch-callout:none]";
  return (
    <div
      style={style}
      className={`relative select-none ${className}`}
      onPointerDown={(e) => {
        held.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = setTimeout(() => {
          held.current = true;
          setShowBefore(true);
        }, HOLD_MS);
      }}
      // Scrolling the feed isn't a hold.
      onPointerMove={(e) => {
        const s = start.current;
        if (s && !held.current && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        // The tap that ends a hold doesn't also like the post or show a piece.
        if (held.current) {
          held.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img src={after} alt={alt} width={width} height={height} loading="lazy" draggable={false} className={img} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img
        src={before}
        alt={`${alt} (before)`}
        loading="lazy"
        draggable={false}
        aria-hidden={!showBefore}
        className={`${img} transition-opacity duration-150 ${showBefore ? "opacity-100" : "opacity-0"}`}
      />
      <span className={`pointer-events-none absolute left-3 ${labelsAt} rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm`}>
        {showBefore ? "Before" : "Hold for Before"}
      </span>
    </div>
  );
}
