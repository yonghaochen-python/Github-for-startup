"use client";

import { useRef, useState } from "react";

/**
 * A before/after post: the After picture, with the Before laid over its left side up to a line that can be dragged
 * (or moved with the arrow keys). Only the line's handle takes the drag, so taps and swipes on the rest of the
 * picture still work as usual (like, scroll the feed).
 */
export function BeforeAfter({
  before,
  after,
  alt,
  width,
  height,
  className = "",
  style,
  fit = "contain",
  labelsAt = "top-3",
}: {
  /** Where the Before / After labels sit (lower in the feed, clear of its header). */
  labelsAt?: string;
  style?: React.CSSProperties;
  before: string;
  after: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  fit?: "contain" | "cover";
}) {
  const [at, setAt] = useState(50);
  const box = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const moveTo = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r && r.width) setAt(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)));
  };
  const img = `absolute inset-0 h-full w-full ${fit === "cover" ? "object-cover" : "object-contain"}`;
  return (
    <div ref={box} style={style} className={`relative select-none ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img src={after} alt={`${alt} (after)`} width={width} height={height} loading="lazy" draggable={false} className={img} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a public post picture */}
      <img
        src={before}
        alt={`${alt} (before)`}
        loading="lazy"
        draggable={false}
        className={img}
        style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}
      />
      <span className={`pointer-events-none absolute left-3 ${labelsAt} rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm`}>Before</span>
      <span className={`pointer-events-none absolute right-3 ${labelsAt} rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm`}>After</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Before and after"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at)}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          e.stopPropagation();
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
        onPointerUp={(e) => {
          e.stopPropagation();
          dragging.current = false;
        }}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setAt((v) => Math.max(0, v - 5));
          else if (e.key === "ArrowRight") setAt((v) => Math.min(100, v + 5));
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
        className="absolute inset-y-0 z-[5] flex w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center outline-none"
        style={{ left: `${at}%` }}
      >
        <span aria-hidden className="h-full w-[2px] bg-white shadow-[0_0_6px_rgba(0,0,0,0.4)]" />
        <span
          aria-hidden
          className="absolute top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#121821] shadow-[0_4px_14px_rgba(0,0,0,0.3)]"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
