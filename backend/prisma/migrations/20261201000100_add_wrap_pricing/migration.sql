ALTER TABLE "Pricing"
ADD COLUMN "wrapNormalPrice" DOUBLE PRECISION NOT NULL DEFAULT 145,
ADD COLUMN "wrapSpecialPrice" DOUBLE PRECISION NOT NULL DEFAULT 170,
ADD COLUMN "wrapNormalCost" DOUBLE PRECISION NOT NULL DEFAULT 125,
ADD COLUMN "wrapSpecialCost" DOUBLE PRECISION NOT NULL DEFAULT 150;

-- Preserve existing prices once during migration; future edits are independent.
UPDATE "Pricing"
SET "wrapNormalPrice" = "ertibNormalPrice",
    "wrapSpecialPrice" = "ertibSpecialPrice",
    "wrapNormalCost" = "ertibNormalCost",
    "wrapSpecialCost" = "ertibSpecialCost";
