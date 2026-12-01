-- Owned / Unowned: a closet piece can be moved to Unowned (a piece the person likes but doesn't have) and back.
-- Unowned pieces stay in the closet and can still be worn in Studio, but outfit ideas, the Planner, Ask Virm and the
-- AI Stylist only use owned pieces. Additive: one column on ClothingItem; every existing piece starts as owned.
ALTER TABLE "ClothingItem" ADD COLUMN "owned" BOOLEAN NOT NULL DEFAULT true;
