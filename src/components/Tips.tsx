"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/components/AuthProvider";

/**
 * First-visit tips: a small bubble beside the thing to tap, with a soft ring around it. Each page's tips show on at
 * most two visits, and end for good once gone through (Got it) or skipped twice (remembered in this browser).
 * Studio's and the AI Stylist's walkthroughs are for new accounts only, once per account (the account prop);
 * "Show tips again" in Profile brings them back. A step whose target
 * isn't on the page (e.g. no saved looks yet) is skipped.
 */

/** action: a button in the bubble that does the thing right away (e.g. "Add photo"); it ends this walkthrough. */
export type Tip = { target: string; text: string; action?: { label: string; run: () => void } };

const KEY_PREFIX = "virm-tips-seen:";

/** Each page's tips show on at most this many visits, and stop for good after this many Skips. */
const MAX_SHOWS = 2;
const MAX_SKIPS = 2;

type TipsRecord = { shown: number; skips: number; done: boolean };

function readRecord(id: string): TipsRecord {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + id);
    // Older visits stored "1": those tips were finished.
    if (raw === "1") return { shown: 1, skips: 0, done: true };
    const r = raw ? (JSON.parse(raw) as Partial<TipsRecord>) : {};
    return { shown: Number(r.shown) || 0, skips: Number(r.skips) || 0, done: Boolean(r.done) };
  } catch {
    return { shown: MAX_SHOWS, skips: 0, done: true }; // No storage (private mode): don't nag on every visit.
  }
}

function writeRecord(id: string, record: TipsRecord) {
  try {
    localStorage.setItem(KEY_PREFIX + id, JSON.stringify(record));
  } catch {}
}

/** Whether a page's tips are finished with: gone through to the end, shown twice, or skipped twice. */
function seen(id: string): boolean {
  const r = readRecord(id);
  return r.done || r.shown >= MAX_SHOWS || r.skips >= MAX_SKIPS;
}

/** Account walkthroughs closed during this visit (the account's list refreshes on the next sign-in or reload). */
const closedThisVisit = new Set<string>();

/**
 * Whether an account walkthrough (Studio, AI Stylist) is still to show: only new accounts get them, once (lib/tours).
 */
export function useTourPending(id: string): boolean {
  const { user } = useAuth();
  return Boolean(user?.tours?.includes(id)) && !closedThisVisit.has(id);
}

/** Clears every page's tips record so they show again (and brings back this account's walkthroughs). */
export function resetTips() {
  closedThisVisit.clear();
  fetch("/api/me/tours", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reset: true }) }).catch(() => {});
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(KEY_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {}
}

/** Whether a page's tips were already shown at least once on this device (so a follow-up set can wait for them). */
export const tipsSeen = (id: string) => {
  const r = readRecord(id);
  return r.done || r.shown > 0;
};

const BUBBLE_W = 260;

/** The first matching element that's actually shown (menu links exist in both the top bar and the phone tab bar). */
function findTarget(selector: string): Element | null {
  return (
    Array.from(document.querySelectorAll(selector)).find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }) ?? null
  );
}

/** The nearest scrolling box around an element other than the page itself (e.g. a popup), if any. */
function scrollBox(el: Element): Element | null {
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    const overflow = getComputedStyle(n).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

/** Menu bars stay put while the page scrolls, so there's nothing to scroll to. */
const inFixedBar = (el: Element) => Boolean(el.closest(".site-nav, .site-tabbar"));
const GAP = 12;

/**
 * account: a walkthrough for new accounts only, shown once per account on any device (Studio, AI Stylist; see
 * lib/tours). Otherwise: first-visit tips remembered in this browser.
 */
export function Tips({ id, tips, delay = 900, account = false }: { id: string; tips: Tip[]; delay?: number; account?: boolean }) {
  const [steps, setSteps] = useState<Tip[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tourPending = useTourPending(id);

  // After the page settles, keep only the tips whose targets exist, then start (once per device, or per account).
  useEffect(() => {
    if (account ? !tourPending : seen(id)) return;
    // Wait for the page's content (it may still be loading), up to a few seconds, then start with what's there.
    let started = Date.now();
    let timer = setTimeout(function check() {
      // Something the person is in the middle of (e.g. the clothes finder after the welcome steps): wait until it's
      // closed, then start the walkthrough.
      if (document.querySelector("[data-hold-tips]")) {
        started = Date.now();
        timer = setTimeout(check, 500);
        return;
      }
      const present = tips.filter((t) => findTarget(t.target));
      if (present.length === tips.length || Date.now() - started > delay + 6000) {
        if (present.length) {
          if (!account) {
            const r = readRecord(id);
            writeRecord(id, { ...r, shown: r.shown + 1 });
          }
          setSteps(present);
        }
        return;
      }
      timer = setTimeout(check, 300);
    }, delay);
    return () => clearTimeout(timer);
  }, [id, tips, delay, account, tourPending]);

  const step = steps?.[index];

  const measure = useCallback(() => {
    if (!step) return;
    const el = findTarget(step.target);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useEffect(() => {
    if (!step) return;
    const el = findTarget(step.target);
    if (el && !inFixedBar(el)) {
      const r = el.getBoundingClientRect();
      const fits = r.height < window.innerHeight - 260;
      if (scrollBox(el)) {
        // Inside a scrolling popup: let the browser scroll that popup.
        el.scrollIntoView({ block: fits ? "center" : "start", behavior: "smooth" });
      } else {
        window.scrollTo({ top: window.scrollY + r.top - (fits ? (window.innerHeight - r.height) / 2 : 100), behavior: "smooth" });
      }
    }
    const frame = requestAnimationFrame(measure);
    const timer = setTimeout(measure, 450);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step, measure]);

  /** Finished (Got it): done for good. Skipped (Skip or Escape): counted; two Skips end them for good. */
  const close = useCallback(
    (how: "done" | "skip") => {
      if (account) {
        // Once per account: finished or skipped, it's over (on every device).
        closedThisVisit.add(id);
        fetch("/api/me/tours", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => {});
      } else {
        const r = readRecord(id);
        writeRecord(id, how === "done" ? { ...r, done: true } : { ...r, skips: r.skips + 1 });
      }
      setSteps(null);
    },
    [id, account]
  );

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close("skip");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, close]);

  if (!steps || !step || !rect) return null;

  const last = index === steps.length - 1;
  const vw = window.innerWidth;
  // Leave room for the sticky menu bar at the top and, on phones, the tab bar at the bottom.
  const topEdge = 84;
  const bottomEdge = window.innerHeight - (vw < 768 ? 84 : 16);
  const width = Math.min(BUBBLE_W, vw - 32);
  const need = 140;
  // Below the target if it fits, else above, else (for a tall panel) inside its top edge.
  const place: "below" | "above" | "inside" =
    rect.bottom + GAP + need <= bottomEdge ? "below" : rect.top - GAP - need >= topEdge ? "above" : "inside";
  const left = Math.min(Math.max(16, rect.left + rect.width / 2 - width / 2), vw - width - 16);
  const arrowLeft = Math.min(Math.max(18, rect.left + rect.width / 2 - left), width - 18);
  const position =
    place === "below"
      ? { left, top: rect.bottom + GAP, width }
      : place === "above"
        ? { left, top: rect.top - GAP, width, transform: "translateY(-100%)" }
        : { left, top: Math.max(rect.top, topEdge) + 16, width };

  return createPortal(
    <>
      {/* Soft ring around the thing the tip is about. */}
      <div
        aria-hidden
        className="tip-ring pointer-events-none fixed z-[60] rounded-[18px]"
        style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }}
      />
      <div
        role="dialog"
        aria-live="polite"
        aria-label={`Tip ${index + 1} of ${steps.length}`}
        className="tip-bubble fixed z-[61] rounded-[16px] px-4 pb-3 pt-3.5 text-[13.5px] leading-snug"
        style={position}
      >
        {place !== "inside" && (
          <span
            aria-hidden
            className="tip-arrow absolute h-3 w-3 rotate-45"
            style={place === "below" ? { left: arrowLeft - 6, top: -6 } : { left: arrowLeft - 6, bottom: -6 }}
          />
        )}
        <p className="relative">{step.text}</p>
        <div className="relative mt-3 flex items-center gap-3">
          {steps.length > 1 && (
            <span className="tip-count text-[11.5px]">
              {index + 1} / {steps.length}
            </span>
          )}
          {step.action ? (
            <>
              <button onClick={() => close("skip")} className="tip-skip ml-auto text-[12.5px] font-semibold underline-offset-4 hover:underline">
                Later
              </button>
              <button
                onClick={() => {
                  const run = step.action!.run;
                  close("done");
                  run();
                }}
                autoFocus
                className="tip-next rounded-full px-4 py-1.5 text-[12.5px] font-semibold"
              >
                {step.action.label}
              </button>
            </>
          ) : (
            <>
              {!last && (
                <button onClick={() => close("skip")} className="tip-skip ml-auto text-[12.5px] font-semibold underline-offset-4 hover:underline">
                  Skip
                </button>
              )}
              <button
                onClick={() => (last ? close("done") : setIndex(index + 1))}
                autoFocus
                className={`tip-next rounded-full px-4 py-1.5 text-[12.5px] font-semibold ${last ? "ml-auto" : ""}`}
              >
                {last ? "Got it" : "Next"}
              </button>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  );
}
