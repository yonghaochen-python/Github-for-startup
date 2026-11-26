-- One free first Color Analysis per account. One row per account and report kind, kept even when reports are deleted
-- (or pruned), so "has this account ever had a real color report" stays true: status "free" (the free one was used),
-- "paid" (their first real one used a credit), or "reserved" (the free one is being made; removed if it fails).
-- network: a keyed one-way hash of the network the free one was asked from (never the address itself), only to count
-- how many free ones a network asks for in a day. Additive: a new table; no existing data changes.
CREATE TABLE "FirstReport" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "network" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FirstReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FirstReport_userId_kind_key" ON "FirstReport"("userId", "kind");
CREATE INDEX "FirstReport_kind_createdAt_idx" ON "FirstReport"("kind", "createdAt");
