"use client";

import { useSyncExternalStore } from "react";

/**
 * One conversation with Virm, shared by every way of asking: the "Ask Virm…" line in Studio (questions and themes),
 * and the ✦ chat. Moving between them never starts over: the questions, the answers, the outfits shown, and the piece
 * being styled around all carry over. Kept for this browser tab (sessionStorage), never on the server.
 */

export type ThreadOutfit = { name: string; line: string; itemIds: string[] };
export type ThreadTurn = { role: "user" | "assistant"; text: string; pieceIds?: string[]; outfits?: ThreadOutfit[] };
/** The piece being styled around (Style this piece), so questions are about it. */
export type ThreadFocus = { id: string; name: string } | null;
type Thread = { turns: ThreadTurn[]; focus: ThreadFocus };

const KEY = "virm-ask-thread";
const MAX_TURNS = 30;
const EMPTY: Thread = { turns: [], focus: null };

let thread: Thread = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Thread | null;
    if (saved && Array.isArray(saved.turns)) thread = { turns: saved.turns.slice(-MAX_TURNS), focus: saved.focus ?? null };
  } catch {}
}

function set(next: Thread) {
  thread = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((l) => l());
}

export const askThread = (): Thread => {
  load();
  return thread;
};

export function addTurns(...turns: ThreadTurn[]) {
  load();
  set({ ...thread, turns: [...thread.turns, ...turns].slice(-MAX_TURNS) });
}

export function setThreadFocus(focus: ThreadFocus) {
  load();
  if (thread.focus?.id === focus?.id) return;
  set({ ...thread, focus });
}

/** A new conversation (the piece being styled around stays). */
export function clearThread() {
  set({ turns: [], focus: thread.focus });
}

export function useAskThread(): Thread {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    askThread,
    () => EMPTY
  );
}

/**
 * The conversation as the AI reads it: each answer with the outfits it showed (by closet ids), so a follow-up like
 * "make the second one warmer" is understood.
 */
export function threadForAi(turns: ThreadTurn[]): { role: "user" | "assistant"; text: string }[] {
  return turns.map((t) => {
    if (t.role !== "assistant" || !t.outfits?.length) return { role: t.role, text: t.text };
    // The outfits matter most for a follow-up: they're kept whole, and the reply is shortened to fit (500 at most).
    const shown = `(Outfits shown: ${t.outfits.map((o, i) => `${i + 1}. ${o.name}: ${o.itemIds.join(", ")}`).join("; ")})`.slice(0, 420);
    return { role: t.role, text: `${t.text.slice(0, Math.max(40, 490 - shown.length))}\n${shown}` };
  });
}
