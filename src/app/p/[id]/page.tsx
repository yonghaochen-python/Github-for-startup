"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { useToast } from "@/components/Toast";
import { REPORT_REASONS, type PublicPost, FOLLOWING_ON } from "@/lib/postRules";
import { PageShell } from "@/components/ui";
import { PostActions } from "@/components/feed/PostActions";
import { TryThisOutfit } from "@/components/feed/TryThisOutfit";
import { CommentList } from "@/components/feed/Comments";
import { FollowButton } from "@/components/feed/FollowButton";
import { ShopLink } from "@/components/feed/PiecesSheet";
import { BeforeAfter } from "@/components/feed/BeforeAfter";

/** One outfit post: big photo, who posted it, caption, tags and pieces. Open to everyone. */
export default function PostPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { status } = useAuth();
  const { showToast } = useToast();
  const [post, setPost] = useState<PublicPost | null | "missing">(null);
  const [reporting, setReporting] = useState(false);
  const [commentCount, setCommentCount] = useState(0);

  useEffect(() => {
    let gone = false;
    fetch(`/api/posts/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as { post: PublicPost }).post : "missing"))
      .then((p) => !gone && setPost(p))
      .catch(() => !gone && setPost("missing"));
    return () => {
      gone = true;
    };
  }, [id]);

  if (post === null) return <main className="flex-1" />;
  if (post === "missing") {
    return (
      <main className="flex-1 pb-20">
        <PageShell className="pt-14 text-center">
          <p className="text-[15px] text-[#4f5b66]">This post isn&apos;t available.</p>
        </PageShell>
      </main>
    );
  }

  async function report(reason: string) {
    setReporting(false);
    const res = await fetch(`/api/posts/${post && post !== "missing" ? post.id : ""}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
    }).catch(() => null);
    showToast(res?.ok ? "Thanks. We'll take a look." : "Couldn't send that. Please try again.");
  }

  async function remove() {
    const res = await fetch(`/api/posts/${post && post !== "missing" ? post.id : ""}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      showToast("Post deleted");
      router.push(post && post !== "missing" ? `/u/${post.creator.username}` : "/");
    } else showToast("Couldn't delete it. Please try again.");
  }

  const tags = [...post.styleTags, ...post.occasionTags];
  return (
    <main className="flex-1 pb-24">
      <PageShell className="max-w-xl pt-6">
        <div className="flex items-center gap-3">
          <BackButton fallback="/discover" />
          <Link href={`/u/${post.creator.username}`} className="flex min-w-0 items-center gap-2.5">
            <Avatar url={post.creator.avatarUrl} name={post.creator.displayName ?? post.creator.username} size={36} />
            <span className="truncate text-[14px] font-semibold text-[#121821]">@{post.creator.username}</span>
          </Link>
          {FOLLOWING_ON && (post.followsCreator !== undefined || status !== "signedIn") ? (
            <span className="ml-auto">
              <FollowButton username={post.creator.username} followed={Boolean(post.followsCreator)} />
            </span>
          ) : null}
        </div>

        <div className="mt-3 overflow-hidden rounded-[18px] bg-[#f1efeb]">
          {post.videoUrl ? (
            <video src={post.videoUrl} poster={post.imageUrl} controls autoPlay muted loop playsInline preload="metadata" aria-label={post.caption ?? "Outfit video"} className="mx-auto max-h-[80dvh] w-auto" />
          ) : post.beforeUrl ? (
            <BeforeAfter
              before={post.beforeUrl}
              after={post.imageUrl}
              alt={post.caption ?? "Outfit"}
              className="w-full"
              style={{ aspectRatio: `${post.width} / ${post.height}` }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- a public post picture
            <img src={post.imageUrl} alt={post.caption ?? "Outfit"} width={post.width} height={post.height} className="h-auto w-full" />
          )}
        </div>

        <div className="mt-3 flex items-center gap-4 text-[13px] font-semibold text-[#121821]">
          <PostActions post={post} />
          <span className="ml-auto flex items-center gap-4">
            {post.editable && (
              <Link href={`/create?edit=${post.id}`} className="text-[#121821]">
                Edit
              </Link>
            )}
            {post.mine ? (
              <ConfirmButton label="Delete" question="Delete this post?" confirmLabel="Delete" onConfirm={remove} className="text-[#5d6874]" />
            ) : status === "signedIn" ? (
              <button onClick={() => setReporting((v) => !v)} className="text-[#5d6874]">
                Report
              </button>
            ) : null}
          </span>
        </div>
        {reporting && (
          <div role="group" aria-label="Why are you reporting this post?" className="mt-2 flex flex-wrap gap-2">
            {REPORT_REASONS.map((r) => (
              <button key={r.value} onClick={() => report(r.value)} className="rounded-full bg-white px-3 py-1.5 text-[12.5px] text-[#121821] shadow-[inset_0_0_0_1px_rgba(18,24,33,0.14)]">
                {r.label}
              </button>
            ))}
          </div>
        )}

        <div className="mt-4">
          <TryThisOutfit post={post} />
        </div>

        {post.caption && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-[#121821]">{post.caption}</p>}
        {tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <span key={t} className="rounded-full bg-[#f1efeb] px-3 py-1 text-[12px] text-[#4f5b66]">
                {t}
              </span>
            ))}
          </div>
        )}

        {post.items.length > 0 && (
          <ul className="mt-5 flex flex-col divide-y divide-black/[0.06] rounded-[16px] bg-white px-3 shadow-[0_1px_0_rgba(18,24,33,0.03),0_10px_28px_rgba(18,30,45,0.05)]">
            {post.items.map((it, i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                {it.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a public post item picture
                  <img src={it.imageUrl} alt="" className="h-12 w-12 shrink-0 rounded-[10px] bg-[#f4f3f0] object-contain p-0.5" />
                ) : (
                  <span aria-hidden className="h-12 w-12 shrink-0 rounded-[10px] bg-[#f4f3f0]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-[#121821]">{it.name}</span>
                  {(it.brand || it.store || it.price) && (
                    <span className="block truncate text-[12px] text-[#5d6874]">{[...new Set([it.brand, it.store].filter(Boolean)), it.price].filter(Boolean).join(" · ")}</span>
                  )}
                  {it.detailsPrivate && <span className="block text-[11px] text-[#8a949e]">Details: only you</span>}
                </span>
                {it.link && <ShopLink href={it.link} />}
              </li>
            ))}
          </ul>
        )}

        {/* Comments */}
        <section className="mt-8">
          <h2 className="text-[15px] font-semibold text-[#121821]">Comments{commentCount ? ` · ${commentCount}` : ""}</h2>
          <div className="mt-1 rounded-[16px] bg-white px-4 py-3 shadow-[0_1px_0_rgba(18,24,33,0.03),0_10px_28px_rgba(18,30,45,0.05)]">
            <CommentList postId={post.id} onCount={setCommentCount} />
          </div>
        </section>
      </PageShell>
    </main>
  );
}
