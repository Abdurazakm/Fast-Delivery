-- The order a phone gets news about.
ALTER TABLE IF EXISTS "DeviceToken" ADD COLUMN IF NOT EXISTS "trackingCode" TEXT;
