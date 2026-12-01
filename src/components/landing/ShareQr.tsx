"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "@/components/Dialog";

const LINK = "https://virmstyle.com";

/**
 * Share Virm: a small QR code in the bottom-left corner of the home page. Tapping it shows it big, for a friend to scan
 * from this screen, with Share (the phone's own share sheet) or Copy link.
 */
export function ShareQr() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Share Virm: show the QR code"
        className="fixed bottom-4 left-4 z-30 flex flex-col items-center gap-0.5 rounded-[14px] bg-white p-1.5 shadow-[0_10px_30px_rgba(18,30,45,0.14)] ring-1 ring-black/[0.05] transition hover:-translate-y-0.5 lg:rounded-[16px] lg:p-2"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture */}
        <img src="/virm-qr.png" alt="" width={96} height={96} className="h-14 w-14 lg:h-24 lg:w-24" />
        <span className="text-[10px] font-semibold text-[#4f5b66] lg:text-[10.5px]">Share Virm</span>
      </button>
      {open &&
        createPortal(
          <Dialog label="Share Virm" onClose={() => setOpen(false)} className="w-full max-w-xs rounded-[24px] bg-white p-5 text-center shadow-xl">
            <h2 className="font-display text-[26px] leading-tight text-[#121821]">Share Virm</h2>
            <p className="mt-1 text-[13px] text-[#5d6874]">Scan to open virmstyle.com</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- a static picture */}
            <img src="/virm-qr.png" alt="QR code for virmstyle.com" width={240} height={240} className="mx-auto mt-3 h-60 w-60" />
            <div className="mt-3 flex justify-center gap-2.5">
              {canShare && (
                <button
                  onClick={() => navigator.share({ title: "Virm", text: "Try your clothes on before you wear them", url: LINK }).catch(() => {})}
                  className="rounded-full bg-[#121821] px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-[#2a3542]"
                >
                  Share
                </button>
              )}
              <button
                onClick={() => {
                  navigator.clipboard
                    ?.writeText(LINK)
                    .then(() => setCopied(true))
                    .catch(() => {});
                }}
                className="rounded-full px-5 py-2.5 text-[13px] font-semibold text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.14)]"
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <button onClick={() => setOpen(false)} className="mt-3 text-[12.5px] font-semibold text-[#5d6874]">
              Close
            </button>
          </Dialog>,
          document.body
        )}
    </>
  );
}
