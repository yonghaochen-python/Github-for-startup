"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRightIcon } from "@/components/Icons";
import { btnSecondary } from "@/components/ui";
import { fetchWithRetry } from "@/lib/fetchRetry";
import type { WardrobeChange, WardrobeInsights as Insights } from "@/lib/wardrobeInsights";

const card = "rounded-[22px] bg-white shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.06)]";
const KIND: Record<string, string> = { top: "Tops", bottom: "Bottoms", outerwear: "Outerwear", shoes: "Shoes", accessory: "Accessories", dress: "Dresses" };
const FAMILY: Record<string, { name: string; hex: string }> = {
  red: { name: "Reds", hex: "#c0392b" },
  pink: { name: "Pinks", hex: "#e48aa6" },
  orange: { name: "Oranges", hex: "#e07b39" },
  yellow: { name: "Yellows", hex: "#e8c547" },
  green: { name: "Greens", hex: "#5b8c5a" },
  blue: { name: "Blues", hex: "#3d6fb6" },
  purple: { name: "Purples", hex: "#8a63b5" },
  brown: { name: "Browns", hex: "#8b5e3c" },
  neutral: { name: "Neutrals", hex: "#cfc8bd" },
};

type Data = { insights: Insights; change: WardrobeChange; styleReport: boolean };

/**
 * Your wardrobe: free insights from the closet's own tags (kinds, color mix, your best colors, what's missing). When
 * the closet has really changed since last time, a card offers new ways to style it (the numbers are always current). Nothing here runs AI or charges:
 * updating the Style report only opens it, where its cost is shown before anything is made.
 */
export function WardrobeInsights() {
  const [data, setData] = useState<Data | null | "failed">(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    fetchWithRetry("/api/me/wardrobe", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as Data) : "failed"))
      .then((d) => !gone && setData(d))
      .catch(() => !gone && setData("failed"));
    return () => {
      gone = true;
    };
  }, []);

  /** Seen: today's mix is kept to compare with next time (free). */
  async function ack() {
    setBusy(true);
    const res = await fetch("/api/me/wardrobe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "ack" }) }).catch(() => null);
    if (res?.ok) setData((await res.json()) as Data);
    setBusy(false);
  }

  if (data === null) return <div className={`${card} mt-10 h-40 animate-pulse`} />;
  if (data === "failed" || data.insights.total === 0) return null;
  const { insights: w, change } = data;

  return (
    <section aria-labelledby="wardrobe-title" className="mt-10">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="wardrobe-title" className="font-display text-[28px] leading-none text-[#121821]">
          Your wardrobe
        </h2>
        <Link href="/closet" className="group inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-[#121821]">
          Closet <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {change.offer && (
        <div className={`${card} mb-3 p-5`}>
          <p className="font-display text-[22px] leading-tight text-[#121821]">Your wardrobe has grown.</p>
          <p className="mt-1 text-[13px] text-[#5d6874]">{change.added > 0 ? `+${change.added} pieces. ` : ""}New ways to style it?</p>
          <div className={`mt-4 grid gap-2 ${data.styleReport ? "grid-cols-3" : "grid-cols-2"}`}>
            <Link href="/studio?fresh=1" onClick={ack} className={`${btnSecondary} min-h-[44px] px-2!`}>
              New outfits
            </Link>
            {data.styleReport && (
              <Link href="/stylist/style" onClick={ack} className={`${btnSecondary} min-h-[44px] flex-col gap-0! px-2! leading-tight`}>
                Style report<span className="text-[10.5px] font-normal text-[#5d6874]">1 credit</span>
              </Link>
            )}
            <button onClick={ack} disabled={busy} className={`${btnSecondary} min-h-[44px] px-2!`}>
              Not now
            </button>
          </div>
        </div>
      )}

      <div className={`${card} p-5`}>
        <div className="flex items-baseline gap-4">
          <p>
            <span className="font-display text-[34px] leading-none text-[#121821]">{w.total}</span> <span className="text-[12.5px] text-[#5d6874]">pieces</span>
          </p>
          {w.outfits > 0 && (
            <p>
              <span className="font-display text-[34px] leading-none text-[#121821]">{w.outfits > 999 ? "999+" : w.outfits}</span>{" "}
              <span className="text-[12.5px] text-[#5d6874]">outfits</span>
            </p>
          )}
        </div>

        <ul className="mt-4 flex flex-wrap gap-1.5">
          {w.kinds.map((k) => (
            <li key={k.kind} className="rounded-full bg-[#f3f1ec] px-3 py-1 text-[12px] font-semibold text-[#121821]">
              {KIND[k.kind] ?? k.kind} {k.count}
            </li>
          ))}
        </ul>

        {w.colors.length > 0 && (
          <div className="mt-4">
            <div className="flex h-3 overflow-hidden rounded-full" aria-hidden>
              {w.colors.map((c) => (
                <span key={c.family} style={{ width: `${c.share * 100}%`, background: FAMILY[c.family].hex }} />
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-[#5d6874]">
              {w.colors
                .slice(0, 3)
                .map((c) => `${FAMILY[c.family].name} ${Math.round(c.share * 100)}%`)
                .join(" · ")}
            </p>
          </div>
        )}

        {w.palette && (
          <p className="mt-3 text-[13px] font-semibold text-[#2f6b45]">
            {w.palette.best} in your best colors{w.palette.less > 0 && <span className="font-normal text-[#5d6874]"> · {w.palette.less} less flattering</span>}
          </p>
        )}

        {w.gaps.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {w.gaps.map((g) => (
              <li key={g} className="rounded-full border border-dashed border-[#c9c2b6] px-3 py-1 text-[12px] text-[#5d6874]">
                {g}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
