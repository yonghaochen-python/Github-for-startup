-- "See it on you": one free photo try-on for a visitor without an account (offered at random from Try It Free).
-- Only the limits are kept: a one-way code for the browser and for the network, the outcome, and the time. Never the
-- photo or the picture made. Additive: one new table; nothing existing changes.
CREATE TABLE "GuestTry" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "browser" TEXT NOT NULL,
  "network" TEXT,
  "status" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "GuestTry_createdAt_idx" ON "GuestTry"("createdAt");
CREATE INDEX "GuestTry_browser_idx" ON "GuestTry"("browser");
