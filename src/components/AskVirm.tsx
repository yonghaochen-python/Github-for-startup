"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { SparkleIcon } from "@/components/Icons";
import { askMirror, askOutfit, WEAR_EVENT, WEAR_LOOK_EVENT } from "@/lib/askContext";
import { addTurns, clearThread, threadForAi, useAskThread, type ThreadTurn } from "@/lib/askThread";
import { isQuestion } from "@/lib/askIntent";

type Turn = ThreadTurn;
type Piece = { id: string; imageUrl: string; description: string };

const STARTERS = ["What colors suit me best?", "What top goes with black pants?", "Is my outfit good for a dinner date?"];
export const MIRROR_STARTERS = ["How does this look on me?", "What would make this outfit better?", "What should I wear tomorrow?", "What else goes with these pants?"];

/**
 * Ask Virm: the ✦ in the top bar opens a stylist to chat with, on any page. In Studio it also looks at the mirror (the
 * try-on picture of you, or your photo), so its advice is about this look on you. Answers point to pieces from your
 * own closet (Try on puts one on in Studio and tries the look on). It's the same conversation as Studio's "Ask Virm…"
 * line (lib/askThread): questions asked there, their outfits, and the piece being styled around are all here. Kept for
 * this browser tab only; nothing is saved on the server.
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
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex items-end justify-center md:items-stretch md:justify-end" role="dialog" aria-label="Ask Virm">
            <button aria-label="Close" tabIndex={-1} onClick={() => setOpen(false)} className="absolute inset-0 bg-black/30 backdrop-blur-[2px] md:bg-black/10" />
            <section className="relative flex h-[82dvh] w-full max-w-md animate-[sheet-up_.3s_cubic-bezier(.3,.7,.2,1)] flex-col rounded-t-[24px] bg-white text-[#121821] shadow-[0_-20px_60px_rgba(0,0,0,0.3)] motion-reduce:animate-none md:m-3 md:h-auto md:rounded-[24px]">
              <AskChat onClose={() => setOpen(false)} />
            </section>
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * The chat itself: header, the conversation, starters and the question box. `onDark` styles it to sit over the mirror
 * (Mirror mode); `starters` are the first suggestions.
 */
export function AskChat({ onClose, onDark = false, starters }: { onClose: () => void; onDark?: boolean; starters?: string[] }) {
  // The shared conversation (Studio's "Ask Virm…" line and this chat), and the piece being styled around.
  const { turns, focus } = useAskThread();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null | undefined>(undefined);
  const [usePhoto, setUsePhoto] = useState(false);
  const [closet, setCloset] = useState<Map<string, Piece>>(new Map());
  const list = useRef<HTMLDivElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  // In Studio with something in the mirror, the stylist looks at it; then "Use my photo" isn't needed.
  const seesMirror = pathname === "/studio" && askMirror() !== null;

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
    addTurns({ role: "user", text: q });
    // A theme ("date night") is the outfit search here too, counted as a Style it search like on Studio's line.
    if (!isQuestion(q)) return searchTheme(q);
    setText("");
    setError(null);
    setBusy(true);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        turns: threadForAi(next),
        focus: focus?.id,
        outfit: askOutfit(),
        photo: usePhoto,
        mirror: pathname === "/studio" ? askMirror() : null,
      }),
    }).catch(() => null);
    const data = res
      ? ((await res.json().catch(() => ({}))) as { reply?: string; pieceIds?: string[]; outfits?: Turn["outfits"]; left?: number | null; error?: string })
      : {};
    if (res?.ok && data.reply) {
      // With outfits, they show the pieces; the single pieces are only for answers without them.
      const outfits = data.outfits ?? [];
      addTurns({ role: "assistant", text: data.reply, pieceIds: outfits.length ? [] : (data.pieceIds ?? []), outfits });
      if (data.left !== undefined) setLeft(data.left);
      setUsePhoto(false);
    } else {
      setError(data.error ?? "Couldn't answer right now. Please try again.");
    }
    setBusy(false);
  }

  /** A theme: the outfit search (Style it), its looks shown in the chat. Counted as one Style it search. */
  async function searchTheme(theme: string) {
    const res = await fetch("/api/outfits/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme }),
    }).catch(() => null);
    const data = res
      ? ((await res.json().catch(() => ({}))) as { outfits?: { occasion: string | null; rationale: string; layers: { items: { id: string }[] }[] }[]; error?: string })
      : {};
    if (res?.ok && data.outfits?.length) {
      addTurns({
        role: "assistant",
        text: `Three looks for ${theme}.`,
        outfits: data.outfits.map((o) => ({ name: o.occasion ?? "", line: o.rationale, itemIds: o.layers.flatMap((l) => l.items.map((i) => i.id)) })),
      });
      setUsePhoto(false);
    } else {
      setError(data.error ?? "Couldn't style that right now. Please try again.");
    }
    setBusy(false);
  }

  /** Wears a whole suggested look on the mirror (free: no try-on until they press Try On). */
  function wearLook(ids: string[]) {
    if (pathname === "/studio") window.dispatchEvent(new CustomEvent(WEAR_LOOK_EVENT, { detail: ids }));
    else router.push(`/studio?items=${ids.map(encodeURIComponent).join(",")}`);
  }

  function wear(id: string) {
    if (pathname === "/studio") window.dispatchEvent(new CustomEvent(WEAR_EVENT, { detail: id }));
    else router.push(`/studio?wear=${encodeURIComponent(id)}`);
  }

  const t = onDark
    ? { sub: "text-white/65", line: "border-white/10", them: "bg-white/12 text-white backdrop-blur-md", me: "bg-white text-[#121821]", chip: "bg-white/14 text-white hover:bg-white/22", field: "bg-white/14 text-white placeholder:text-white/50", close: "bg-white/14 text-white", intro: "text-white/80" }
    : { sub: "text-[#5d6874]", line: "border-black/[0.06]", them: "bg-[#f4f5f6]", me: "bg-[#121821] text-white", chip: "bg-[#f4f5f6] text-[#121821] hover:bg-[#eceef0]", field: "bg-[#f4f5f6] placeholder:text-[#8a949e]", close: "bg-[#f1f3f4]", intro: "text-[#4f5b66]" };

  return (
    <>
      <header className={`flex items-center gap-2 border-b px-4 py-3 ${t.line}`}>
        <span className={`flex h-8 w-8 items-center justify-center rounded-full ${onDark ? "bg-white text-[#121821]" : "bg-[#121821] text-white"}`}>
          <SparkleIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold leading-tight">Ask Virm</p>
          <p className={`text-[11px] ${t.sub}`}>
            {focus ? `Styling around ${focus.name}` : seesMirror ? "Looking at your mirror" : "Your stylist"}
            {left === undefined ? "" : left === null ? " · no limit" : ` · ${left} left this month`}
          </p>
        </div>
        {/* A fresh conversation (the one so far is shared with Studio's Ask Virm line). */}
        {turns.length > 0 && (
          <button onClick={clearThread} disabled={busy} className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold ${t.close}`}>
            New chat
          </button>
        )}
        <button onClick={onClose} aria-label="Close" className={`flex h-8 w-8 items-center justify-center rounded-full text-[18px] leading-none ${t.close}`}>
          ×
        </button>
      </header>

      <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {turns.length === 0 && (
          <div className="space-y-2">
            <p className={`text-[13.5px] ${t.intro}`}>
              {seesMirror
                ? "I can see you in the mirror, and I know your closet, your colors, your style and your Planner. Ask me anything."
                : "Ask me anything about your style: colors, cuts, what goes with what. I know your closet and your AI Stylist results."}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(starters ?? (seesMirror ? MIRROR_STARTERS : STARTERS)).map((s) => (
                <button key={s} onClick={() => ask(s)} className={`rounded-full px-3 py-1.5 text-left text-[12.5px] font-medium ${t.chip}`}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {turns.map((turn, i) =>
          turn.role === "user" ? (
            <p key={i} className={`ml-auto w-fit max-w-[85%] whitespace-pre-line rounded-[18px] rounded-br-[6px] px-3.5 py-2 text-[13.5px] ${t.me}`}>
              {turn.text}
            </p>
          ) : (
            <div key={i} className="max-w-[92%]">
              <p className={`whitespace-pre-line rounded-[18px] rounded-bl-[6px] px-3.5 py-2.5 text-[13.5px] leading-relaxed ${t.them}`}>{turn.text}</p>
              {/* Outfits: each look's pieces in a row, its name and line; tap to wear it on the mirror. */}
              {!!turn.outfits?.length && (
                <ul className="mt-2 flex flex-col gap-2">
                  {turn.outfits.map((o) => (
                    <li key={o.itemIds.join()}>
                      <button onClick={() => wearLook(o.itemIds)} className={`block w-full rounded-[16px] p-2.5 text-left ${onDark ? "bg-white/10" : "bg-white shadow-[inset_0_0_0_1px_rgba(18,24,33,0.08)]"}`}>
                        <span className="flex gap-1.5 overflow-hidden">
                          {o.itemIds.map((id) => {
                            const p = closet.get(id);
                            return p ? (
                              // eslint-disable-next-line @next/next/no-img-element -- the person's own closet piece
                              <img key={id} src={p.imageUrl} alt={p.description} className="h-14 w-14 shrink-0 rounded-[10px] bg-white object-contain p-0.5" />
                            ) : null;
                          })}
                        </span>
                        <span className={`mt-1.5 block font-display text-[15px] leading-tight ${onDark ? "text-white" : "text-[#121821]"}`}>{o.name}</span>
                        {o.line && <span className={`block text-[11.5px] leading-snug ${onDark ? "text-white/70" : "text-[#5d6874]"}`}>{o.line}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!!turn.pieceIds?.length && (
                <ul className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {turn.pieceIds.map((id) => {
                    const p = closet.get(id);
                    if (!p) return null;
                    return (
                      <li key={id} className="w-[84px] shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element -- the person's own closet piece */}
                        <img src={p.imageUrl} alt={p.description} className="h-[84px] w-[84px] rounded-[12px] bg-white object-contain p-1" />
                        <button
                          onClick={() => wear(id)}
                          title="Put it on and try the look on (uses 1 photo try-on)"
                          className={`mt-1 w-full rounded-full py-1 text-[11.5px] font-semibold ${onDark ? "bg-white text-[#121821]" : "bg-[#121821] text-white"}`}
                        >
                          Try on
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )
        )}
        {busy && <p className={`w-fit animate-pulse rounded-[18px] px-3.5 py-2 text-[13px] ${t.them}`}>{seesMirror ? "Looking…" : "Thinking…"}</p>}
        {error && (
          <p role="alert" className={`text-[12.5px] ${onDark ? "text-[#ffb4a8]" : "text-[#a1312a]"}`}>
            {error}
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
        className={`border-t p-3 pb-[max(12px,env(safe-area-inset-bottom))] ${t.line}`}
      >
        {!seesMirror && (
          <button
            type="button"
            onClick={() => setUsePhoto((v) => !v)}
            aria-pressed={usePhoto}
            className={`mb-2 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${usePhoto ? "chip-on bg-[#121821] text-white before:mr-1 before:content-['✓']" : t.chip}`}
            title="Lets your stylist look at your AI Stylist photo for this question (to see your coloring)"
          >
            Use my photo
          </button>
        )}
        <div className={`pill-field flex items-center gap-1.5 rounded-full p-1 pl-4 ${t.field}`}>
          <label htmlFor="ask-virm" className="sr-only">
            Your question
          </label>
          <input
            id="ask-virm"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 500))}
            placeholder={seesMirror ? "Ask about this look…" : "Ask about your style…"}
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none md:text-[14px]"
          />
          <button
            type="submit"
            disabled={busy || !text.trim()}
            className={`rounded-full px-4 py-1.5 text-[12.5px] font-semibold disabled:opacity-40 ${onDark ? "bg-white text-[#121821]" : "bg-[#121821] text-white"}`}
          >
            Ask
          </button>
        </div>
      </form>
    </>
  );
}
