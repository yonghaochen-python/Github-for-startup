-- The person's own style choices, which always win over the AI's suggestions: what they love or don't want
-- (a color, gem, style, silhouette, fabric, pattern, outfit formula…), one row each (changing a choice updates it),
-- and a short note in their own words. Additive: a new table and one optional column on User. No data changes.
CREATE TABLE "StyleFeedback" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "target" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "verdict" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StyleFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StyleFeedback_userId_target_key" ON "StyleFeedback"("userId", "target");
ALTER TABLE "User" ADD COLUMN "styleNote" TEXT;
