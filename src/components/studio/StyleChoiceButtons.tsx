"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { StyleChoices, Verdict } from "@/lib/styleChoices";

/**
 * The person's own style choices, shared by every report on the page: loaded once, changed with ♥ / ✕, saved right
 * away (their choices always win over the AI's suggestions).
 */
let current: StyleChoices | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  loading ??= fetch("/api/me/style-choices", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<StyleChoices>) : null))
    .then((c) => {
      current = c ?? { likes: [], dislikes: [], note: "" };
      emit();
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

async function send(body: object) {
  const res = await fetch("/api/me/style-choices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (res?.ok) {
    current = (await res.json()) as StyleChoices;
    emit();
  }
}

export function useStyleChoices() {
  const choices = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null
  );
  useEffect(() => {
    void load();
  }, []);
  const verdictOf = (target: string): Verdict | null =>
    choices?.likes.some((c) => c.target === target) ? "like" : choices?.dislikes.some((c) => c.target === target) ? "dislike" : null;
  async function choose(target: string, label: string, verdict: Verdict | null) {
    // Shown at once; saved behind.
    if (current) {
      const without = (l: StyleChoices["likes"]) => l.filter((c) => c.target !== target);
      const kind = target.slice(0, target.indexOf(":")) as StyleChoices["likes"][number]["kind"];
      const entry = { target, kind, label, verdict: verdict ?? "like" };
      current = {
        ...current,
        likes: verdict === "like" ? [entry, ...without(current.likes)] : without(current.likes),
        dislikes: verdict === "dislike" ? [{ ...entry, verdict: "dislike" as const }, ...without(current.dislikes)] : without(current.dislikes),
      };
      emit();
    }
    await send({ target, label, verdict });
  }
  const saveNote = (note: string) => send({ note });
  return { choices, verdictOf, choose, saveNote };
}

/** ♥ Love it · ✕ Not for me, for one thing (a color, gem, style, silhouette…). Tapping the chosen one takes it back. */
export function ChoiceButtons({ target, label, compact = false }: { target: string; label: string; compact?: boolean }) {
  const { verdictOf, choose } = useStyleChoices();
  const verdict = verdictOf(target);
  const [busy, setBusy] = useState(false);
  async function pick(v: Verdict) {
    setBusy(true);
    await choose(target, label, verdict === v ? null : v);
    setBusy(false);
  }
  const base = `inline-flex items-center gap-1 rounded-full font-semibold transition-colors disabled:opacity-60 ${compact ? "h-7 w-7 justify-center text-[12px]" : "px-3 py-1.5 text-[12px]"}`;
  return (
    <span className="inline-flex shrink-0 gap-1.5">
      <button
        type="button"
        onClick={() => pick("like")}
        disabled={busy}
        aria-pressed={verdict === "like"}
        aria-label={`Love ${label}`}
        title="Love it"
        className={`${base} ${verdict === "like" ? "bg-rose-500 text-white" : "bg-white text-rose-500 shadow-[inset_0_0_0_1px_rgba(18,24,33,0.12)]"}`}
      >
        ♥{!compact && " Love it"}
      </button>
      <button
        type="button"
        onClick={() => pick("dislike")}
        disabled={busy}
        aria-pressed={verdict === "dislike"}
        aria-label={`${label}: not for me`}
        title="Not for me"
        className={`${base} ${verdict === "dislike" ? "bg-[#121821] text-white" : "bg-white text-[#5d6874] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.12)]"}`}
      >
        ✕{!compact && " Not for me"}
      </button>
    </span>
  );
}

/** Everything they've loved or ruled out, in one place (tap × to take one back), and a note in their own words. */
export function YourChoices() {
  const { choices, choose, saveNote } = useStyleChoices();
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (!choices) return null;
  const text = note ?? choices.note;
  const row = (title: string, list: StyleChoices["likes"], mark: string) =>
    list.length > 0 && (
      <div>
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[1.6px] text-[#5d6874]">
          {mark} {title}
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {list.map((c) => (
            <li key={c.target} className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f5f6] py-1 pl-2.5 pr-1 text-[12.5px] font-medium text-[#121821]">
              {c.hex && <span className="h-3.5 w-3.5 rounded-full shadow-[inset_0_0_0_1px_rgba(18,24,33,0.12)]" style={{ background: c.hex }} />}
              {c.label}
              <button onClick={() => choose(c.target, c.label, null)} aria-label={`Take back ${c.label}`} className="flex h-5 w-5 items-center justify-center rounded-full text-[12px] text-[#5d6874] hover:bg-black/5">
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section className="mt-6 rounded-[22px] bg-white p-5 shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.06)] sm:p-6" aria-label="Your choices">
      <h2 className="font-display text-[24px] leading-tight text-[#121821]">Your choices</h2>
      <div className="mt-3 flex flex-col gap-4">
        {choices.likes.length === 0 && choices.dislikes.length === 0 && <p className="text-[13px] text-[#5d6874]">Tap ♥ or ✕ on anything in your reports.</p>}
        {row("Love", choices.likes, "♥")}
        {row("Not for me", choices.dislikes, "✕")}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await saveNote(text);
            setNote(null);
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
          }}
          className="flex items-center gap-2"
        >
          <input
            value={text}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            placeholder="Anything you never wear?"
            aria-label="Anything you never wear?"
            className="pill-field min-w-0 flex-1 rounded-full bg-[#f4f5f6] px-4 py-2 text-[16px] outline-none md:text-[13.5px]"
          />
          <button type="submit" disabled={note === null} className="shrink-0 rounded-full bg-[#121821] px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-40">
            {saved ? "Saved" : "Save"}
          </button>
        </form>
      </div>
    </section>
  );
}
