"use client";

/**
 * Which way in a new person chose in the welcome steps (this browser tab only), so the app keeps guiding them on
 * that path: Explore My Wardrobe opens Studio's clothes finder even though the welcome steps aren't finished yet.
 */
const KEY = "virm-onboarding-path";

export type OnboardingPath = "style" | "wardrobe";

export function setOnboardingPath(path: OnboardingPath | null) {
  try {
    if (path) sessionStorage.setItem(KEY, path);
    else sessionStorage.removeItem(KEY);
  } catch {}
}

export function onboardingPath(): OnboardingPath | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v === "style" || v === "wardrobe" ? v : null;
  } catch {
    return null;
  }
}

/** The guided first steps are over (the clothes from their photo were reviewed): the server is told, once. */
export async function finishOnboarding(): Promise<void> {
  setOnboardingPath(null);
  await fetch("/api/me/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ done: true }) }).catch(() => {});
}
