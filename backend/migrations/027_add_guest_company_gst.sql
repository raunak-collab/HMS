-- Add company details to guests
ALTER TABLE guests
ADD COLUMN IF NOT EXISTS company_name VARCHAR(150),
ADD COLUMN IF NOT EXISTS gst_no VARCHAR(15);