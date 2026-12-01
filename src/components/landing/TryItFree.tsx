"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Dialog } from "@/components/Dialog";
import { ArrowRightIcon, CameraIcon, PlusIcon } from "@/components/Icons";
import { btnPrimary, btnSecondary } from "@/components/ui";
import { garmentSheetJpeg, photoToJpeg } from "@/lib/clientImage";
import { GUEST_LOOKS, GUEST_MEN_LOOKS, type GuestLookWithPieces } from "@/lib/guestLooks";

/** Kept in sync with lib/guestTryOn (the server decides; this only picks who's offered). */
const OFFER_CHANCE = 0.5;

/** The outfits to choose from: men's and women's demo looks, mixed. */
const CHOICES: GuestLookWithPieces[] = [
  GUEST_LOOKS.find((l) => l.slug === "autumn-layers"),
  GUEST_MEN_LOOKS.find((l) => l.slug === "men-cozy-knit"),
  GUEST_LOOKS.find((l) => l.slug === "garden-party"),
  GUEST_MEN_LOOKS.find((l) => l.slug === "men-linen"),
  GUEST_LOOKS.find((l) => l.slug === "weekend-classic"),
  GUEST_MEN_LOOKS.find((l) => l.slug === "men-city-coat"),
].filter((l): l is GuestLookWithPieces => Boolean(l));

type Step = "offer" | "camera" | "making" | "done";

/**
 * Try It Free on the landing pages. About half the time (while this month's free ones last, and once per browser)
 * it offers one free try-on on the visitor's own photo, taken with the camera or uploaded; otherwise, or on "No
 * thanks", it goes to the demo (/try) as before. The photo is only used for that one try-on and isn't saved.
 */
export function TryItFree({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  // Whether this browser may be offered it (asked once, when the page opens).
  const offerable = useRef(false);
  useEffect(() => {
    fetch("/api/guest-tryon", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ open: boolean }>) : { open: false }))
      .then((d) => (offerable.current = d.open))
      .catch(() => {});
  }, []);

  return (
    <>
      <a
        href="/try"
        onClick={(e) => {
          if (!offerable.current || Math.random() >= OFFER_CHANCE) return;
          e.preventDefault();
          offerable.current = false;
          setOpen(true);
        }}
        className={className}
      >
        Try It Free <ArrowRightIcon className="h-4 w-4" />
      </a>
      {open && createPortal(<SeeItOnYou onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SeeItOnYou({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>("offer");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [look, setLook] = useState<GuestLookWithPieces | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  // The photo's preview is let go when it changes or the window closes.
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  async function takeFile(file: Blob) {
    setError(null);
    try {
      const blob = await photoToJpeg(file, 0.88, 1536);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setStep("offer");
    } catch {
      setError("That photo couldn't be read. Try another one.");
    }
  }

  async function tryOn(chosen: GuestLookWithPieces) {
    if (!photo) return;
    setLook(chosen);
    setStep("making");
    setError(null);
    try {
      const pieces = await Promise.all(chosen.items.map(async (p) => photoToJpeg(await (await fetch(p.imageUrl)).blob(), 0.88, 1024)));
      const form = new FormData();
      form.append("photo", photo.blob, "photo.jpg");
      form.append("look", chosen.slug);
      form.append("garmentSheet", await garmentSheetJpeg(pieces), "pieces.jpg");
      const res = await fetch("/api/guest-tryon", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { image?: string; error?: string };
      if (!res.ok || !data.image) throw new Error(data.error ?? "Couldn't make the try-on right now. Please try again.");
      setResult(data.image);
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't make the try-on right now. Please try again.");
      setStep("offer");
    }
  }

  return (
    <Dialog
      label="Try it on you, free"
      onClose={() => step !== "making" && onClose()}
      className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-y-auto rounded-[24px] bg-white p-5 shadow-xl sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-flex rounded-full bg-[#d93a2b] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[1.6px] text-white">Free</span>
          <h2 className="mt-2 font-display text-[30px] leading-tight text-[#121821]">{step === "done" ? "That's you" : "Try it on you"}</h2>
        </div>
        {step !== "making" && (
          <button onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[20px] text-[#5d6874] hover:bg-[#f4f5f6]">
            ×
          </button>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void takeFile(file);
        }}
      />

      {step === "offer" && (
        <>
          <p className="mt-1 text-[14px] leading-relaxed text-[#4f5b66]">One free try-on, on your own photo.</p>
          {/* Your photo: empty until added (camera or upload). */}
          <div className="mt-4 flex items-center gap-3">
            <button
              onClick={() => fileInput.current?.click()}
              aria-label={photo ? "Change your photo" : "Add your photo"}
              className="relative flex h-28 w-[84px] shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-[14px] border-2 border-dashed border-[#121821]/20 bg-[#f6f7f8] text-[11.5px] font-semibold text-[#4f5b66]"
            >
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element -- the visitor's own photo, only in this page
                <img src={photo.url} alt="Your photo" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <>
                  <PlusIcon className="h-5 w-5" /> Add photo
                </>
              )}
            </button>
            <div className="flex min-w-0 flex-col gap-2">
              <button onClick={() => setStep("camera")} className={`${btnPrimary} justify-center`}>
                <CameraIcon className="h-4 w-4" /> Camera
              </button>
              <button onClick={() => fileInput.current?.click()} className={`${btnSecondary} justify-center`}>
                <PlusIcon className="h-4 w-4" /> Upload
              </button>
              <p className="text-[11.5px] leading-snug text-[#5d6874]">Head to toe works best. Not saved.</p>
            </div>
          </div>
          {error && <p role="alert" className="mt-3 rounded-[12px] bg-[#fbeceb] px-3 py-2 text-[12.5px] text-[#a1312a]">{error}</p>}
          <p className="mt-5 text-[13px] font-semibold text-[#121821]">{photo ? "Pick an outfit" : "Then pick an outfit"}</p>
          <ul className="mt-2 grid grid-cols-3 gap-2.5">
            {CHOICES.map((choice) => (
              <li key={choice.slug}>
                <button
                  onClick={() => (photo ? void tryOn(choice) : fileInput.current?.click())}
                  className="group block w-full text-left"
                >
                  <span className="grid aspect-square grid-cols-2 gap-0.5 overflow-hidden rounded-[12px] bg-[#f4f3f0] p-1 transition group-hover:-translate-y-0.5">
                    {choice.items.slice(0, 4).map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element -- a starter-closet piece
                      <img key={p.imageUrl} src={p.imageUrl} alt="" className="h-full w-full rounded-[6px] bg-white object-contain" />
                    ))}
                  </span>
                  <span className="mt-1 block truncate text-[12px] font-semibold text-[#121821]">{choice.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <Link href="/try" className="mt-4 self-center text-[13px] font-semibold text-[#121821] underline underline-offset-4">
            No thanks, see the demo
          </Link>
        </>
      )}

      {step === "camera" && (
        <CameraShot
          onShot={(blob) => void takeFile(blob)}
          onCancel={() => setStep("offer")}
          onFail={(message) => {
            setError(message);
            setStep("offer");
          }}
        />
      )}

      {step === "making" && (
        <div className="mt-6 flex flex-col items-center gap-4 py-8 text-center">
          <span aria-hidden className="h-10 w-10 animate-spin rounded-full border-[3px] border-[#121821]/15 border-t-[#121821]" />
          <p className="text-[14px] text-[#4f5b66]">Putting {look?.name.toLowerCase() ?? "the outfit"} on you… about 20 seconds.</p>
        </div>
      )}

      {step === "done" && result && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- made just now, kept only in this page */}
          <img src={result} alt={`You wearing ${look?.name ?? "the outfit"}`} className="mt-3 max-h-[56dvh] w-full rounded-[18px] bg-[#f1efeb] object-contain" />
          <p className="mt-3 text-[12px] text-[#5d6874]">Not saved. Create an account to keep it and try your own clothes.</p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link href="/login?create=1" className={btnPrimary}>
              Create Account <ArrowRightIcon className="h-4 w-4" />
            </Link>
            <a href={result} download="virm-try-on.jpg" className={btnSecondary}>
              Save picture
            </a>
          </div>
        </>
      )}

    </Dialog>
  );
}

/** The camera, with a 3-second countdown so there's time to step back for a head-to-toe photo. */
function CameraShot({ onShot, onCancel, onFail }: { onShot: (blob: Blob) => void; onCancel: () => void; onFail: (message: string) => void }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "user", width: { ideal: 1080 }, height: { ideal: 1440 } }, audio: false })
      .then((s) => {
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (video.current) video.current.srcObject = s;
      })
      .catch(() => onFail("Couldn't open the camera. You can upload a photo instead."));
    if (!navigator.mediaDevices) onFail("This browser can't open the camera here. You can upload a photo instead.");
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the camera opens once
  }, []);

  useEffect(() => {
    if (count === null) return;
    if (count === 0) {
      const v = video.current;
      if (!v || !v.videoWidth) return onFail("Couldn't take the photo. You can upload one instead.");
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d");
      // Saved the right way round (the preview is mirrored, like a mirror).
      ctx?.drawImage(v, 0, 0);
      canvas.toBlob((b) => (b ? onShot(b) : onFail("Couldn't take the photo. You can upload one instead.")), "image/jpeg", 0.9);
      return;
    }
    const t = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ticks once a second
  }, [count]);

  return (
    <div className="mt-3">
      <div className="relative aspect-[3/4] overflow-hidden rounded-[18px] bg-[#0b1520]">
        <video ref={video} autoPlay playsInline muted className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
        {count !== null && count > 0 && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 font-display text-[110px] leading-none text-white">{count}</span>
        )}
      </div>
      <p className="mt-2 text-[12px] text-[#5d6874]">Step back so your whole outfit is in view.</p>
      <div className="mt-3 flex items-center gap-3">
        <button onClick={() => setCount(3)} disabled={count !== null} className={`${btnPrimary} disabled:opacity-60`}>
          <CameraIcon className="h-4 w-4" /> Take photo
        </button>
        <button onClick={onCancel} className="text-[13px] font-semibold text-[#121821] underline underline-offset-4">
          Back
        </button>
      </div>
    </div>
  );
}
