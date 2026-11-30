#!/bin/bash
# Go live (2026-11-29): onboarding, the free first color analysis, duplicate detection, the rebuilt AI Stylist
# (full palette, style report, your ♥ / ✕ choices), Ask Virm everywhere, the styling brain (Style this piece, picks,
# the Planner), Discover on computers, and more.
#
# The live database first gets five ADDITIVE updates (new columns and tables only; nothing existing is removed):
#   0025 User.onboardedAt          (existing accounts are marked as already onboarded, so they never see the welcome)
#   0026 FirstReport table          (the one free color analysis per account)
#   0027 ClothingItem.source        (which photo a piece came from, to spot duplicates)
#   0028 StyleFeedback table + User.styleNote   (your own ♥ / ✕ choices and note)
#   0029 User.wardrobeSnapshot      (kept so the database matches the code)
# These must be in place BEFORE the new code runs. A backup of the accounts and closet tables is saved first.
# Safe to run again (each step checks first). Nothing is pushed unless every step succeeds.
set -u
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.local/node/bin:$HOME/bin:$PATH"
DB=a80603c0-a14f-469c-ac32-05506a25371e
BACKUP="$HOME/Documents/virm-backups/$(date +%Y-%m-%d)-go-live"
stop() { echo "✗ Stopped: $1"; echo "  Nothing was pushed."; exit 1; }

[ "$(git rev-parse --abbrev-ref HEAD)" = "closet-shelf" ] || stop "switch to the closet-shelf branch first."
git fetch -q origin main || stop "couldn't reach GitHub."
git merge-base --is-ancestor origin/main HEAD || stop "the live site has changes this branch doesn't. Ask Claude to merge them in first."
# Unsaved changes never go live (only saved commits are pushed); the old landing-page draft in Welcome.tsx stays local.
[ -z "$(git status --porcelain -- src migrations prisma cloudflare.config.ts package.json package-lock.json | grep -v 'src/components/Welcome.tsx')" ] ||
  stop "there are unsaved code changes. Ask Claude to commit them first."

q() {
  for i in 1 2 3 4 5; do
    if npx cf d1 query "$DB" --sql "${1}" 2>/tmp/virm-golive.err; then return 0; fi
    echo "   (Cloudflare said: $(grep -m1 '\[' /tmp/virm-golive.err) — trying again…)" >&2; sleep 5
  done
  echo "   Failed:" >&2; head -3 /tmp/virm-golive.err >&2; return 1
}
has_column() { q "SELECT name FROM pragma_table_info('$1') WHERE name = '$2';" 2>/dev/null | grep -q "\"$2\""; }
has_object() { q "SELECT name FROM sqlite_master WHERE name = '$1';" 2>/dev/null | grep -q "\"$1\""; }
recorded() { q "SELECT name FROM d1_migrations WHERE name = '$1';" 2>/dev/null | grep -q "\"$1\""; }
record() { recorded "$1" || q "INSERT INTO d1_migrations (name) VALUES ('$1');" >/dev/null || stop "couldn't record $1."; }

echo "→ Backing up the accounts and closet tables to $BACKUP …"
mkdir -p "$BACKUP" && chmod 700 "$BACKUP"
q 'SELECT * FROM "User";' > "$BACKUP/User.json" || stop "couldn't back up User. Nothing was changed."
[ -s "$BACKUP/User.json" ] || stop "the User backup is empty. Nothing was changed."
q 'SELECT * FROM "ClothingItem";' > "$BACKUP/ClothingItem.json" || stop "couldn't back up ClothingItem. Nothing was changed."
chmod 600 "$BACKUP"/*.json
echo "✓ Backed up"

echo "→ 0025: onboarding…"
if ! has_column User onboardedAt; then
  q 'ALTER TABLE "User" ADD COLUMN "onboardedAt" DATETIME;' >/dev/null || stop "couldn't add User.onboardedAt."
  # Everyone who already has an account skips the welcome steps (only run right after the column is added).
  q 'UPDATE "User" SET "onboardedAt" = "createdAt" WHERE "onboardedAt" IS NULL;' >/dev/null || stop "couldn't mark existing accounts as onboarded."
fi
has_column User onboardedAt || stop "User.onboardedAt isn't showing."
record 0025_onboarding.sql
echo "✓ 0025 done"

echo "→ 0026: free first color analysis…"
if ! has_object FirstReport; then
  q 'CREATE TABLE "FirstReport" ("id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "kind" TEXT NOT NULL, "status" TEXT NOT NULL, "network" TEXT, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "FirstReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE);' >/dev/null || stop "couldn't create FirstReport."
fi
q 'CREATE UNIQUE INDEX IF NOT EXISTS "FirstReport_userId_kind_key" ON "FirstReport"("userId", "kind");' >/dev/null || stop "couldn't add FirstReport's index."
q 'CREATE INDEX IF NOT EXISTS "FirstReport_kind_createdAt_idx" ON "FirstReport"("kind", "createdAt");' >/dev/null || stop "couldn't add FirstReport's second index."
has_object FirstReport || stop "FirstReport isn't showing."
record 0026_first_report.sql
echo "✓ 0026 done"

echo "→ 0027: duplicate detection…"
has_column ClothingItem source || q 'ALTER TABLE "ClothingItem" ADD COLUMN "source" TEXT;' >/dev/null || stop "couldn't add ClothingItem.source."
has_column ClothingItem source || stop "ClothingItem.source isn't showing."
record 0027_closet_source.sql
echo "✓ 0027 done"

echo "→ 0028: your style choices…"
if ! has_object StyleFeedback; then
  q 'CREATE TABLE "StyleFeedback" ("id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "target" TEXT NOT NULL, "label" TEXT NOT NULL, "verdict" TEXT NOT NULL, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "StyleFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE);' >/dev/null || stop "couldn't create StyleFeedback."
fi
q 'CREATE UNIQUE INDEX IF NOT EXISTS "StyleFeedback_userId_target_key" ON "StyleFeedback"("userId", "target");' >/dev/null || stop "couldn't add StyleFeedback's index."
has_column User styleNote || q 'ALTER TABLE "User" ADD COLUMN "styleNote" TEXT;' >/dev/null || stop "couldn't add User.styleNote."
has_object StyleFeedback && has_column User styleNote || stop "the style choices tables aren't showing."
record 0028_style_choices.sql
echo "✓ 0028 done"

echo "→ 0029: wardrobe snapshot column…"
has_column User wardrobeSnapshot || q 'ALTER TABLE "User" ADD COLUMN "wardrobeSnapshot" TEXT;' >/dev/null || stop "couldn't add User.wardrobeSnapshot."
has_column User wardrobeSnapshot || stop "User.wardrobeSnapshot isn't showing."
record 0029_wardrobe_snapshot.sql
echo "✓ 0029 done"

echo "→ Pushing the code (this starts the live build)…"
git push origin closet-shelf:main && echo "✓ Pushed. Tell Claude \"pushed\" and it will watch the build and check the live site."
