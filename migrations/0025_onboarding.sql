-- Onboarding: when the person finished (or skipped) the welcome steps, so they're shown once and never again.
-- Additive: one new optional column on User. Every existing account is marked as already onboarded (its sign-up
-- date), so nobody who already uses Virm is sent through onboarding. No other data changes.
ALTER TABLE "User" ADD COLUMN "onboardedAt" DATETIME;
UPDATE "User" SET "onboardedAt" = "createdAt" WHERE "onboardedAt" IS NULL;
