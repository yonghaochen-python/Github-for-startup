"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "@/components/Icons";
import { useAuth } from "@/components/AuthProvider";

/**
 * "← My Style" at the top of the pages My Style opens (Planner, AI Stylist, Saved), to get back. During the guided
 * first steps it's "← Back" to the choice of Discover My Style or Explore My Wardrobe.
 */
export function BackToMyStyle({ className = "" }: { className?: string }) {
  const { user } = useAuth();
  const guiding = user?.onboarded === false;
  return (
    <Link
      href={guiding ? "/welcome?step=paths" : "/"}
      className={`-ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[13px] font-semibold text-[#4f5b66] hover:bg-black/5 hover:text-[#121821] ${className}`}
    >
      <ArrowLeftIcon className="h-4 w-4" /> {guiding ? "Back" : "My Style"}
    </Link>
  );
}
