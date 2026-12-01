import Image from "next/image";
import Link from "next/link";
import { btnPrimary } from "@/components/ui";
import { ArrowRightIcon, CompassIcon } from "@/components/Icons";
import { BeforeAfterIcon } from "@/components/feed/BeforeAfter";

/**
 * The newest feature on both landing pages: Discover, where people share their outfits. Shown with Virm's own example
 * looks (no one's real posts), laid out like Discover posts. The same on both pages, so the A/B test stays fair.
 */
const POSTS = [
  { src: "/guest-looks/wrap-coat-plaid.jpg", name: "@virm", line: "Wrap coat, plaid skirt" },
  { src: "/landing/men/night-out.jpg", name: "@virm", line: "Night out", beforeAfter: true },
  { src: "/guest-looks/garden-party.jpg", name: "@virm", line: "Garden party" },
];

const Heart = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.4 0 5.7 3.1 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4z" />
  </svg>
);
const Bubble = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
    <path d="M4 12a8 8 0 1 1 3.3 6.5L4 20l1.2-3.6A7.9 7.9 0 0 1 4 12z" />
  </svg>
);

export function LandingDiscover() {
  return (
    <section aria-labelledby="new-discover-title" className="mx-auto grid w-full max-w-[1280px] items-center gap-10 px-5 pt-12 sm:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <div>
        <span className="inline-flex items-center rounded-full bg-[#d93a2b] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[1.6px] text-white">New</span>
        <h2 id="new-discover-title" className="mt-4 font-display text-[40px] font-normal leading-[1.02] tracking-[-1px] text-[#121821] sm:text-[54px]">
          Discover
        </h2>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#4f5b66]">Share your outfits. See what others wear, and recreate any look with your own closet.</p>
        <Link href="/discover" className={`${btnPrimary} mt-6`}>
          <CompassIcon className="h-4 w-4" /> See Discover <ArrowRightIcon className="h-4 w-4" />
        </Link>
      </div>

      {/* Three example posts, as they look on Discover. */}
      <ul aria-label="Example Discover posts" className="grid grid-cols-3 gap-2.5 sm:gap-4">
        {POSTS.map((post) => (
          <li key={post.src} className="overflow-hidden rounded-[18px] bg-[#0b0f14] shadow-[0_14px_36px_rgba(18,30,45,0.14)]">
            <div className="relative aspect-[3/4.4]">
              <Image src={post.src} alt={post.line} fill unoptimized className="object-cover" />
              <div className="absolute bottom-2 right-2 flex flex-col items-center gap-1.5 text-white">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 backdrop-blur-md sm:h-8 sm:w-8">
                  <Heart />
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 backdrop-blur-md sm:h-8 sm:w-8">
                  <Bubble />
                </span>
                {post.beforeAfter && (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 backdrop-blur-md sm:h-8 sm:w-8">
                    <BeforeAfterIcon className="h-4 w-4" />
                  </span>
                )}
              </div>
            </div>
            <div className="px-2.5 pb-2.5 pt-2 text-white sm:px-3">
              <p className="truncate text-[11px] font-semibold sm:text-[12.5px]">{post.name}</p>
              <p className="truncate text-[10.5px] text-white/75 sm:text-[12px]">{post.line}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
