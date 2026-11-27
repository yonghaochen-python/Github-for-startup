-- Wardrobe insights: a small summary of the closet (piece count and the mix of kinds, colors and formality) saved when
-- the person last looked at their insights, so a real change (not just a few more of the same) can be noticed and a
-- refresh offered. No photos or pieces. Additive: one optional column on User. No data changes.
ALTER TABLE "User" ADD COLUMN "wardrobeSnapshot" TEXT;
