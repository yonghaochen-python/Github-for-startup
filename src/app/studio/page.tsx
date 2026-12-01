"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { tryOnPicture } from "@/lib/aiPicture";
import { retryImage } from "@/lib/retryImage";
import { fetchWithRetry } from "@/lib/fetchRetry";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import type { ClothingItem, Outfit } from "@/components/OutfitCard";
import { withPiece } from "@/lib/outfitPieces";
import { SavedPhotoSetup, uploadSavedPhoto } from "@/components/SavedPhoto";
import { ShareArrowButton, ShareTray } from "@/components/ShareLooks";
import { SaveToggle } from "@/components/SaveToggle";
import { useToast } from "@/components/Toast";
import { CameraIcon, MirrorIcon, SparkleIcon } from "@/components/Icons";
import { AskChat } from "@/components/AskVirm";
import { askMirror, askOutfit, setAskMirror, setAskOutfit, WEAR_EVENT, WEAR_LOOK_EVENT } from "@/lib/askContext";
import { addTurns, askThread, setThreadFocus, threadForAi } from "@/lib/askThread";
import { isQuestion } from "@/lib/askIntent";
import { ErrorNote, PageShell, btnPrimary, btnSecondary, mirrorFrame } from "@/components/ui";
import { OutfitFlatLay } from "@/components/OutfitFlatLay";
import { MirrorPieces } from "@/components/MirrorPieces";
import { PersonPicture } from "@/components/PersonPicture";
import { OutfitPicks } from "@/components/OutfitPicks";
import { StyledLooks } from "@/components/StyledLooks";
import { styleLooks, type Look as StyledLook, type Piece as StylePiece } from "@/lib/stylingBrain";
import { leanFrom, leanWeight, type Lean } from "@/lib/styleLean";
import type { StyleChoices } from "@/lib/styleChoices";
import { ColorFilter, matchesColor, type ColorChoice } from "@/components/ClosetPicker";
import type { StyleProfile } from "@/lib/styleProfile";
import type { Swatch } from "@/lib/studioModules";
import { TRY_ON_CAVEAT, requestShopTryOn, requestTryOn, type TryOnResult } from "@/lib/tryOnClient";
import { LiveTryOn, type ShopPick } from "@/components/LiveTryOn";
import { CreditsLine, refreshCredits } from "@/components/Credits";
import { LIVE_SHOP_KEY, SHOP_OUTFIT_KEY, isRetiredDemo, shopPiece, type TrayItem } from "@/lib/shopCatalog";
import { readShopTryOns } from "@/lib/shopWishlist";
import { TRY_POST_KEY, type TryPostHandoff } from "@/lib/postRules";
import { Tips, useTourPending, type Tip } from "@/components/Tips";
import { Feedback } from "@/components/Feedback";
import { CLOSET_CHANGED_EVENT, ClosetView, PIECE_DRAG_TYPE, isOwned } from "@/components/closet/ClosetView";
import { createPortal } from "react-dom";
import { Dialog } from "@/components/Dialog";

const SAVE_SHARE_TIPS: Tip[] = [
  { target: '[data-tip="studio-save"] button', text: "Save this look." },
  { target: '[data-tip="studio-share"]', text: "Share with friends." },
];

/** New accounts' first walkthrough of the mirror (once per account; steps not on screen are skipped). */
const STUDIO_TIPS: Tip[] = [
  { target: '[data-tip="studio-mirror"]', text: "Your mirror." },
  { target: '[aria-label="How to try it on"]', text: "Your photo, or live camera." },
  { target: '[data-tip="studio-closet"]', text: "Tap to put on. Tap again to take off." },
  { target: '[data-tip="studio-mycloset"]', text: "Your closet." },
  { target: '[data-tip="studio-theme"]', text: "Get outfit ideas." },
  { target: '[data-tip="studio-tryon"]', text: "See it on you." },
  { target: '[aria-label^="Mirror mode: ask"]', text: "Ask your stylist." },
];

/** The closet tabs, in the order people dress. */

const TABS = [
  { value: "top", label: "Tops" },
  { value: "bottom", label: "Bottoms" },
  { value: "dress", label: "Dresses" },
  { value: "outerwear", label: "Outerwear" },
  { value: "shoes", label: "Shoes" },
  { value: "accessory", label: "Accessories" },
];

/** The Shopping catalog as Studio pieces (only pieces whose picture works for try-on). */

const MAX_THEME = 120;

const STATUS_STEPS = ["Getting your outfit ready…", "Creating your try-on…", "Usually takes 10–20 seconds…", "Almost done…"];

/** The outfit the pieces belong to on the server, once there is one. */
/** A finished look as it was on screen, for Undo. */
type Shown = { pieces: ClothingItem[]; look: Look; result: TryOnResult | null };
const UNDO_KEY = "virm-studio-undo";

type Look = { outfitId: string | null; occasion: string | null; isFavorite: boolean; tryOn: string | null; savedIds: string[] };

const EMPTY_LOOK: Look = { outfitId: null, occasion: null, isFavorite: false, tryOn: null, savedIds: [] };

/** The last Style it ideas (their outfit ids), so they're still the top picks on the next visit. */
const PICKS_KEY = "virm-studio-picks";
// The pieces on the mirror, kept for this browser tab, so a piece added from Shopping joins the look already here.
const LOOK_KEY = "virm-studio-look";
const EXPLORE_KEY = "virm-studio-explore";

const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

type Palette = { wear: Swatch[]; avoid: Swatch[] };

const lookFrom = (outfit: Outfit): Look => ({
  outfitId: outfit.id,
  occasion: outfit.occasion,
  isFavorite: outfit.isFavorite,
  tryOn: outfit.tryOn ?? null,
  savedIds: outfit.layers.flatMap((l) => l.items).map((i) => i.id),
});


/**
 * The Studio: the person's photo (or their try-on) on one side and their closet on the other. Type a theme to have
 * the stylist fill the look, or tap pieces to swap them in and out, then try it on and save it.
 */
export default function StudioPage() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const hasPhoto = Boolean(user?.photoVersion);
  // Arriving from Shopping (?shop=1): its picks are worn to start with and kept in a "Shop picks" tab.
  const fromShop = searchParams.get("shop") === "1";
  // Arriving from a Discover post's "Recreate with My Closet" (?post=1): the closet matches and the post's own pieces chosen.
  const [fromPost] = useState<TryPostHandoff | null>(() => {
    if (typeof window === "undefined" || searchParams.get("post") !== "1") return null;
    try {
      const kept = JSON.parse(sessionStorage.getItem(TRY_POST_KEY) ?? "null") as TryPostHandoff | null;
      return kept && Array.isArray(kept.closetIds) && Array.isArray(kept.theirs) ? kept : null;
    } catch {
      return null;
    }
  });
  // Photo (try-on on the saved photo) or Live (the camera mirror); either way it's the same look.
  const [mode, setModeState] = useState<"photo" | "live">(searchParams.get("mode") === "live" ? "live" : "photo");
  const [shopPicks, setShopPicks] = useState<ShopPick[]>([]);
  // The person's shopping try-ons (pieces added from other stores, kept on this device), after Your outfit.
  const [shopTryOns, setShopTryOns] = useState<ShopPick[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only storage, read after the first render
    setShopTryOns(readShopTryOns().filter((t) => t.category !== "outfit").map(shopPiece) as ShopPick[]);
  }, []);
  // The panel beside the mirror: your own closet, or the Shopping catalog (plus picks brought from Shopping).
  const [source, setSource] = useState<"closet" | "shop">(fromShop ? "shop" : "closet");
  // A photo try-on of a look with Shopping pieces: not a saved outfit, so it's kept here only, for those pieces.
  const [shopTry, setShopTry] = useState<{ key: string; result: TryOnResult } | null>(null);

  const [closet, setClosetState] = useState<ClothingItem[] | null>(null);
  // Closet pieces moved to Unowned: still wearable here, but never used for picks or styling.
  const [unownedCloset, setUnownedCloset] = useState<ClothingItem[]>([]);
  const setCloset = (all: ClothingItem[]) => {
    setClosetState(all.filter(isOwned));
    setUnownedCloset(all.filter((i) => !isOwned(i)));
  };
  // The colors from the AI Stylist profile (null without one; undefined while loading). Read only, never generated.
  const [palette, setPalette] = useState<Palette | null | undefined>(undefined);
  // Their whole profile and their own ♥ / ✕ choices, as a lean for the free picks (null: nothing to lean on).
  const [lean, setLean] = useState<Lean | null>(null);
  useEffect(() => {
    Promise.all([
      fetch("/api/studio").then(async (res) => (res.ok ? ((await res.json()) as { profile?: StyleProfile; colors?: Palette }) : undefined)),
      fetch("/api/me/style-choices")
        .then(async (res) => (res.ok ? ((await res.json()) as StyleChoices) : null))
        .catch(() => null),
    ])
      .then(([studio, choices]) => {
        setLean(leanFrom(studio?.profile, choices));
        // Their colors with their own ♥ / ✕ applied (worked out on the server; theirs always win).
        const colors = studio?.colors;
        setPalette(colors && (colors.wear.length || colors.avoid.length) ? colors : null);
      })
      .catch(() => setPalette(null));
  }, []);
  // Style this piece: looks built around one piece (made on the device, free). The piece stays locked in the look
  // while the others change, until they close the looks or unlock it.
  const [styled, setStyled] = useState<{ piece: ClothingItem; looks: StyledLook[]; seen: string[] } | null>(null);
  const lockedId = styled?.piece.id ?? null;
  // The conversation knows the piece being styled around (the ✦ chat and the Ask Virm line both use it).
  useEffect(() => {
    setThreadFocus(styled ? { id: styled.piece.id, name: styled.piece.description.split(/[,;(]/)[0].trim() } : null);
  }, [styled]);
  // "Explore": ideas that leave their profile out, for something different (remembered on this device).
  const [explore, setExploreState] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(EXPLORE_KEY) === "1";
    } catch {
      return false;
    }
  });
  // Free picks from the styling brain (on the device): three looks in different directions, each with a name and a
  // line. Explore leaves their profile out. Shown before (exclude) are skipped, for new ones each time.
  const picksFor = (items: ClothingItem[], exploring = explore, exclude: string[] = []): Outfit[] =>
    styleLooks(items as StylePiece[], { weight: exploring || !lean ? undefined : (leanWeight(lean) as (p: StylePiece) => number), exclude }).map((l) => ({
      id: `pick-${l.key}`,
      rationale: l.line,
      isFavorite: false,
      occasion: l.name,
      layers: l.items.map((i) => ({ role: i.layeringRole, items: [i as ClothingItem] })),
    }));
  // The closet couldn't load (a connection hiccup): say so with Try again, never show it as empty.
  const [closetFailed, setClosetFailed] = useState(false);

  function loadCloset(stale: () => boolean = () => false) {
    setClosetFailed(false);
    fetchWithRetry("/api/closet/items?all=1")
      .then(async (res) => {
        if (!res.ok) throw new Error("closet");
        return ((await res.json()) as { items?: ClothingItem[] }).items ?? [];
      })
      .then((items) => !stale() && setCloset(items))
      .catch(() => !stale() && setClosetFailed(true));
  }

  // New pieces finished their clean-up (maybe after the closet panel closed): show the cleaned-up pictures.
  useEffect(() => {
    const reload = () => loadCloset();
    window.addEventListener(CLOSET_CHANGED_EVENT, reload);
    return () => window.removeEventListener(CLOSET_CHANGED_EVENT, reload);
  }, []);

  // Try again by itself when the connection comes back.
  useEffect(() => {
    if (!closetFailed) return;
    const retry = () => loadCloset();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [closetFailed]);
  const [pieces, setPieces] = useState<ClothingItem[]>([]);
  const [look, setLook] = useState<Look>(EMPTY_LOOK);
  // Which look to start from: the one asked for, else the latest try-on.
  // A look sent from the AI Stylist (?items=id,id,…): those closet pieces are worn to start with.
  const [startItems] = useState(() =>
    fromPost ? fromPost.closetIds.filter((id) => typeof id === "string").slice(0, 8) : fromShop ? [] : (searchParams.get("items") ?? "").split(",").filter(Boolean).slice(0, 8)
  );
  const [startId] = useState(() => (fromShop || fromPost || startItems.length ? null : searchParams.get("outfit") || user?.look?.outfitId || null));
  const [loadingLook, setLoadingLook] = useState(Boolean(startId));
  const [tab, setTab] = useState(TABS[0].value);
  // The mirror piece being replaced (the next closet or Shop tap takes its place).
  const [replacing, setReplacing] = useState<string | null>(null);
  const [colorFilter, setColorFilter] = useState<ColorChoice>(null);
  // My Closet: a sheet over the mirror (from the bottom on phones, the side on computers), opened by the My Closet
  // button; ?closet=1 (the old /closet address) opens it, and ?add=1 opens Add clothes too.
  // Phones show the closet right on the page (Outfit | Closet under the mirror); the sheet is for computers (Manage).
  const isPhone = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const [closetOpen, setClosetOpen] = useState(() => searchParams.get("closet") === "1" && !isPhone());
  // Add clothes opens as the closet appears (?add=1, or "Add clothes" / "＋ Add" pressed); read once when it appears.
  const [addOnOpen, setAddOnOpen] = useState(() => searchParams.get("add") === "1" || searchParams.get("add") === "photo");
  // ?add=photo (welcome steps, Explore My Wardrobe): Add clothes finds the pieces in their own saved Studio photo.
  const [addFromPhoto] = useState(() => searchParams.get("add") === "photo");
  // Read once: taken out of the address right away, so a reload never finds the clothes (a paid AI call) again.
  useEffect(() => {
    if (!addFromPhoto) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("add");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [addFromPhoto]);
  // Computers: photos dropped on the closet panel (My Closet opens with Add clothes reading them).
  const [dropFiles, setDropFiles] = useState<File[] | undefined>(undefined);
  const [filesOver, setFilesOver] = useState(false);
  // Computers: a piece being dragged over the mirror.
  const [pieceOver, setPieceOver] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const swipeFrom = useRef<number | null>(null);
  // Phones: what shows under the mirror. Outfit = the picks and Try On; Closet = My Closet, right on the page.
  // Mirror mode: the mirror full screen with the stylist chat over it (no closet or outfit panels).
  const [mirrorMode, setMirrorMode] = useState(false);
  // New accounts' first two steps in the mirror, each with a button that does it right away.
  const photoTip: Tip[] = [
    {
      // The photo setup in the mirror, or (with no photo, showing outfits only) the "Add a photo" button.
      target: '[data-tip="studio-addphoto"], [data-tip="studio-addphoto-button"]',
      text: "First, a photo of you. Let's add one now ^-^",
      action: {
        label: "Add photo",
        run: () => {
          const choose = document.querySelector('[data-tip="studio-addphoto"] button[aria-label^="Choose a full-body photo"]') as HTMLButtonElement | null;
          if (choose) choose.click();
          else setAddingPhoto(true);
        },
      },
    },
  ];
  const clothesTip: Tip[] = [
    {
      // Shown when they open their (empty) closet themselves: on its Add button.
      target: '[data-tip="closet-add"]',
      text: "Your closet. Let's add one now ^-^",
      action: {
        label: "Add clothes",
        run: () => (document.querySelector('[data-tip="closet-add"]') as HTMLButtonElement | null)?.click(),
      },
    },
  ];
  // Save and Share's walkthrough waits until the mirror's own has been seen.
  const studioTourPending = useTourPending("studio");
  const [phonePanel, setPhonePanel] = useState<"outfit" | "closet">(() => (searchParams.get("closet") === "1" && isPhone() ? "closet" : "outfit"));
  useEffect(() => {
    if (!addOnOpen || !(closetOpen || phonePanel === "closet")) return;
    const t = setTimeout(() => {
      setAddOnOpen(false);
      setDropFiles(undefined);
    }, 0);
    return () => clearTimeout(t);
  }, [addOnOpen, closetOpen, phonePanel]);
  // Escape closes it (unless a piece's window or Add clothes is open on top: those close first).
  useEffect(() => {
    if (!closetOpen) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".z-50")) setClosetOpen(false);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [closetOpen]);
  // Phones: the Your outfit drawer (what's on the mirror, and quick picks from the closet and Shopping).
  const [drawer, setDrawer] = useState(false);
  // Escape closes the drawer.
  useEffect(() => {
    if (!drawer) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setDrawer(false);
      setReplacing(null);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [drawer]);
  const closetRef = useRef<HTMLElement | null>(null);

  // Arriving from My Style's Style it (?theme=…&run=1): the theme typed there, styled once (they pressed Style it).
  const [theme, setTheme] = useState(() => (searchParams.get("theme") ?? "").slice(0, 120));
  const styleOnArrival = useRef(searchParams.get("run") === "1" && Boolean(searchParams.get("theme")?.trim()));
  const [styling, setStyling] = useState(false);
  const [ideas, setIdeas] = useState<Outfit[]>([]);
  // The ideas came from a search made before (same search, same closet): shown free, with New ideas to ask again.
  const [ideasSaved, setIdeasSaved] = useState(false);
  // The theme those ideas were made for (their title); each idea has its own name.
  const [ideasTheme, setIdeasTheme] = useState<string | null>(null);
  // A question asked on the "Ask Virm…" line: the answer, and its outfits as cards (closet pieces).
  const [asked, setAsked] = useState<{ question: string; reply: string; outfits: Outfit[] } | null>(null);
  // When there are no Style it ideas: three free outfits from the closet, shown as the top picks.
  const [shuffled, setShuffled] = useState<Outfit[]>([]);

  const [liveProvider, setLiveProvider] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [trying, setTrying] = useState(false);
  const [statusIndex, setStatusIndex] = useState(0);
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [changingPhoto, setChangingPhoto] = useState(searchParams.get("change") === "1");
  // No full-body photo: Studio shows the outfit itself; the photo setup opens only if they ask to try it on.
  const [addingPhoto, setAddingPhoto] = useState(false);
  const outfitOnly = !hasPhoto && !addingPhoto && !changingPhoto;
  /** A photo chosen in the photo step but not saved yet; Try On saves it first. */
  const [chosenPhoto, setChosenPhoto] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Arriving from a "Try On" button (?start=1) starts the try-on right away; a refresh or Back does not.
  const autoStart = useRef(searchParams.get("start") === "1");
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const pieceIds = useMemo(() => new Set(pieces.map((p) => p.id)), [pieces]);
  const changed = look.outfitId === null || pieces.length !== look.savedIds.length || look.savedIds.some((id) => !pieceIds.has(id));

  // Undo: the finished looks shown before this one (pieces, outfit and picture), newest last.
  // Kept for this browser tab, so a reload or a trip to another page doesn't lose it. Pictures aren't kept here:
  // each outfit's try-on is stored with the outfit, so a look comes back with its picture from there.
  const [history, setHistoryState] = useState<Shown[]>([]);
  useEffect(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(UNDO_KEY) ?? "[]") as Shown[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only storage, read after the first render
      if (Array.isArray(kept)) setHistoryState(kept);
    } catch {}
  }, []);
  function setHistory(update: (list: Shown[]) => Shown[]) {
    setHistoryState((list) => {
      const next = update(list);
      try {
        sessionStorage.setItem(UNDO_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  const shownRef = useRef<Shown | null>(null);
  useEffect(() => {
    if (!changed && look.outfitId) shownRef.current = { pieces, look, result };
  }, [changed, look, pieces, result]);

  /** A look for the Undo list: its picture is the outfit's stored try-on, so the large in-page picture isn't kept. */
  const slim = (shown: Shown): Shown => ({
    pieces: shown.pieces,
    look: { ...shown.look, tryOn: shown.look.tryOn ?? (shown.result?.imageDataUrl ? `r${shown.result.imageDataUrl.length}` : null) },
    result: null,
  });

  /** Adds a look to the Undo list (not twice in a row), keeping the last 20. */
  function pushShown(shown: Shown) {
    setHistory((list) => (list[list.length - 1]?.look.outfitId === shown.look.outfitId ? list : [...list.slice(-19), slim(shown)]));
  }

  /** Remembers the look on screen before moving to another one (unless it's the same outfit). */
  function rememberShown(nextOutfitId: string | null) {
    const shown = shownRef.current;
    if (shown?.look.outfitId && shown.look.outfitId !== nextOutfitId) pushShown(shown);
  }

  // Steps that would show the look already on screen are skipped (e.g. after a reload opened that same look).
  const undoSteps = history.filter((h) => h.look.outfitId !== look.outfitId || changed);

  /** Back to the previous look, with its picture (already made, so free). */
  function undo() {
    const previous = undoSteps[undoSteps.length - 1];
    if (!previous) return;
    setHistory((list) => list.slice(0, list.lastIndexOf(previous)));
    shownRef.current = previous;
    setPieces(previous.pieces);
    setLook(previous.look);
    setResult(previous.result);
  }

  function showOutfit(outfit: Outfit) {
    rememberShown(outfit.id);
    setPieces(outfit.layers.flatMap((l) => l.items));
    setLook(lookFrom(outfit));
    setResult(null);
  }

  // The top picks once the closet is in: last visit's Style it ideas if they're all still there, else free ones.
  useEffect(() => {
    if (!closet || palette === undefined || ideas.length || shuffled.length) return;
    let ignore = false;
    let ids: string[] = [];
    try {
      // ?fresh=1 (the closet has grown): new free picks from the whole closet, not last visit's.
      ids = searchParams.get("fresh") === "1" ? [] : JSON.parse(localStorage.getItem(PICKS_KEY) ?? "[]");
    } catch {}
    Promise.all(
      (Array.isArray(ids) ? ids.slice(0, 3) : []).map((id) =>
        fetch(`/api/outfits/${encodeURIComponent(String(id))}`).then(async (res) => (res.ok ? ((await res.json()) as { outfit: Outfit }).outfit : null))
      )
    )
      .catch((): (Outfit | null)[] => [])
      .then((found: (Outfit | null)[]) => {
        if (ignore) return;
        const kept: Outfit[] = found.filter((o): o is Outfit => Boolean(o));
        if (kept.length && kept.length === ids.length) setIdeas(kept);
        else setShuffled(picksFor(closet));
      });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the closet (and the profile's colors) first load
  }, [closet, palette]);

  // The closet, the try-on settings, and the starting look.
  useEffect(() => {
    let ignore = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the closet once per visit
    loadCloset(() => ignore);
    fetchWithRetry("/api/config")
      .then((res) => (res.ok ? (res.json() as Promise<{ tryOnLive?: boolean }>) : null))
      .then((data) => !ignore && data && setLiveProvider(Boolean(data.tryOnLive)))
      .catch(() => {})
      .finally(() => !ignore && setConfigLoaded(true));
    if (startId) {
      fetch(`/api/outfits/${startId}`)
        .then(async (res) => (res.ok ? ((await res.json()) as { outfit: Outfit }).outfit : null))
        .then((outfit) => {
          if (!ignore && outfit) showOutfit(outfit);
        })
        .catch(() => {})
        .finally(() => !ignore && setLoadingLook(false));
    }
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per visit
  }, []);

  // Wear that look once the closet has loaded.
  const wornStart = useRef(false);
  useEffect(() => {
    if (wornStart.current || !closet || !startItems.length) return;
    wornStart.current = true;
    const chosen = startItems.flatMap((id) => closet.find((item) => item.id === id) ?? []);
    // A post's own pieces (already worn) stay on; the closet pieces join them.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- applied once, after the closet loads
    if (chosen.length) setPieces((worn) => chosen.reduce<ClothingItem[]>((all, piece) => withPiece(all, piece), fromPost ? worn : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fromPost is read once
  }, [closet, startItems]);

  // Shopping's "Your outfit" (kept on this device) is listed first in the Shop panel on every visit. Arriving from
  // Shopping (?shop=1), the pieces sent over are also worn to start with.
  // The look kept from this tab's last visit, read once (before anything on this visit replaces it).
  const [keptLook] = useState<ClothingItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const kept = JSON.parse(sessionStorage.getItem(LOOK_KEY) ?? "[]");
      return Array.isArray(kept) ? kept.filter((p) => p && typeof p.id === "string" && typeof p.imageUrl === "string") : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(LOOK_KEY, JSON.stringify(pieces));
    } catch {}
  }, [pieces]);

  useEffect(() => {
    let outfit: ShopPick[] = [];
    let sent: ShopPick[] = [];
    try {
      const kept = JSON.parse(localStorage.getItem(SHOP_OUTFIT_KEY) ?? "[]") as TrayItem[];
      if (Array.isArray(kept)) outfit = kept.filter((x) => x && typeof x.key === "string" && typeof x.imageUrl === "string" && !isRetiredDemo(x.key)).map(shopPiece);
    } catch {}
    if (fromShop) {
      try {
        const picks = JSON.parse(sessionStorage.getItem(LIVE_SHOP_KEY) ?? "[]") as ShopPick[];
        if (Array.isArray(picks)) sent = picks.filter((p) => !isRetiredDemo(p.id));
      } catch {}
    }
    // A post's own pieces: worn to start with, and kept in the Shop panel to swap back in.
    if (fromPost) {
      sent = fromPost.theirs
        .filter((t) => t && typeof t.imageUrl === "string" && t.imageUrl.startsWith("/uploads/"))
        .slice(0, 8)
        .map((t, i) => ({ id: `shop-post-${i}-${t.imageUrl.slice(-12)}`, imageUrl: t.imageUrl, category: t.category, description: t.name, layeringRole: t.role as ClothingItem["layeringRole"] }));
    }
    const all = [...outfit, ...sent.filter((p) => !outfit.some((o) => o.id === p.id))];
    /* eslint-disable react-hooks/set-state-in-effect -- browser-only storage, read after the first render */
    setShopPicks(all);
    if (sent.length) {
      // "Add to Studio" (?add=1): the piece joins the look that was here (taking its kind's place). Otherwise wear one
      // of each kind to start (the first picked); the others are a tap away in "Your outfit".
      const start = searchParams.get("add") === "1" ? keptLook : [];
      setPieces([...sent].reverse().reduce<ClothingItem[]>((worn, piece) => withPiece(worn, piece), start));
    }
    if (all.length) setTab("picks");
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit
  }, []);

  function setMode(next: "photo" | "live") {
    setModeState(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "live") params.set("mode", "live");
    else params.delete("mode");
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
  }

  const hasShopPieces = pieces.some((p) => p.id.startsWith("shop-"));
  const piecesKey = pieces.map((p) => p.id).join(",");

  // Step through friendly status messages while the image is being generated.
  useEffect(() => {
    if (!trying) return;
    const timer = setInterval(() => setStatusIndex((i) => Math.min(i + 1, STATUS_STEPS.length - 1)), 4500);
    return () => clearInterval(timer);
  }, [trying]);

  function pick(item: ClothingItem) {
    const out = replacing;
    setReplacing(null);
    // A replacement is one tap: the drawer closes so the change shows in the mirror.
    if (out) setDrawer(false);
    setPieces((current) => {
      // Replacing: the chosen piece takes the old one's place (whatever its kind).
      const next =
        out && out !== item.id
          ? withPiece(current.filter((p) => p.id !== out), item)
          : current.some((p) => p.id === item.id)
            ? current.filter((p) => p.id !== item.id)
            : withPiece(current, item);
      // The piece being styled around stays: a change that would take it off isn't made.
      return lockedId && current.some((p) => p.id === lockedId) && !next.some((p) => p.id === lockedId) ? current : next;
    });
    setResult(null);
  }

  /** The closet to style from (plus the piece itself, when it's from Shopping). */
  const stylePool = (piece: ClothingItem): StylePiece[] => [...(closet ?? []), ...((closet ?? []).some((c) => c.id === piece.id) ? [] : [piece])] as StylePiece[];
  const styleWeight = () => (lean && !explore ? (leanWeight(lean) as (p: StylePiece) => number) : undefined);

  /** Style this (the hanger): a few looks around this piece, in different directions (on the device, free). */
  function styleAround(piece: ClothingItem) {
    if (!closet) return;
    const looks = styleLooks(stylePool(piece), { lockedId: piece.id, weight: styleWeight() });
    setStyled({ piece, looks, seen: looks.map((l) => l.key) });
    requestAnimationFrame(() => document.querySelector('[aria-label^="Styled around"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  /** Another direction: new looks around the same piece (none of the ones shown before, until they run out). */
  function anotherDirection() {
    if (!styled) return;
    let looks = styleLooks(stylePool(styled.piece), { lockedId: styled.piece.id, weight: styleWeight(), exclude: styled.seen });
    let seen = [...styled.seen, ...looks.map((l) => l.key)];
    if (!looks.length) {
      looks = styleLooks(stylePool(styled.piece), { lockedId: styled.piece.id, weight: styleWeight() });
      seen = looks.map((l) => l.key);
    }
    setStyled({ piece: styled.piece, looks, seen });
  }

  /** Wears one of the looks on the mirror (its pieces can then be swapped, the locked one stays). */
  function wearLook(styledLook: StyledLook) {
    rememberShown(null);
    setPieces(styledLook.items as ClothingItem[]);
    setLook(EMPTY_LOOK);
    setResult(null);
    showMirror();
  }

  /** Replace from the mirror: opens the closet (or Shop) at that piece's kind; the next piece tapped takes its place. */
  /** Takes one piece out of the look (✕ on the piece, or Remove): never read as part of a pending replace. */
  function removePiece(piece: ClothingItem) {
    if (piece.id === lockedId) return;
    setReplacing(null);
    setPieces((current) => current.filter((p) => p.id !== piece.id));
  }

  /** Phones: closing the closet drawer without picking also cancels a pending replace. */
  function closeDrawer() {
    setDrawer(false);
    setReplacing(null);
  }

  function startReplace(piece: ClothingItem) {
    setReplacing(piece.id);
    setSource(isShopPiece(piece) ? "shop" : "closet");
    setTab(piece.category);
    setDrawer(true);
    requestAnimationFrame(() => closetRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  /** Makes sure the server has an outfit with exactly these pieces, and returns its id. */
  async function saveOutfit(): Promise<string> {
    if (!changed && look.outfitId) return look.outfitId;
    const itemIds = pieces.map((p) => p.id);
    // A new combination is always a new outfit: the one before keeps its pieces and try-on, so Undo (and sharing
    // both as A and B) can go back to it. A saved look is never changed from here.
    const res = await fetch("/api/outfits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemIds, occasion: look.occasion ?? undefined }),
    });
    const data = (await res.json().catch(() => ({}))) as { outfit?: Outfit; error?: string };
    if (!res.ok || !data.outfit) throw new Error(data.error ?? "Couldn't save this outfit right now.");
    const saved = data.outfit;
    setLook(lookFrom(saved));
    setIdeas((list) => list.map((o) => (o.id === saved.id ? saved : o)));
    return saved.id;
  }

  /** Brings the picture into view (on phones it sits above the Try On button), so the change is seen as it happens. */
  function showMirror() {
    const el = mirrorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const navBottom = 84;
    if (r.top >= navBottom && r.bottom <= window.innerHeight) return;
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - navBottom), behavior: "smooth" });
  }

  /** After a new photo is saved, the old try-ons (made from the old photo) stop showing until the next Try On. */
  function photoSaved() {
    setChangingPhoto(false);
    setChosenPhoto(null);
    setResult(null);
    setLook((l) => ({ ...l, tryOn: null }));
  }

  /** Runs the try-on. A picture already made of this photo and these pieces comes back free unless fresh is asked for. */
  async function tryOn(fresh = false) {
    if (pieces.length === 0 || (!hasPhoto && !chosenPhoto) || trying) return;
    setError(null);
    setStatusIndex(0);
    setTrying(true);
    try {
      // A photo picked but not saved yet is the one they mean: save it, then dress it.
      if (chosenPhoto && (changingPhoto || !hasPhoto)) {
        await uploadSavedPhoto(chosenPhoto);
        await refreshUser();
        photoSaved();
      } else if (changingPhoto) {
        setChangingPhoto(false);
      }
      requestAnimationFrame(showMirror);
      if (hasShopPieces) {
        setStatusIndex(1);
        const result = await requestShopTryOn(
          pieces.map((p) => ({ imageUrl: tryOnPicture(p as ClothingItem & { plainUrl?: string | null; enhancedUrl?: string | null }), description: p.description, color: (p as ShopPick).color, layeringRole: p.layeringRole }))
        );
        setShopTry({ key: piecesKey, result });
        return;
      }
      const before = shownRef.current;
      const outfitId = await saveOutfit();
      setStatusIndex(1);
      setResult(await requestTryOn(outfitId, pieces, liveProvider, fresh));
      if (before?.look.outfitId && before.look.outfitId !== outfitId) pushShown(before);
      // The new picture is now this look's try-on and the person's current look across the app.
      refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't run the try-on right now.");
    } finally {
      setTrying(false);
      refreshCredits();
    }
  }

  // One click on "Try On" elsewhere is enough: once the look, settings and photo are ready, generate.
  useEffect(() => {
    if (!autoStart.current || loadingLook || !configLoaded || !hasPhoto || pieces.length === 0) return;
    autoStart.current = false;
    router.replace(`${pathname}?outfit=${look.outfitId ?? ""}`, { scroll: false });
    tryOn();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once when everything it needs is ready
  }, [loadingLook, configLoaded, hasPhoto, pieces.length]);

  async function toggleSaved() {
    if (pieces.length === 0) return;
    setSaving(true);
    setError(null);
    try {
      const outfitId = await saveOutfit();
      const isFavorite = changed ? true : !look.isFavorite;
      const res = await fetch(`/api/outfits/${outfitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isFavorite }),
      });
      if (!res.ok) throw new Error();
      setLook((l) => ({ ...l, isFavorite }));
      showToast(isFavorite ? "Saved" : "Unsaved");
    } catch {
      setError("Couldn't update this look. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function styleTheme(e?: React.FormEvent, fresh = false, chosen?: string) {
    e?.preventDefault();
    if (styling) return;
    const typed = (chosen ?? theme).trim();
    // Nothing typed: three new free picks from the closet, made on the device (instant, unlimited).
    if (!typed && !fresh) return shuffle();
    // A question: Ask Virm answers (with outfits when that's the answer). Counted as an Ask Virm question.
    if (typed && !fresh && isQuestion(typed)) return askLine(typed);
    setError(null);
    setStyling(true);
    try {
      const res = await fetch("/api/outfits/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: typed || undefined, occasion: typed ? undefined : "Everyday", fresh, explore }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; outfits?: Outfit[]; saved?: boolean };
      if (!res.ok || !data.outfits?.length) throw new Error(data.error ?? "Couldn't style that right now.");
      setIdeasSaved(Boolean(data.saved));
      setIdeasTheme(typed || ideasTheme || "Everyday");
      // The chat knows what was searched and shown, for a follow-up there.
      addTurns(
        { role: "user", text: typed || "Everyday outfits" },
        {
          role: "assistant",
          text: `Three looks for ${typed || "every day"}.`,
          outfits: data.outfits.map((o) => ({ name: o.occasion ?? "", line: o.rationale, itemIds: o.layers.flatMap((l) => l.items.map((i) => i.id)) })),
        }
      );
      setAsked(null);
      setStyled(null);
      setIdeas(data.outfits);
      try {
        localStorage.setItem(PICKS_KEY, JSON.stringify(data.outfits.slice(0, 3).map((o) => o.id)));
      } catch {}
      document.querySelector('[aria-label="Top picks"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't style that right now.");
    } finally {
      setStyling(false);
    }
  }

  /** ✦ For you / Explore: new free picks in that way right away (free, on the device); Style it follows it too. */
  function setExplore(exploring: boolean) {
    setExploreState(exploring);
    try {
      localStorage.setItem(EXPLORE_KEY, exploring ? "1" : "0");
    } catch {}
    shuffle(exploring);
  }

  /** A question on the "Ask Virm…" line: the stylist's answer, and its outfits as cards to wear. */
  async function askLine(question: string) {
    setError(null);
    setStyling(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The whole conversation so far (shared with the ✦ chat), and the piece being styled around.
        body: JSON.stringify({
          turns: threadForAi([...askThread().turns, { role: "user", text: question.slice(0, 500) }]),
          outfit: askOutfit(),
          mirror: askMirror(),
          focus: lockedId ?? undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string; outfits?: { name: string; line: string; itemIds: string[] }[]; error?: string };
      if (!res.ok || !data.reply) throw new Error(data.error ?? "Couldn't answer right now. Please try again.");
      const byId = new Map((closet ?? []).map((c) => [c.id, c]));
      const outfits: Outfit[] = (data.outfits ?? []).flatMap((o) => {
        const items = o.itemIds.flatMap((id) => byId.get(id) ?? []);
        return items.length >= 2
          ? [{ id: `ask-${items.map((i) => i.id).join(",")}`, rationale: o.line, isFavorite: false, occasion: o.name, layers: items.map((i) => ({ role: i.layeringRole, items: [i] })) }]
          : [];
      });
      addTurns(
        { role: "user", text: question.slice(0, 500) },
        { role: "assistant", text: data.reply, outfits: outfits.map((o) => ({ name: o.occasion ?? "", line: o.rationale, itemIds: o.layers.flatMap((l) => l.items.map((i) => i.id)) })) }
      );
      // A question about the piece being styled keeps it locked; otherwise the answer takes the picks' place.
      if (!lockedId) setStyled(null);
      setAsked({ question, reply: data.reply, outfits });
      requestAnimationFrame(() => document.querySelector('[aria-label="Top picks"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't answer right now. Please try again.");
    } finally {
      setStyling(false);
    }
  }

  /** Style it with no theme: three new free picks from the closet, made on the device (instant, unlimited). */
  function shuffle(exploring = explore) {
    if (!closet?.length) return setError("Add a few pieces to your closet first.");
    // New looks, not the ones on show (when exploring or not, the same rule).
    const fresh = picksFor(closet, exploring, shuffled.map((o) => o.id.slice(5)));
    // A small closet runs out of new ones: start again from all of them.
    const next = fresh.length ? fresh : picksFor(closet, exploring);
    if (!next.length) return setError("Add a few more pieces to make outfits.");
    setError(null);
    setIdeas([]);
    setAsked(null);
    setShuffled(next);
    try {
      localStorage.removeItem(PICKS_KEY);
    } catch {}
    requestAnimationFrame(() => document.querySelector('[aria-label="Top picks"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  // From My Style: run the Style it they pressed there, once (the address is cleaned so a reload doesn't run it again).
  useEffect(() => {
    if (!styleOnArrival.current) return;
    styleOnArrival.current = false;
    const t = setTimeout(() => {
      void styleTheme(undefined, false, theme);
      router.replace(pathname, { scroll: false });
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  function startOver() {
    setLastPicture(null);
    rememberShown(null);
    setStyled(null);
    setPieces([]);
    setLook(EMPTY_LOOK);
    setResult(null);
  }

  const tabs = source === "shop" && shopPicks.length ? [{ value: "picks", label: "Your outfit" }, ...TABS] : TABS;
  const activeTab = tabs.some((t) => t.value === tab) ? tab : tabs[0].value;
  // A new kind of piece (or Shop) starts unfiltered.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the color filter when the tab changes
    setColorFilter(null);
  }, [activeTab, source]);
  const isShopPiece = (p: ClothingItem) => p.id.startsWith("shop-");
  const tabItems: ClothingItem[] =
    source === "shop"
      ? activeTab === "picks"
        ? shopPicks
        : // Your outfit's pieces of this kind first, then the rest of your shopping try-ons.
          [...shopPicks.filter((p) => p.category === activeTab), ...shopTryOns.filter((c) => c.category === activeTab && !shopPicks.some((p) => p.id === c.id))]
      : (closet ?? []).filter((item) => item.category === activeTab && matchesColor(item, colorFilter, palette));
  // The color filter offers only the families this kind of piece comes in.
  const kindItems = source === "closet" ? (closet ?? []).filter((item) => item.category === activeTab) : [];
  const countIn = (value: string) =>
    source === "shop"
      ? value === "picks"
        ? pieces.filter((p) => shopPicks.some((s) => s.id === p.id)).length
        : pieces.filter((p) => isShopPiece(p) && p.category === value).length
      : pieces.filter((p) => !isShopPiece(p) && p.category === value).length;
  const shopShown = hasShopPieces && shopTry?.key === piecesKey ? shopTry.result : null;

  // What the big picture shows: a fresh try-on, this look's saved try-on, or the person's own photo.
  const picture = hasShopPieces
    ? (shopShown?.imageDataUrl ?? null)
    : !changed && result?.imageDataUrl
      ? result.imageDataUrl
      : !changed && look.tryOn && look.outfitId
        ? `/api/outfits/${look.outfitId}/try-on/image?v=${look.tryOn}`
        : null;
  // The last try-on picture shown: kept on screen (faded) while the look is being changed, instead of jumping back to
  // the plain photo. Cleared with a new photo or Start over.
  const [lastPicture, setLastPicture] = useState<string | null>(null);
  useEffect(() => {
    if (picture) setLastPicture(picture);
  }, [picture]);
  const stalePicture = !picture && changed && pieces.length > 0 && hasPhoto && !trying ? lastPicture : null;

  // A piece added or taken away: if this exact combination was tried on before, show that picture again (free).
  const checkedCombos = useRef(new Set<string>());
  useEffect(() => {
    if (!changed || !hasPhoto || trying || hasShopPieces || pieces.length === 0 || mode !== "photo") return;
    if (checkedCombos.current.has(piecesKey)) return;
    const timer = setTimeout(async () => {
      checkedCombos.current.add(piecesKey);
      const res = await fetch("/api/closet/tryon-remembered", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pieceIds: pieces.map((p) => p.id) }),
      }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { remembered?: boolean } | null;
      // Remembered pictures are shown again without the AI and without a credit.
      if (data?.remembered) tryOn();
    }, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the combination changes
  }, [piecesKey, changed, hasPhoto, mode]);

  // The try-on on show right now (made in this visit), for its Good / Bad feedback.
  const shownTryOnId = !picture ? undefined : hasShopPieces ? shopShown?.requestId : !changed ? result?.requestId : undefined;

  // Save, Share and Undo: on the photo on wider screens, in a row under it on phones (so they never cover the face).
  const mirrorActions = (
    <>
      {pieces.length > 0 && !hasShopPieces && (
        <span data-tip="studio-save" className="contents">
          <SaveToggle
            saved={!changed && look.isFavorite}
            busy={saving}
            onToggle={toggleSaved}
            className={`h-11 w-11 ${!changed && look.isFavorite ? "" : "!bg-white/90 !shadow-sm hover:!bg-white"}`}
          />
        </span>
      )}
      {picture && look.outfitId && (
        <ShareArrowButton
          data-tip="studio-share"
          look={{
            id: look.outfitId,
            v: look.tryOn ?? String(result?.imageDataUrl?.length ?? 1),
            label: look.occasion?.trim() || `${pieces.length}-piece look`,
          }}
        />
      )}
      <button
        onClick={undo}
        disabled={undoSteps.length === 0}
        aria-label="Undo: back to the previous outfit"
        title={undoSteps.length ? "Back to the previous outfit" : "Nothing to undo yet"}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#121821] shadow-sm hover:bg-white disabled:opacity-40 disabled:hover:bg-white/90"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      </button>
    </>
  );

  // On wider screens the picks sit beside the photo in the mirror; otherwise (phones, Live, no photo) below it.
  const sidePicks = mode !== "live" && !outfitOnly && !changingPhoto && hasPhoto;
  // The top 3 picks: the last Style it ideas, or three free outfits (Style it with no theme makes new ones).
  const onShow = asked ? asked.outfits : ideas.length ? ideas : shuffled;
  const picksProps = {
    picks: onShow,
    activeId:
      ideas.length && !asked ? look.outfitId : (onShow.find((p) => sameIds(p.layers.flatMap((l) => l.items).map((i) => i.id), pieces.map((i) => i.id)))?.id ?? null),
    // An answer to a question: its reply, above its outfits.
    lead: asked?.reply,
    title: asked
      ? asked.question.charAt(0).toUpperCase() + asked.question.slice(1)
      : ideas.length
      ? ideasTheme
        ? `${ideasTheme.charAt(0).toUpperCase()}${ideasTheme.slice(1)}`
        : "Picks for you"
      : explore
        ? "Something new"
        : lean
          ? "Picks for you"
          : "Picks",
    note: asked ? (
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {/* Continue: the conversation, with this question and answer in it. */}
        <button onClick={() => setMirrorMode(true)} className="text-[12px] font-semibold text-[#121821] underline underline-offset-4">
          Continue
        </button>
        <button onClick={() => setAsked(null)} aria-label="Close this answer" className="px-1 text-[13px] text-[#5d6874] hover:text-[#121821]">
          ✕
        </button>
      </span>
    ) : (
      <>
        {ideas.length > 0 && ideasSaved && (
          <button onClick={() => styleTheme(undefined, true)} disabled={styling} className="text-[12px] font-semibold text-[#121821] underline underline-offset-4">
            {styling ? "Styling…" : "New ideas"}
          </button>
        )}
        {/* ✦ For you (their profile and choices lean the picks) | Explore (leave it out, for something different). */}
        {lean && (
          <span role="group" aria-label="Picks" className="ml-auto inline-flex shrink-0 rounded-full bg-[#f1efea] p-0.5 text-[11px] font-semibold">
            {([false, true] as const).map((exploring) => {
              const on = explore === exploring;
              return (
                <button
                  key={String(exploring)}
                  aria-pressed={on}
                  onClick={() => setExplore(exploring)}
                  className={`rounded-full px-2.5 py-1 transition ${on ? "bg-[#121821] text-white" : "text-[#5d6874] hover:text-[#121821]"}`}
                >
                  {exploring ? "Explore" : "✦ For you"}
                </button>
              );
            })}
          </span>
        )}
      </>
    ),
    onPick: (pick: Outfit) => {
      // Free picks and answers' outfits are pieces, not saved outfits.
      if (pick.id.startsWith("pick-") || pick.id.startsWith("ask-")) {
        rememberShown(null);
        setPieces(pick.layers.flatMap((l) => l.items));
        setLook(EMPTY_LOOK);
        setResult(null);
      } else showOutfit(pick);
      showMirror();
    },
  };

  // Style this piece: the looks, which one is on the mirror, and its actions.
  const styledProps = styled
    ? {
        piece: styled.piece,
        looks: styled.looks,
        activeKey: styled.looks.find((l) => sameIds(l.items.map((i) => i.id), pieces.map((i) => i.id)))?.key ?? null,
        onWear: wearLook,
        onAnother: anotherDirection,
        onClose: () => setStyled(null),
      }
    : null!;

  /** Photo | Live: above the mirror, or (phones, photo showing) small, on the mirror's top-left corner. */
  const modeSwitch = (onMirror: boolean) => (
    <div role="tablist" aria-label="How to try it on" className={`relative grid shrink-0 grid-cols-2 rounded-full p-0.5 ${onMirror ? "bg-white/85 shadow-sm backdrop-blur-md" : "bg-white shadow-[0_1px_0_rgba(18,24,33,0.03),0_8px_22px_rgba(18,30,45,0.06)]"}`}>
      {/* The dark pill slides to the chosen side. */}
      <span
        aria-hidden
        className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-[#121821] transition-transform duration-300 ease-[cubic-bezier(.3,.7,.2,1)] motion-reduce:transition-none ${
          mode === "live" ? "translate-x-full" : "translate-x-0"
        }`}
      />
      {(["photo", "live"] as const).map((m) => (
        <button
          key={m}
          role="tab"
          aria-selected={mode === m}
          onClick={() => setMode(m)}
          className={`relative rounded-full font-semibold transition-colors duration-300 ${onMirror ? "px-2.5 py-1 text-[11.5px]" : "px-3 py-1.5 text-[12.5px] md:px-5 md:py-2 md:text-[13px]"} ${mode === m ? "text-white" : "text-[#4f5b66] hover:text-[#121821]"}`}
        >
          {m === "photo" ? "Photo" : "Live"}
        </button>
      ))}
    </div>
  );

  /** The theme box with Style it: above the mirror, or (phones) at the top of the Outfit tab, next to the picks it makes. */
  const themeForm = (id: string, tip: boolean, className = "") => (
    <form onSubmit={styleTheme} data-tip={tip ? "studio-theme" : undefined} className={`pill-field flex min-w-0 flex-1 basis-[190px] ${className} items-center gap-1.5 rounded-full bg-white p-0.5 pl-3 md:max-w-[480px] md:gap-2 md:p-1 md:pl-4 shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.06)]`}>
      {/* The same ✦ as the stylist button on the mirror: one Virm, asked two ways. */}
      <SparkleIcon className="h-4 w-4 shrink-0 text-[#121821] md:h-[18px] md:w-[18px]" />
      <label htmlFor={id} className="sr-only">
        Ask Virm: a theme, a mood, or a question
      </label>
      <input
        id={id}
        value={theme}
        onChange={(e) => setTheme(e.target.value.slice(0, MAX_THEME))}
        placeholder="Ask Virm…"
        className="min-w-0 flex-1 bg-transparent py-1.5 text-[12px] md:py-1 md:text-[13px] text-[#121821] outline-none placeholder:text-[#5d6874]"
      />
      <button type="submit" disabled={styling} className={`${btnPrimary} shrink-0 max-md:min-h-0! max-md:px-3.5! max-md:py-1.5! max-md:text-[12.5px]! md:min-h-[34px]! md:px-4! md:py-1! md:text-[12.5px]!`}>
        {styling ? "…" : "Ask"}
      </button>
    </form>
  );

  /**
   * Phones: Outfit | Closet in one switch under the mirror. Outfit shows the picks and Try On below it; Closet replaces
   * them with My Closet on the page. (Without that row, in Live or with no photo, the floating switch opens the
   * sheets instead.) The dark pill slides to the side that's showing.
   */
  const panelSide = phonePanel;
  const choosePanel = (side: "outfit" | "closet", floating = false) => {
    setPhonePanel(side);
    if (!floating) return;
    if (side === "outfit") {
      setClosetOpen(false);
      setDrawer(true);
    } else {
      closeDrawer();
      setClosetOpen(true);
    }
  };
  const panelSwitch = (floating: boolean, wide = false) => (
    <div
      role="group"
      aria-label="Outfit or closet"
      className={`relative grid shrink-0 grid-cols-2 rounded-full ${wide ? "w-full p-0.5" : "p-1"} ${floating ? "border border-white/40 bg-white/80 shadow-[0_10px_30px_rgba(0,0,0,0.25)] backdrop-blur-xl" : "bg-[#f1f3f4]"}`}
    >
      <span
        aria-hidden
        className={`absolute ${wide ? "inset-y-0.5 left-0.5 w-[calc(50%-2px)]" : "inset-y-1 left-1 w-[calc(50%-4px)]"} rounded-full bg-[#121821] transition-transform duration-300 ease-[cubic-bezier(.3,.7,.2,1)] motion-reduce:transition-none ${
          panelSide === "closet" ? "translate-x-full" : "translate-x-0"
        }`}
      />
      {(["outfit", "closet"] as const).map((side) => (
        <button
          key={side}
          onClick={() => choosePanel(side, floating)}
          aria-pressed={panelSide === side}
          aria-controls={side === "closet" ? "studio-closet-panel" : undefined}
          data-tip={side === "closet" ? "studio-mycloset" : undefined}
          className={`relative flex ${wide ? "h-6 text-[11.5px]" : "h-8 text-[12.5px]"} items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 font-semibold transition-colors duration-300 ${
            panelSide === side ? "text-white" : "text-[#4f5b66]"
          }`}
        >
          {side === "outfit" ? "Outfit" : "Closet"}
        </button>
      ))}
    </div>
  );

  /** A piece dropped on the mirror (from the closet, the panel or Unowned): worn, unless it's on already. */
  function wearById(id: string) {
    const piece = (closet ?? []).find((c) => c.id === id) ?? unownedCloset.find((c) => c.id === id) ?? shopPicks.find((p) => p.id === id) ?? shopTryOns.find((p) => p.id === id);
    if (piece && !pieceIds.has(id)) pick(piece);
  }
  // Ask Virm: it sees what's worn here, and its Try on buttons put a piece on and try the look on (from another page,
  // ?wear=<id> does the same). One photo try-on, like pressing Try On.
  const wearNow = useRef(wearById);
  const tryNow = useRef(tryOn);
  const tryAfterWear = useRef(false);
  useEffect(() => {
    wearNow.current = wearById;
    tryNow.current = tryOn;
    setAskOutfit(pieces.map((p) => p.id));
    // The mirror, for Ask Virm to look at: this look's try-on picture, or the person's own photo before a try-on.
    setAskMirror(mode === "photo" && !hasShopPieces && picture && look.outfitId ? { outfitId: look.outfitId } : mode === "photo" && hasPhoto ? { photo: true } : null);
  });
  const wearAndTry = useRef((id: string) => {
    const already = pieces.some((p) => p.id === id);
    tryAfterWear.current = !already;
    wearNow.current(id);
    // Already on: just try the look on (if it isn't already showing).
    if (already) setTimeout(() => tryNow.current(), 0);
  });
  useEffect(() => {
    wearAndTry.current = (id: string) => {
      const already = pieces.some((p) => p.id === id);
      tryAfterWear.current = !already;
      wearNow.current(id);
      if (already && !picture) setTimeout(() => tryNow.current(), 0);
    };
  });
  // The piece is on: now the try-on, with the new outfit.
  useEffect(() => {
    if (!tryAfterWear.current) return;
    tryAfterWear.current = false;
    setTimeout(() => tryNow.current(), 0);
  }, [pieces]);
  useEffect(() => {
    const onWear = (e: Event) => wearAndTry.current(String((e as CustomEvent<string>).detail));
    window.addEventListener(WEAR_EVENT, onWear);
    return () => window.removeEventListener(WEAR_EVENT, onWear);
  }, []);
  // A whole look suggested by Ask Virm (the ✦ chat): onto the mirror, not tried on (free).
  const wearLookNow = useRef((ids: string[]) => void ids);
  useEffect(() => {
    wearLookNow.current = (ids: string[]) => {
      const byId = new Map((closet ?? []).map((c) => [c.id, c]));
      const items = ids.flatMap((id) => byId.get(id) ?? []);
      if (items.length < 2) return;
      if (lockedId && !ids.includes(lockedId)) setStyled(null);
      rememberShown(null);
      setPieces(items);
      setLook(EMPTY_LOOK);
      setResult(null);
      showMirror();
    };
  });
  useEffect(() => {
    const onWearLook = (e: Event) => wearLookNow.current(((e as CustomEvent<string[]>).detail ?? []).map(String));
    window.addEventListener(WEAR_LOOK_EVENT, onWearLook);
    return () => window.removeEventListener(WEAR_LOOK_EVENT, onWearLook);
  }, []);
  const askedToWear = useRef(searchParams.get("wear"));
  useEffect(() => {
    if (!askedToWear.current || !closet) return;
    const id = askedToWear.current;
    askedToWear.current = null;
    wearAndTry.current(id);
  }, [closet]);
  const carriesPiece = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(PIECE_DRAG_TYPE);
  const carriesFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  // Keyboard shortcuts (computers): C My Closet, T Try On, ? the list. Never while typing or with a window open.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (document.querySelector("[role=dialog]:not(#studio-closet-panel)") || drawer) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "c") {
        if (window.matchMedia("(max-width: 767px)").matches) setPhonePanel((p) => (p === "closet" ? "outfit" : "closet"));
        else setClosetOpen(!closetOpen);
      } else if (key === "t" && !trying && pieces.length > 0 && (hasPhoto || chosenPhoto) && mode === "photo") void tryOn();
      else if (e.key === "?") setShowKeys(true);
    };
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return (
    <main className={`flex-1 pb-16 ${sidePicks ? "max-md:pb-6" : "max-md:pb-32"}`}>
      {showKeys &&
        createPortal(
          <Dialog label="Keyboard shortcuts" onClose={() => setShowKeys(false)} className="w-full max-w-sm rounded-[22px] bg-white p-5 shadow-xl">
            <h2 className="text-[17px] font-semibold text-[#121821]">Keyboard shortcuts</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[13.5px]">
              {[
                ["C", "My Closet"],
                ["T", "Try On"],
                ["Esc", "Close"],
              ].map(([k, what]) => (
                <div key={k} className="contents">
                  <dt>
                    <kbd className="rounded-[6px] bg-[#f1f3f4] px-2 py-0.5 font-sans text-[12px] font-semibold text-[#121821]">{k}</kbd>
                  </dt>
                  <dd className="text-[#4f5b66]">{what}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[12.5px] text-[#5d6874]">Drag a piece onto the mirror to wear it. Drop photos on your closet to add them.</p>
          </Dialog>,
          document.body
        )}
      {/* Phones without the row under the photo (Live, or no photo): Outfit | Closet just above the tab bar. */}
      {!drawer && !closetOpen && !(sidePicks && !trying) && (
        <div className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-1/2 z-[60] -translate-x-1/2 md:hidden">{panelSwitch(true)}</div>
      )}
      <PageShell className="max-w-[1440px]! pt-6 sm:pt-8">
        <h1 className="sr-only">Studio</h1>
        {/* New accounts, once each: first a photo of them, then their clothes, then the mirror's tour. */}
        {!hasPhoto ? (
          <Tips id="studio-photo" account tips={photoTip} />
        ) : closet && closet.length === 0 ? (
          // Only once they open the closet; no nudge to add clothes on the mirror.
          (closetOpen || phonePanel === "closet") && <Tips id="studio-clothes" account tips={clothesTip} />
        ) : (
          closet && <Tips id="studio" tips={STUDIO_TIPS} account />
        )}
        {/* Save and Share only appear once there's a look, so their tips wait for it (shown once, like the others). */}
        {pieces.length > 0 && !trying && (picture || outfitOnly) && !studioTourPending && (
          <Tips id="studio-save-share" tips={SAVE_SHARE_TIPS} delay={1200} account />
        )}

        {/* One row above the mirror: Photo | Live, the theme box, and the way back to Shopping. On phones with the photo
            showing, Photo | Live sits on the mirror and the theme box in the Outfit tab, so this row isn't there. */}
        <div className={`mb-3 flex flex-wrap items-center gap-2 md:mb-4 md:gap-3 ${sidePicks && !fromShop ? "hidden" : ""}`}>
          {!sidePicks && modeSwitch(false)}
          {fromShop && (
            <Link href="/shop" className="ml-auto shrink-0 text-[12.5px] font-semibold text-[#29343a] underline-offset-4 hover:underline lg:order-last">
              ← Back to Shopping
            </Link>
          )}
          {!sidePicks && themeForm("studio-theme", true)}
        </div>

        {error && (
          <div className="mb-5">
            <ErrorNote message={error} />
          </div>
        )}

        {/* My Closet, over the mirror: a sheet from the bottom on phones, a panel from the side on computers. Swipe the
            handle down, tap outside or press Done to close it; the mirror stays where it is underneath. */}
        <div
          aria-hidden
          onClick={() => setClosetOpen(false)}
          className={`fixed inset-0 z-[44] bg-black/30 backdrop-blur-[2px] transition-opacity duration-300 ${closetOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
        />
        <div
          id="studio-closet-panel"
          role="dialog"
          aria-label="My Closet"
          inert={!closetOpen}
          className={`fixed z-[45] flex flex-col bg-[#f6f5f2] shadow-[0_-20px_60px_rgba(0,0,0,0.3)] transition-transform duration-300 ease-[cubic-bezier(.3,.7,.2,1)] motion-reduce:transition-none max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85dvh] max-md:rounded-t-[26px] max-md:pb-[env(safe-area-inset-bottom)] md:bottom-0 md:right-0 md:top-0 md:w-[min(560px,92vw)] md:rounded-l-[26px] ${
            closetOpen ? "translate-x-0 translate-y-0" : "max-md:translate-y-full md:translate-x-full"
          }`}
        >
          <div
            onPointerDown={(e) => {
              swipeFrom.current = e.clientY;
            }}
            onPointerUp={(e) => {
              if (swipeFrom.current !== null && e.clientY - swipeFrom.current > 24) setClosetOpen(false);
              swipeFrom.current = null;
            }}
            className="relative flex touch-none items-center justify-between px-5 pb-2 pt-3"
          >
            <span aria-hidden className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-[#121821]/20 md:hidden" />
            <h2 className="mt-3 font-display text-[26px] leading-none text-[#121821]">My Closet</h2>
            <button onClick={() => setClosetOpen(false)} className="mt-3 rounded-full bg-[#121821] px-4 py-1.5 text-[12.5px] font-semibold text-white">
              Done
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-5">
            {closetOpen && (
            <ClosetView
              onWear={(item) => pick(item as unknown as ClothingItem)}
              wornIds={pieceIds}
              startAdding={addOnOpen}
                  startFromPhoto={addFromPhoto}
                  onPhotoDone={() => {
                    // Back to the mirror with their new clothes; the closet opens again when they choose it.
                    // The closet panel closes before its own reload finishes, so Studio loads the closet itself: the
                    // pieces just added show right away (they were saved before this window closed).
                    loadCloset();
                    setClosetOpen(false);
                    setPhonePanel("outfit");
                  }}
              startFiles={dropFiles}
              onItems={(items) => setCloset(items as unknown as ClothingItem[])}
              unowned={[...shopPicks, ...shopTryOns.filter((t) => !shopPicks.some((p) => p.id === t.id))]}
            />
            )}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,430px)]">
          {/* The mirror: Live (the camera) or Photo (the saved photo or its try-on), in the same frame. */}
          {mode === "live" ? (
            <LiveTryOn
              outfit={pieces}
              picks={pieces.filter((p) => p.id.startsWith("shop-")) as ShopPick[]}
              side={
                pieces.length > 0 ? (
                  <MirrorPieces
                    pieces={pieces}
                    replacing={replacing}
                    onReplace={startReplace}
                    onRemove={(piece) => removePiece(piece)}
                    lockedId={lockedId}
                    onUnlock={() => setStyled(null)}
                    className="flex-1 justify-center px-2 py-4 sm:px-3"
                  />
                ) : null
              }
            />
          ) : (
          <section
            aria-label="Your look"
            onDragOver={(e) => {
              if (!carriesPiece(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setPieceOver(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPieceOver(false);
            }}
            onDrop={(e) => {
              if (!carriesPiece(e)) return;
              e.preventDefault();
              setPieceOver(false);
              wearById(e.dataTransfer.getData(PIECE_DRAG_TYPE));
            }}
            className={`min-w-0 self-start overflow-hidden rounded-[22px] bg-white shadow-[0_30px_80px_rgba(18,30,45,0.12)] transition-shadow ${pieceOver ? "ring-[3px] ring-[#121821]" : "ring-1 ring-black/[0.04]"}`}
          >
            {outfitOnly ? (
              <div className={`${mirrorFrame} bg-[#f1ede7]`}>
                <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-[11px] font-semibold text-[#4f5b66]">Your outfit</span>
                <OutfitFlatLay pieces={pieces} emptyText="Tap a pick below, press Style it for new ones, or pick pieces from your closet." />
                {pieces.length > 0 && !hasShopPieces && (
                  <div data-tip="studio-save" className="absolute right-4 top-4">
                    <SaveToggle
                      saved={!changed && look.isFavorite}
                      busy={saving}
                      onToggle={toggleSaved}
                      className={`h-11 w-11 ${!changed && look.isFavorite ? "" : "!bg-white/90 !shadow-sm hover:!bg-white"}`}
                    />
                  </div>
                )}
              </div>
            ) : changingPhoto || !hasPhoto ? (
              <div className="p-4 sm:p-6" data-tip="studio-addphoto">
                <SavedPhotoSetup
                  onSaved={photoSaved}
                  onCancel={
                    hasPhoto
                      ? () => {
                          setChangingPhoto(false);
                          setChosenPhoto(null);
                        }
                      : () => {
                          setAddingPhoto(false);
                          setChosenPhoto(null);
                        }
                  }
                  onPendingChange={setChosenPhoto}
                />
              </div>
            ) : (
              <div
                ref={mirrorRef}
                data-tip="studio-mirror"
                className={`${mirrorFrame} grid bg-[linear-gradient(180deg,#f9f8f5_0%,#eeece7_100%)] max-md:aspect-auto max-md:h-[62dvh] max-md:max-h-none max-md:min-h-[380px] ${
                  pieces.length
                    ? "grid-cols-[minmax(84px,26%)_minmax(0,1fr)] md:grid-cols-[minmax(170px,26%)_minmax(0,1fr)_minmax(210px,24%)]"
                    : "grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(150px,26%)]"
                }`}
              >
                {/* The look's pieces numbered down the left, the person head to toe, and (on wider screens) the top 3 picks. */}
                {pieces.length > 0 && (
                  <div className="flex min-h-0 flex-col border-r border-black/[0.05]">
                    <MirrorPieces
                      pieces={pieces}
                      replacing={replacing}
                      onReplace={startReplace}
                      onRemove={(piece) => removePiece(piece)}
                      onStyle={closet?.length ? styleAround : undefined}
                      lockedId={lockedId}
                      onUnlock={() => setStyled(null)}
                      className="flex-1 justify-center px-2 py-4 pt-11 sm:px-3 md:pt-14"
                    />
                    {/* Clears the look (under its pieces, where it belongs). */}
                    <button onClick={startOver} className="mx-auto mb-3 shrink-0 px-2 py-1 text-[11.5px] font-semibold text-[#5d6874] underline-offset-4 hover:text-[#121821] hover:underline">
                      Start over
                    </button>
                  </div>
                )}
                <div className="relative flex min-h-0 min-w-0 justify-center">
                <div className="relative h-full min-w-[160px] max-w-full">
                {picture ? (
                  <PersonPicture src={picture} alt="You wearing this look" className="block h-full w-auto max-w-full object-contain" />
                ) : stalePicture ? (
                  // The look was changed: the last try-on stays (faded) until the picture is updated.
                  <PersonPicture src={stalePicture} alt="Your previous try-on" className="block h-full w-auto max-w-full object-contain opacity-55" />
                ) : user?.photoVersion ? (
                  <PersonPicture src={`/api/me/photo?v=${user.photoVersion}`} alt="Your saved try-on photo" className="block h-full w-auto max-w-full object-contain" />
                ) : null}
                {trying && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#121821]/35 backdrop-blur-[1px]">
                    <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />
                    <span className="rounded-full bg-[#121821]/80 px-4 py-1.5 text-[12px] text-white">{STATUS_STEPS[statusIndex]}</span>
                  </div>
                )}
                {/* What the picture is, said plainly but small: a tiny "AI" (or "Earlier") in the bottom corner, off the
                    person. Your own photo needs no label. */}
                {!trying && picture && !((!changed && result?.isMock) || shopShown?.isMock) && (
                  <span
                    title={picture ? "Made by AI try-on" : "An earlier try-on (the outfit changed since)"}
                    className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 whitespace-nowrap rounded-full bg-[#121821]/55 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[1px] text-white/90 backdrop-blur-md"
                  >
                    <span className={`h-1 w-1 rounded-full ${picture ? "bg-emerald-400" : "bg-amber-500"}`} aria-hidden />
                    {picture ? "AI" : "Earlier"}
                  </span>
                )}
                {!picture && !trying && pieces.length > 0 && (
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap md:bottom-14 rounded-full bg-white/80 px-3 py-1 text-[11px] font-semibold text-[#4f5b66] backdrop-blur-md">
                    <span className="max-md:hidden">{stalePicture ? "Outfit changed · " : "Not dressed yet · "}</span>
                    {stalePicture ? "Press Update photo" : "Press Try On"}
                  </span>
                )}
                {!changed && result?.reused && !trying && (
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap md:bottom-14 flex items-center gap-2 rounded-full bg-white/90 py-1 pl-1 pr-1 md:pl-3 text-[11px] font-semibold text-[#4f5b66] shadow-sm">
                    <span className="max-md:hidden">Made earlier</span>
                    <button
                      onClick={() => tryOn(true)}
                      className="rounded-full bg-[#121821] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#2a3542]"
                      title="Make a new picture of this look (uses a try-on)"
                    >
                      Redo
                    </button>
                  </span>
                )}
                {((!changed && result?.isMock) || shopShown?.isMock) && (
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap md:bottom-14 rounded-full bg-[#121821]/90 px-3 py-1 text-[10px] font-bold tracking-[1.4px] text-white">
                    PREVIEW (AI NOT CONNECTED)
                  </span>
                )}
                </div>
                {/* Wider screens: the camera (change photo), Save, Share and Undo down the right of the photo's space, beside
                    the photo rather than on it. */}
                {!trying && (
                  <div className="absolute right-3 top-3 z-10 hidden flex-col gap-2 md:flex">
                    <button
                      onClick={() => setMirrorMode(true)}
                      aria-label="Mirror mode: ask your stylist about this look"
                      title="Ask about this look"
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-[#121821] text-white shadow-sm hover:bg-[#2a3542]"
                    >
                      <SparkleIcon className="h-5 w-5" />
                    </button>
                    <button
                      onClick={() => setChangingPhoto(true)}
                      aria-label="Change photo"
                      title="Change photo"
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#121821] shadow-sm hover:bg-white"
                    >
                      <CameraIcon className="h-5 w-5" />
                    </button>
                    {mirrorActions}
                  </div>
                )}
                </div>
                {/* Computers: the outfit column beside the photo: Style it on top, then the picks it makes. */}
                <div className="hidden min-h-0 flex-col gap-3 border-l border-black/[0.07] p-3 md:flex">
                  {themeForm("studio-theme-side", true, "!flex-none !basis-auto !bg-[#f4f5f6] !shadow-none [&_button]:!px-3")}
                  {styled && !asked ? (
                    <StyledLooks {...styledProps} layout="column" className="flex-1" />
                  ) : (
                    <OutfitPicks {...picksProps} layout="column" className="flex min-h-0 flex-1" />
                  )}
                </div>
                {/* Phones: the mirror's own controls in the mirror's corners, beside the photo (never over it). Photo | Live top left; the camera (change photo), Save,
                    Share and Undo down the top right. */}
                {!trying && (
                  <>
                    <div className="absolute left-2 top-2 z-10 md:left-3 md:top-3">{modeSwitch(true)}</div>
                    <div className="absolute right-2 top-2 z-10 flex flex-col gap-1.5 md:hidden [&_a]:!h-9 [&_a]:!w-9 [&_button]:!h-9 [&_button]:!w-9">
                      <button
                        onClick={() => setMirrorMode(true)}
                        aria-label="Mirror mode: ask your stylist about this look"
                        title="Ask about this look"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-[#121821] text-white shadow-sm"
                      >
                        <SparkleIcon className="h-[18px] w-[18px]" />
                      </button>
                      <button
                        onClick={() => setChangingPhoto(true)}
                        aria-label="Change photo"
                        title="Change photo"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#121821] shadow-sm"
                      >
                        <CameraIcon className="h-[18px] w-[18px]" />
                      </button>
                      {mirrorActions}
                    </div>
                  </>
                )}

              </div>
            )}
            {/* Phones: under the mirror, only Outfit | Closet: what shows below it. */}
            {sidePicks && !trying && <div className="border-t border-black/[0.06] px-3 py-1 md:hidden">{panelSwitch(false, true)}</div>}

            {/* Phones, Closet chosen: My Closet right here, in place of the picks and Try On. */}
            {sidePicks && !trying && phonePanel === "closet" && (
              <div className="border-t border-black/[0.06] p-4 md:hidden">
                <ClosetView
                  onWear={(item) => pick(item as unknown as ClothingItem)}
                  wornIds={pieceIds}
                  startAdding={addOnOpen}
                  startFromPhoto={addFromPhoto}
                  onPhotoDone={() => {
                    // Back to the mirror with their new clothes; the closet opens again when they choose it.
                    // The closet panel closes before its own reload finishes, so Studio loads the closet itself: the
                    // pieces just added show right away (they were saved before this window closed).
                    loadCloset();
                    setClosetOpen(false);
                    setPhonePanel("outfit");
                  }}
                  startFiles={dropFiles}
                  onItems={(items) => setCloset(items as unknown as ClothingItem[])}
                  unowned={[...shopPicks, ...shopTryOns.filter((t) => !shopPicks.some((p) => p.id === t.id))]}
                />
              </div>
            )}
            <div className={`border-t border-black/[0.06] p-4 sm:p-5 ${sidePicks ? "max-md:pt-2" : ""} ${sidePicks && !trying && phonePanel === "closet" ? "max-md:hidden" : ""}`}>
              <ShareTray />
              {outfitOnly ? (
                // No photo: the outfit is the result. Trying it on is there for anyone who changes their mind.
                <div className="flex flex-col items-center gap-2">
                  <button onClick={() => setAddingPhoto(true)} data-tip="studio-addphoto-button" className={`${btnSecondary} min-h-[48px] w-full`}>
                    <MirrorIcon className="h-4 w-4" /> Add a photo to try it on
                  </button>
                  <p className="text-center text-[11.5px] text-[#5d6874]">Outfit ideas are free. A try-on on your photo uses 1 photo credit.</p>
                </div>
              ) : (
              <>
              {/* Phones: Style it at the top of the Outfit tab, right above the picks it makes. */}
              {sidePicks && themeForm("studio-theme-phone", true, "mb-2 md:hidden !bg-[#f4f5f6] !shadow-none [&_input]:!py-0 [&_input]:!leading-5 [&_button]:!py-1 [&_button]:!text-[11.5px] [&_button]:!px-3 [&_svg]:!h-3.5 [&_svg]:!w-3.5")}
              {/* Phones: the top 3 picks just above Try On (one swipe, one tap, then Try On). */}
              {sidePicks &&
                (styled && !asked ? <StyledLooks {...styledProps} layout="small" className="mb-3 md:hidden" /> : <OutfitPicks {...picksProps} size="small" className="mb-3 md:hidden" />)}
              {/* A Style it idea on show: its styling direction, in a line. */}
              {(() => {
                const idea = ideas.find((o) => o.id === look.outfitId);
                return idea?.rationale && !changed ? (
                  <p className="mb-3 line-clamp-2 text-center text-[12.5px] italic leading-snug text-[#4f5b66]" title={idea.rationale}>
                    {idea.rationale}
                  </p>
                ) : null;
              })()}
              <div data-tip="studio-tryon" className="flex items-center gap-3">
                <button onClick={() => tryOn()} disabled={trying || pieces.length === 0 || (!hasPhoto && !chosenPhoto)} className={`${btnPrimary} min-h-[48px] flex-1`}>
                  <MirrorIcon className="h-4 w-4" />
                  {trying ? "Trying on…" : stalePicture ? "Update photo" : "Try On"}
                </button>
              </div>
              </>
              )}
              <Feedback kind="photo" targetId={shownTryOnId} className="mt-3 justify-center" />
              {!outfitOnly && <CreditsLine kind="photo" />}
              {hasShopPieces && (
                <p className="mt-2 text-center text-[11.5px] text-[#5d6874]">Looks with Shopping pieces aren&apos;t saved: the picture shows here only.</p>
              )}
              {!outfitOnly && (
                <p className="mt-2 text-center text-[11.5px] leading-snug text-[#5d6874]">
                  <span className="md:hidden">AI preview · real fit and color may differ</span>
                  <span className="hidden md:inline">{TRY_ON_CAVEAT}</span>
                </p>
              )}
            </div>
          </section>
          )}

          {/* Phones: Your outfit and Closet / Shop open as a drawer from the bottom, so the mirror keeps the screen. */}
          {drawer && <button aria-label="Close the closet" tabIndex={-1} onClick={closeDrawer} className="fixed inset-0 z-[69] bg-black/45 backdrop-blur-[2px] md:hidden" />}
          <div
            role={drawer ? "dialog" : undefined}
            aria-label="Your outfit"
            className={`flex min-w-0 flex-col gap-4 self-start lg:sticky lg:top-[70px] max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-[70] max-md:max-h-[86vh] max-md:gap-3 max-md:overflow-y-auto max-md:rounded-t-[26px] max-md:bg-[#e9ebee] max-md:p-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))] max-md:shadow-[0_-20px_60px_rgba(0,0,0,0.35)] max-md:transition-transform max-md:duration-300 ${
              drawer ? "max-md:translate-y-0" : "max-md:pointer-events-none max-md:translate-y-full"
            }`}
          >
            <div className="flex items-center justify-between px-1 md:hidden">
              <span className="mx-auto h-1.5 w-10 rounded-full bg-[#121821]/20" aria-hidden />
              <button onClick={closeDrawer} className="absolute right-5 rounded-full bg-[#121821] px-4 py-1.5 text-[12.5px] font-semibold text-white">
                Done
              </button>
            </div>
            {/* A Style it idea on show: its name, the idea numbers, its rating and "New ideas". Otherwise no box: the pieces
                are already listed beside the photo (with Start over), and the closet below is the next step. */}
            {(loadingLook || ideas.some((idea) => idea.id === look.outfitId)) && (
            <section aria-label="Pieces in this look" className="rounded-[22px] bg-white p-4 shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.06)] sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-[13px] font-semibold text-[#121821]">
                    {look.occasion ? <span className="capitalize">{look.occasion}</span> : "Your look"}
                    <span className="ml-2 font-normal text-[#5d6874]">
                      {pieces.length} {pieces.length === 1 ? "piece" : "pieces"}
                    </span>
                  </p>
                  {ideas.length > 1 && ideas.some((idea) => idea.id === look.outfitId) && (
                    <div className="ml-auto flex items-center gap-1.5" aria-label="Outfit ideas">
                      {ideas.map((idea, i) => {
                        const active = idea.id === look.outfitId;
                        return (
                          <button
                            key={idea.id}
                            onClick={() => showOutfit(idea)}
                            aria-pressed={active}
                            aria-label={`Idea ${i + 1}`}
                            className={`btn-tactile h-8 w-8 rounded-full text-[12px] font-semibold ${
                              active ? "bg-[#121821] text-white" : "bg-white text-[#4f5b66] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.14)] hover:text-[#121821]"
                            }`}
                          >
                            {i + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                {ideasSaved && ideas.some((idea) => idea.id === look.outfitId) && (
                  <p className="mb-2 flex flex-wrap items-center gap-x-2 text-[12px] text-[#5d6874]">
                    Saved ideas for this search
                    <button onClick={() => styleTheme(undefined, true)} disabled={styling} className="font-semibold text-[#121821] underline underline-offset-4">
                      {styling ? "Styling…" : "New ideas"}
                    </button>
                  </p>
                )}
                {/* A Style it outfit on show: its Good / Bad feedback. */}
                {ideas.some((idea) => idea.id === look.outfitId) && <Feedback kind="outfit" targetId={look.outfitId} className="mb-3" />}

                {loadingLook && <div className="h-20 animate-pulse rounded-[14px] bg-[#f4f5f6]" />}
            </section>
            )}

            {/* The closet, by category. Tap to add; tap again to remove. */}
            <section
              ref={closetRef}
              aria-label="Your closet"
              data-tip="studio-closet"
              onDragOver={(e) => {
                if (!carriesFiles(e)) return;
                e.preventDefault();
                setFilesOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFilesOver(false);
              }}
              onDrop={(e) => {
                if (!carriesFiles(e)) return;
                e.preventDefault();
                setFilesOver(false);
                const files = Array.from(e.dataTransfer.files);
                if (!files.length) return;
                setDropFiles(files);
                setAddOnOpen(true);
                setClosetOpen(true);
              }}
              className="relative min-w-0 overflow-hidden rounded-[22px] bg-white shadow-[0_1px_0_rgba(18,24,33,0.03),0_14px_36px_rgba(18,30,45,0.06)]"
            >
              {filesOver && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[22px] border-2 border-dashed border-[#121821]/40 bg-white/85 text-[14px] font-semibold text-[#121821]">
                  Drop photos to add them
                </div>
              )}
              <div className="flex items-center justify-between gap-3 px-4 pt-4">
                <div className="inline-flex rounded-full bg-[#f1f3f4] p-1">
                  {(["closet", "shop"] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setSource(s);
                        // Opening Shop starts on "Your outfit" when there's something in it.
                        if (s === "shop" && shopPicks.length) setTab("picks");
                      }}
                      aria-pressed={source === s}
                      className={`rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition ${source === s ? "bg-white text-[#121821] shadow-sm" : "text-[#5d6874] hover:text-[#121821]"}`}
                    >
                      {s === "closet" ? "My closet" : "Shop"}
                    </button>
                  ))}
                </div>
                {source === "shop" && (
                  <Link href="/shop" className="text-[12px] font-semibold text-[#4f5b66] underline-offset-4 hover:text-[#121821] hover:underline">
                    Browse Shopping →
                  </Link>
                )}
                {/* Computers: this panel is the closet; Add clothes and each piece's details open My Closet over the page. */}
                {source === "closet" && (
                  <div className="hidden items-center gap-1 md:flex">
                    <button
                      onClick={() => {
                        setAddOnOpen(true);
                        setClosetOpen(true);
                      }}
                      className="rounded-full bg-[#121821] px-3.5 py-1.5 text-[12px] font-semibold text-white"
                    >
                      ＋ Add
                    </button>
                    <button onClick={() => setClosetOpen(true)} className="rounded-full px-3 py-1.5 text-[12px] font-semibold text-[#4f5b66] hover:text-[#121821]">
                      Manage
                    </button>
                  </div>
                )}
              </div>
              {replacing && (
                <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-[12px] bg-[#f1efeb] px-3 py-2 text-[12px] text-[#2b3540]">
                  <span className="min-w-0 truncate">
                    Replacing <span className="font-semibold">{pieces.find((p) => p.id === replacing)?.description.split(",")[0] ?? "a piece"}</span>: tap a new one
                  </span>
                  <button onClick={() => setReplacing(null)} className="shrink-0 font-semibold text-[#121821] underline-offset-4 hover:underline">
                    Cancel
                  </button>
                </div>
              )}
              <div role="tablist" aria-label={source === "shop" ? "Shop sections" : "Closet sections"} className="flex flex-wrap border-b border-black/[0.06] px-2.5 pt-3">
                {tabs.map((t) => {
                  const active = t.value === activeTab;
                  const count = countIn(t.value);
                  return (
                    <button
                      key={t.value}
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(t.value)}
                      className={`relative shrink-0 px-2 pb-3 pt-1 text-[13px] ${
                        active ? "font-semibold text-[#121821] after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#121821]" : "text-[#5d6874] hover:text-[#121821]"
                      }`}
                    >
                      {t.label}
                      {count > 0 && <span className="ml-1 text-[11px] text-[#d93a2b]">•</span>}
                    </button>
                  );
                })}
              </div>
              {/* Color: dots for the families this kind comes in, and Your colors with a Style Profile. */}
              {source === "closet" && <ColorFilter pieces={kindItems} value={colorFilter} onChange={setColorFilter} palette={palette} />}
              <div className="max-h-[calc(100vh-220px)] min-h-[240px] overflow-y-auto p-3 sm:p-4 lg:max-h-[calc(100vh-260px)]">
                {closetFailed && source === "closet" ? (
                  <p className="px-1 py-6 text-[13px] text-[#5d6874]">
                    Your closet didn&apos;t load. Check your connection.{" "}
                    <button onClick={() => loadCloset()} className="font-semibold text-[#121821] underline-offset-4 hover:underline">
                      Try again
                    </button>
                  </p>
                ) : closet === null && source === "closet" ? (
                  <div className="grid grid-cols-3 gap-3">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="aspect-square animate-pulse rounded-[14px] bg-[#f4f5f6]" />
                    ))}
                  </div>
                ) : tabItems.length === 0 ? (
                  <p className="px-1 py-6 text-[13px] text-[#5d6874]">
                    Nothing here yet.{" "}
                    {source === "shop" ? (
                      <Link href="/shop" className="font-semibold text-[#121821] underline-offset-4 hover:underline">
                        Find pieces in Shopping
                      </Link>
                    ) : (
                      <button
                        onClick={() => {
                          closeDrawer();
                          setAddOnOpen(true);
                          if (isPhone()) setPhonePanel("closet");
                          else setClosetOpen(true);
                        }}
                        className="font-semibold text-[#121821] underline-offset-4 hover:underline"
                      >
                        Add clothes
                      </button>
                    )}
                  </p>
                ) : (
                  <ul className="grid grid-cols-3 gap-3">
                    {tabItems.map((item) => {
                      const chosen = pieceIds.has(item.id);
                      // Every piece shows whole (never cropped). A cut-out (or any PNG, which can be see-through) is a sticker with
                      // no box behind it; a plain photo keeps a soft gray box around it.
                      const cut = item.imageUrl.startsWith("/uploads/cut-") || /\.png($|\?)/i.test(item.imageUrl);
                      return (
                        <li key={item.id}>
                          <button
                            onClick={() => pick(item)}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(PIECE_DRAG_TYPE, item.id);
                              e.dataTransfer.effectAllowed = "copy";
                            }}
                            aria-pressed={chosen}
                            title={item.description}
                            className={`group relative block aspect-square w-full overflow-hidden rounded-[14px] ${cut ? "" : "bg-[#f4f5f6]"} ${
                              chosen ? "shadow-[inset_0_0_0_2px_#121821]" : "hover:shadow-[inset_0_0_0_1px_rgba(18,24,33,0.2)]"
                            }`}
                          >
                            <Image
                              src={item.imageUrl}
                              alt={item.description}
                              fill
                              unoptimized
                              onError={retryImage}
                              className={
                                cut
                                  ? "object-contain p-2 drop-shadow-[0_6px_10px_rgba(18,24,33,0.14)] transition-transform duration-300 group-hover:scale-[1.04]"
                                  : "object-contain p-1"
                              }
                            />
                            {chosen && (
                              <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#121821] text-white">
                                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
                                  <path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              </span>
                            )}
                          </button>
                          <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#4f5b66]">{item.description}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
        <div className={`mt-8 ${sidePicks ? "hidden" : ""}`}>
          {/* The top 3 picks, below the mirror on phones: the last Style it ideas, or three free outfits (Style it with no theme makes new ones). */}
          {styled && !asked ? <StyledLooks {...styledProps} /> : <OutfitPicks {...picksProps} />}
        </div>
        {mirrorMode &&
          createPortal(
            <div role="dialog" aria-label="Mirror mode" className="fixed inset-0 z-[85] flex flex-col bg-[#0b0f14] text-white">
              {/* The mirror, as big as the screen allows. */}
              <div className="relative min-h-0 flex-1">
                {(picture ?? lastPicture ?? (user?.photoVersion ? `/api/me/photo?v=${user.photoVersion}` : null)) && (
                  // eslint-disable-next-line @next/next/no-img-element -- the person's own try-on or photo
                  <img
                    src={(picture ?? lastPicture ?? `/api/me/photo?v=${user?.photoVersion}`) as string}
                    alt="You in the mirror"
                    className={`absolute inset-0 h-full w-full object-contain transition-opacity ${trying ? "opacity-50" : ""}`}
                  />
                )}
                {trying && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                    <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />
                    <span className="rounded-full bg-black/60 px-4 py-1.5 text-[12px] text-white">{STATUS_STEPS[statusIndex]}</span>
                  </div>
                )}
                {picture && (
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[1px] text-white/85">
                    AI try-on
                  </span>
                )}
              </div>
              {/* The stylist, over the bottom of the mirror. */}
              <section className="flex max-h-[46dvh] min-h-[220px] flex-col border-t border-white/10 bg-[#0b0f14]/92 backdrop-blur-xl md:mx-auto md:mb-4 md:w-full md:max-w-xl md:rounded-[24px] md:border">
                <AskChat onClose={() => setMirrorMode(false)} onDark />
              </section>
            </div>,
            document.body
          )}
      </PageShell>
    </main>
  );
}
