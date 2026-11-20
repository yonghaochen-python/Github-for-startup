"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { SparkleIcon } from "@/components/Icons";
import { askOutfit, WEAR_EVENT } from "@/lib/askContext";

type Turn = { role: "user" | "assistant"; text: string; pieceIds?: string[] };
type Piece = { id: string; imageUrl: string; description: string };

const STARTERS = ["What colors suit me best?", "What top goes with black pants?", "Is my outfit good for a dinner date?"];

/**
 * Ask Virm: the ✦ in the top bar opens a stylist to chat with, on any page. Answers point to pieces from the person's
 * own closet (tap Wear to put one on in Studio). The chat lives only in this page: nothing is saved.
 */
export function AskVirm() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Ask Virm, your stylist"
        title="Ask Virm"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.12)] hover:bg-[#f4f5f6] md:h-[34px] md:w-[34px]"
      >
        <SparkleIcon className="h-4 w-4" />
      </button>
      {open && createPortal(<AskPanel onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function AskPanel({ onClose }: { onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null | undefined>(undefined);
  const [usePhoto, setUsePhoto] = useState(false);
  const [closet, setCloset] = useState<Map<string, Piece>>(new Map());
  const list = useRef<HTMLDivElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let gone = false;
    fetch("/api/ask", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ left: number | null }>) : null))
      .then((d) => !gone && d && setLeft(d.left))
      .catch(() => {});
    fetch("/api/closet/items", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ items: Piece[] }>) : { items: [] }))
      .then((d) => !gone && setCloset(new Map(d.items.map((p) => [p.id, p]))))
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      gone = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", text: q }];
    setTurns(next);
    setText("");
    setError(null);
    setBusy(true);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ turns: next.map(({ role, text }) => ({ role, text })), outfit: askOutfit(), photo: usePhoto }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => ({}))) as { reply?: string; pieceIds?: string[]; left?: number | null; error?: string }) : {};
    if (res?.ok && data.reply) {
      setTurns([...next, { role: "assistant", text: data.reply, pieceIds: data.pieceIds ?? [] }]);
      if (data.left !== undefined) setLeft(data.left);
      setUsePhoto(false);
    } else {
      setError(data.error ?? "Couldn't answer right now. Please try again.");
    }
    setBusy(false);
  }

  function wear(id: string) {
    if (pathname === "/studio") window.dispatchEvent(new CustomEvent(WEAR_EVENT, { detail: id }));
    else router.push(`/studio?wear=${encodeURIComponent(id)}`);
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center md:items-stretch md:justify-end" role="dialog" aria-label="Ask Virm">
      <button aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/30 backdrop-blur-[2px] md:bg-black/10" />
      <section className="relative flex h-[82dvh] w-full max-w-md animate-[sheet-up_.3s_cubic-bezier(.3,.7,.2,1)] flex-col rounded-t-[24px] bg-white text-[#121821] shadow-[0_-20px_60px_rgba(0,0,0,0.3)] motion-reduce:animate-none md:m-3 md:h-auto md:rounded-[24px]">
        <header className="flex items-center gap-2 border-b border-black/[0.06] px-4 py-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#121821] text-white">
            <SparkleIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold leading-tight">Ask Virm</p>
            <p className="text-[11px] text-[#5d6874]">{left === undefined ? "Your stylist" : left === null ? "Your stylist · no limit" : `Your stylist · ${left} questions left this month`}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f1f3f4] text-[18px] leading-none">
            ×
          </button>
        </header>

        <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {turns.length === 0 && (
            <div className="space-y-2">
              <p className="text-[13.5px] text-[#4f5b66]">Ask me anything about your style: colors, cuts, what goes with what. I know your closet and your AI Stylist results.</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {STARTERS.map((s) => (
                  <button key={s} onClick={() => ask(s)} className="rounded-full bg-[#f4f5f6] px-3 py-1.5 text-left text-[12.5px] font-medium text-[#121821] hover:bg-[#eceef0]">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-line rounded-[18px] rounded-br-[6px] bg-[#121821] px-3.5 py-2 text-[13.5px] text-white">
                {t.text}
              </p>
            ) : (
              <div key={i} className="max-w-[92%]">
                <p className="whitespace-pre-line rounded-[18px] rounded-bl-[6px] bg-[#f4f5f6] px-3.5 py-2.5 text-[13.5px] leading-relaxed">{t.text}</p>
                {!!t.pieceIds?.length && (
                  <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
                    {t.pieceIds.map((id) => {
                      const p = closet.get(id);
                      if (!p) return null;
                      return (
                        <li key={id} className="w-[92px] shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element -- the person's own closet piece */}
                          <img src={p.imageUrl} alt={p.description} className="h-[92px] w-[92px] rounded-[12px] bg-[#f4f5f6] object-contain p-1" />
                          <button onClick={() => wear(id)} className="mt-1 w-full rounded-full bg-[#121821] py-1 text-[11.5px] font-semibold text-white">
                            Wear
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )
          )}
          {busy && <p className="w-fit animate-pulse rounded-[18px] bg-[#f4f5f6] px-3.5 py-2 text-[13px] text-[#5d6874]">Thinking…</p>}
          {error && (
            <p role="alert" className="text-[12.5px] text-[#a1312a]">
              {error}
            </p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
          className="border-t border-black/[0.06] p-3 pb-[max(12px,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={() => setUsePhoto((v) => !v)}
            aria-pressed={usePhoto}
            className={`mb-2 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${usePhoto ? "chip-on bg-[#121821] text-white before:mr-1 before:content-['✓']" : "bg-[#f4f5f6] text-[#4f5b66]"}`}
            title="Lets your stylist look at your AI Stylist photo for this question (to see your coloring)"
          >
            Use my photo
          </button>
          <div className="pill-field flex items-center gap-1.5 rounded-full bg-[#f4f5f6] p-1 pl-4">
            <label htmlFor="ask-virm" className="sr-only">
              Your question
            </label>
            <input
              id="ask-virm"
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 500))}
              placeholder="Ask about your style…"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-[#8a949e] md:text-[14px]"
            />
            <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-[#121821] px-4 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-40">
              Ask
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
