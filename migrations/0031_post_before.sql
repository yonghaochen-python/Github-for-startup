-- Before/after posts: an optional Before picture (its own public copy, postbefore-…) shown with a slider against the
-- post's picture (the After). Additive: one optional column on Post; existing posts are unchanged (no Before).
ALTER TABLE "Post" ADD COLUMN "beforeKey" TEXT;
