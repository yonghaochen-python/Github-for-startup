-- Duplicate detection when the same photo is read again: each closet piece found in a photo remembers that photo's
-- fingerprint (a SHA-256 of the photo file, not the photo itself) and where the piece was in it ("hash:x,y,w,h").
-- Additive: one new optional column on ClothingItem; existing pieces stay empty. No other data changes.
ALTER TABLE "ClothingItem" ADD COLUMN "source" TEXT;
